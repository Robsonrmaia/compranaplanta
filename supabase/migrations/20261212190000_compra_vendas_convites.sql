-- compranaplanta: vendas na planta, convites do cliente, documentos e eliminação (LGPD).
-- RASCUNHO PARA APROVAÇÃO. Aplicar somente com autorização do Robson, em uma única transação.
-- Tudo privado: só o servidor do app (service_role) lê e grava. Sem políticas para anon/authenticated.
-- Funções SECURITY INVOKER com search_path fixo. Reversão em supabase/reversao/ (arquivo separado).
--
-- Ordem de travas, igual em todas as funções: primeiro a venda (compra_vendas), depois os convites.
-- Assim criar, renovar, cancelar e abrir um convite não se cruzam nem entram em impasse.

begin;

-- 1) Venda: um cliente comprando uma unidade (ou ainda sem unidade definida) de um empreendimento.
--    Nome do empreendimento e rótulo da unidade ficam copiados para a venda não depender
--    de a Central de Lançamentos manter a linha original.
create table if not exists public.compra_vendas (
  id                   uuid primary key default gen_random_uuid(),
  chave_idempotencia   uuid not null unique,
  lancamento_id        uuid references public.lancamentos(id) on delete set null,
  unidade_id           uuid references public.lancamento_unidades(id) on delete set null,
  empreendimento_nome  text not null check (length(empreendimento_nome) between 1 and 200),
  unidade_rotulo       text check (unidade_rotulo is null or length(unidade_rotulo) between 1 and 120),
  cliente_nome         text not null check (length(cliente_nome) between 2 and 160),
  cliente_whatsapp     text check (cliente_whatsapp is null or cliente_whatsapp ~ '^55[0-9]{10,11}$'),
  status               text not null default 'aguardando_cliente'
                         check (status in ('aguardando_cliente', 'enviada', 'em_analise', 'concluida', 'cancelada')),
  dados                jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  observacoes          text check (observacoes is null or length(observacoes) <= 2000),
  enviada_em           timestamptz,
  encerrada_em         timestamptz,
  anonimizada_em       timestamptz,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now(),
  check (anonimizada_em is null or status in ('concluida', 'cancelada'))
);
create index if not exists compra_vendas_lancamento_idx on public.compra_vendas (lancamento_id, criado_em desc);
create index if not exists compra_vendas_unidade_idx on public.compra_vendas (unidade_id);

-- Antes de gravar: carimba atualizado_em e encerrada_em (quando a venda passa a concluída ou cancelada).
create or replace function public.compra_vendas_antes_atualizar()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  new.atualizado_em := now();
  if new.status in ('concluida', 'cancelada') and old.status is distinct from new.status then
    new.encerrada_em := coalesce(new.encerrada_em, now());
  elsif new.status not in ('concluida', 'cancelada') then
    new.encerrada_em := null;
  end if;
  return new;
end;
$$;
drop trigger if exists compra_vendas_antes_atualizar on public.compra_vendas;
create trigger compra_vendas_antes_atualizar
  before update on public.compra_vendas
  for each row execute function public.compra_vendas_antes_atualizar();

-- 2) Convite: link sem senha para o cliente. Só o HASH (SHA-256, hex) do token fica no banco;
--    o token aparece uma única vez, quando o link é gerado. No máximo um convite aberto por venda.
create table if not exists public.compra_convites (
  id                uuid primary key default gen_random_uuid(),
  venda_id          uuid not null references public.compra_vendas(id) on delete cascade,
  token_hash        text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expira_em         timestamptz not null,
  revogado_em       timestamptz,
  ultimo_acesso_em  timestamptz,
  acessos           integer not null default 0 check (acessos >= 0),
  criado_em         timestamptz not null default now(),
  check (expira_em > criado_em and expira_em <= criado_em + interval '30 days')
);
create index if not exists compra_convites_venda_idx on public.compra_convites (venda_id, criado_em desc);
create unique index if not exists compra_convites_um_aberto_por_venda
  on public.compra_convites (venda_id) where revogado_em is null;

-- Venda encerrada (concluída ou cancelada): os convites abertos caem na mesma transação.
create or replace function public.compra_vendas_ao_encerrar()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  update public.compra_convites c set revogado_em = now()
   where c.venda_id = new.id and c.revogado_em is null;
  return null;
end;
$$;
drop trigger if exists compra_vendas_ao_encerrar on public.compra_vendas;
create trigger compra_vendas_ao_encerrar
  after update of status on public.compra_vendas
  for each row
  when (new.status in ('concluida', 'cancelada') and old.status is distinct from new.status)
  execute function public.compra_vendas_ao_encerrar();

-- 3) Cria a venda e o primeiro convite na MESMA transação, de forma idempotente.
--    p_chave é gerada pelo painel a cada nova venda e reenviada nas repetições do mesmo envio.
--    Repetição com a mesma chave e os mesmos dados: não duplica a venda; revoga o convite anterior
--    (cujo token se perdeu com a resposta) e cria outro. Mesma chave com outros dados: erro CN002.
--    Erros: 22023 parâmetros, P0002 empreendimento inexistente, CN001 unidade de outro empreendimento,
--    CN002 chave reutilizada, 55000 venda que já não aceita convite.
create or replace function public.compra_criar_venda_com_convite(
  p_chave             uuid,
  p_lancamento_id     uuid,
  p_unidade_id        uuid,
  p_cliente_nome      text,
  p_cliente_whatsapp  text,
  p_token_hash        text,
  p_dias              integer
)
returns table (venda_id uuid, expira_em timestamptz, reaproveitada boolean)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_nome_emp  text;
  v_rotulo    text;
  v_venda     uuid;
  v_exist     record;
  v_reuso     boolean := false;
begin
  if p_chave is null or p_lancamento_id is null
     or p_cliente_nome is null or length(p_cliente_nome) not between 2 and 160
     or (p_cliente_whatsapp is not null and p_cliente_whatsapp !~ '^55[0-9]{10,11}$')
     or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_dias is null or p_dias not between 1 and 30 then
    raise exception 'compra_criar_venda_com_convite: parametros invalidos' using errcode = '22023';
  end if;

  select left(coalesce(
           nullif(btrim(regexp_replace(case when jsonb_typeof(l.ficha -> 'nome') = 'string' then l.ficha ->> 'nome' end, '\s+', ' ', 'g')), ''),
           nullif(l.slug, ''), 'Empreendimento'), 200)
    into v_nome_emp
    from public.lancamentos l where l.id = p_lancamento_id;
  if not found then
    raise exception 'compra_criar_venda_com_convite: empreendimento inexistente' using errcode = 'P0002';
  end if;

  if p_unidade_id is not null then
    -- Confere, na mesma transação, que a unidade é deste empreendimento e a segura até o fim.
    select left(nullif(concat_ws(' · ',
             nullif(btrim(regexp_replace(coalesce(u.unidade, ''), '\s+', ' ', 'g')), ''),
             nullif(btrim(regexp_replace(coalesce(u.tipologia, ''), '\s+', ' ', 'g')), '')), ''), 120)
      into v_rotulo
      from public.lancamento_unidades u
     where u.id = p_unidade_id and u.lancamento_id = p_lancamento_id
       for share;
    if not found then
      raise exception 'compra_criar_venda_com_convite: unidade de outro empreendimento' using errcode = 'CN001';
    end if;
  end if;

  insert into public.compra_vendas as v
         (chave_idempotencia, lancamento_id, unidade_id, empreendimento_nome, unidade_rotulo, cliente_nome, cliente_whatsapp)
  values (p_chave, p_lancamento_id, p_unidade_id, v_nome_emp, v_rotulo, p_cliente_nome, p_cliente_whatsapp)
  on conflict (chave_idempotencia) do nothing
  returning v.id into v_venda;

  if v_venda is null then
    -- Repetição do mesmo envio (resposta perdida ou clique duplo): reaproveita a venda.
    select v.id, v.lancamento_id, v.unidade_id, v.cliente_nome, v.cliente_whatsapp, v.status
      into v_exist
      from public.compra_vendas v where v.chave_idempotencia = p_chave
       for update;
    if v_exist.lancamento_id is distinct from p_lancamento_id
       or v_exist.unidade_id is distinct from p_unidade_id
       or v_exist.cliente_nome is distinct from p_cliente_nome
       or v_exist.cliente_whatsapp is distinct from p_cliente_whatsapp then
      raise exception 'compra_criar_venda_com_convite: chave reutilizada com outros dados' using errcode = 'CN002';
    end if;
    if v_exist.status <> 'aguardando_cliente' then
      raise exception 'compra_criar_venda_com_convite: venda nao aceita novo convite' using errcode = '55000';
    end if;
    v_venda := v_exist.id;
    v_reuso := true;
    update public.compra_convites c set revogado_em = now()
     where c.venda_id = v_venda and c.revogado_em is null;
  end if;

  return query
    insert into public.compra_convites as c (venda_id, token_hash, expira_em)
    values (v_venda, p_token_hash, now() + make_interval(days => p_dias))
    returning c.venda_id, c.expira_em, v_reuso;
end;
$$;

-- 4) Novo convite para uma venda existente: trava a venda, confere o status e troca o convite aberto.
create or replace function public.compra_criar_convite(
  p_venda_id    uuid,
  p_token_hash  text,
  p_dias        integer
)
returns table (convite_id uuid, expira_em timestamptz)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_status text;
begin
  if p_venda_id is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_dias is null or p_dias not between 1 and 30 then
    raise exception 'compra_criar_convite: parametros invalidos' using errcode = '22023';
  end if;
  select v.status into v_status from public.compra_vendas v where v.id = p_venda_id for update;
  if not found then
    raise exception 'compra_criar_convite: venda inexistente' using errcode = 'P0002';
  end if;
  if v_status in ('concluida', 'cancelada') then
    raise exception 'compra_criar_convite: venda encerrada' using errcode = '55000';
  end if;
  update public.compra_convites c set revogado_em = now()
   where c.venda_id = p_venda_id and c.revogado_em is null;
  return query
    insert into public.compra_convites as c (venda_id, token_hash, expira_em)
    values (p_venda_id, p_token_hash, now() + make_interval(days => p_dias))
    returning c.id, c.expira_em;
end;
$$;

-- 5) Cancela o convite aberto, sob a mesma trava da venda. Devolve quantos foram cancelados.
create or replace function public.compra_cancelar_convites(p_venda_id uuid)
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_qtd integer;
begin
  if p_venda_id is null then
    raise exception 'compra_cancelar_convites: parametros invalidos' using errcode = '22023';
  end if;
  perform 1 from public.compra_vendas v where v.id = p_venda_id for update;
  if not found then
    raise exception 'compra_cancelar_convites: venda inexistente' using errcode = 'P0002';
  end if;
  update public.compra_convites c set revogado_em = now()
   where c.venda_id = p_venda_id and c.revogado_em is null;
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

-- 6) Abre o convite pelo hash do token. Numa só operação confere convite, validade, revogação e
--    status da venda; conta o acesso só quando tudo é válido; devolve apenas o resumo autorizado.
--    Vazio em qualquer outro caso (o servidor responde o mesmo 404).
create or replace function public.compra_abrir_convite(p_token_hash text)
returns table (cliente_nome text, empreendimento text, unidade text, expira_em timestamptz, ja_enviado boolean)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_venda   uuid;
  v_dados   record;
  v_expira  timestamptz;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select c.venda_id into v_venda from public.compra_convites c where c.token_hash = p_token_hash;
  if not found then
    return;
  end if;
  -- Mesma ordem de travas das outras funções: venda primeiro.
  select v.cliente_nome, v.empreendimento_nome, v.unidade_rotulo, v.status
    into v_dados
    from public.compra_vendas v where v.id = v_venda
     for share;
  if not found or v_dados.status in ('concluida', 'cancelada') then
    return;
  end if;
  update public.compra_convites c
     set acessos = least(c.acessos, 2000000000) + 1, ultimo_acesso_em = now()
   where c.token_hash = p_token_hash and c.venda_id = v_venda
     and c.revogado_em is null and c.expira_em > now()
  returning c.expira_em into v_expira;
  if not found then
    return;
  end if;
  return query select v_dados.cliente_nome, v_dados.empreendimento_nome, v_dados.unidade_rotulo,
                      v_expira, v_dados.status <> 'aguardando_cliente';
end;
$$;

-- 7) Documentos do cliente (arquivos no bucket privado compra-documentos).
--    Convenção de caminho: <venda_id>/<uuid>.<ext>. A eliminação confere esse prefixo no Storage.
create table if not exists public.compra_documentos (
  id             uuid primary key default gen_random_uuid(),
  venda_id       uuid not null references public.compra_vendas(id) on delete restrict,
  pessoa         text not null check (pessoa in ('comprador', 'conjuge')),
  tipo           text not null check (tipo in ('rg', 'cnh', 'cpf', 'comprovante_residencia',
                                               'certidao_estado_civil', 'comprovante_renda', 'outro')),
  caminho        text not null unique check (length(caminho) between 1 and 400 and caminho !~ '\.\.'
                                             and caminho like venda_id::text || '/%'),
  nome_original  text check (nome_original is null or length(nome_original) <= 200),
  mime           text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf')),
  tamanho        integer not null check (tamanho between 1 and 8388608),
  criado_em      timestamptz not null default now()
);
create index if not exists compra_documentos_venda_idx on public.compra_documentos (venda_id, criado_em);

-- 8) LGPD: prazos de retenção (vazios até aprovação) e registro das eliminações.
--    Nada é apagado automaticamente: o painel lista o que está elegível e um administrador decide.
create table if not exists public.compra_retencao (
  id                       boolean primary key default true check (id),
  dias_apos_conclusao      integer check (dias_apos_conclusao is null or dias_apos_conclusao > 0),
  dias_apos_cancelamento   integer check (dias_apos_cancelamento is null or dias_apos_cancelamento > 0),
  aprovado_por             text check (aprovado_por is null or length(aprovado_por) between 2 and 120),
  aprovado_em              timestamptz,
  fundamento               text check (fundamento is null or length(fundamento) <= 1000),
  atualizado_em            timestamptz not null default now(),
  check ((aprovado_em is null) = (aprovado_por is null))
);
insert into public.compra_retencao (id) values (true) on conflict (id) do nothing;

create table if not exists public.compra_eliminacoes (
  id                    uuid primary key default gen_random_uuid(),
  venda_id              uuid not null references public.compra_vendas(id) on delete restrict,
  motivo                text not null check (length(motivo) between 3 and 500),
  solicitante           text not null check (length(solicitante) between 2 and 120),
  status                text not null default 'aguardando_arquivos' check (status in ('aguardando_arquivos', 'concluida')),
  caminhos              text[] not null default '{}',
  documentos_removidos  integer,
  criado_em             timestamptz not null default now(),
  concluida_em          timestamptz
);
create unique index if not exists compra_eliminacoes_uma_pendente_por_venda
  on public.compra_eliminacoes (venda_id) where status = 'aguardando_arquivos';

-- Vendas encerradas que já passaram do prazo aprovado. Sem prazo aprovado, não devolve nada.
create or replace function public.compra_vendas_elegiveis_eliminacao()
returns table (venda_id uuid, status text, encerrada_em timestamptz)
language sql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select v.id, v.status, v.encerrada_em
    from public.compra_vendas v
    join public.compra_retencao r on r.id and r.aprovado_em is not null
   where v.anonimizada_em is null and v.encerrada_em is not null
     and ((v.status = 'concluida' and r.dias_apos_conclusao is not null
           and v.encerrada_em < now() - make_interval(days => r.dias_apos_conclusao))
       or (v.status = 'cancelada' and r.dias_apos_cancelamento is not null
           and v.encerrada_em < now() - make_interval(days => r.dias_apos_cancelamento)))
   order by v.encerrada_em;
$$;

-- Passo 1 da eliminação: só venda encerrada. Revoga convites, registra o pedido e devolve
-- os arquivos a apagar no Storage. Repetir devolve o mesmo pedido pendente.
create or replace function public.compra_preparar_eliminacao(p_venda_id uuid, p_motivo text, p_solicitante text)
returns table (eliminacao_id uuid, caminhos text[])
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_status   text;
  v_anonim   timestamptz;
  v_id       uuid;
  v_caminhos text[];
begin
  if p_venda_id is null or p_motivo is null or length(btrim(p_motivo)) not between 3 and 500
     or p_solicitante is null or length(btrim(p_solicitante)) not between 2 and 120 then
    raise exception 'compra_preparar_eliminacao: parametros invalidos' using errcode = '22023';
  end if;
  select v.status, v.anonimizada_em into v_status, v_anonim
    from public.compra_vendas v where v.id = p_venda_id for update;
  if not found then
    raise exception 'compra_preparar_eliminacao: venda inexistente' using errcode = 'P0002';
  end if;
  if v_status not in ('concluida', 'cancelada') or v_anonim is not null then
    raise exception 'compra_preparar_eliminacao: venda aberta ou ja eliminada' using errcode = '55000';
  end if;
  update public.compra_convites c set revogado_em = now()
   where c.venda_id = p_venda_id and c.revogado_em is null;
  select coalesce(array_agg(d.caminho order by d.caminho), '{}') into v_caminhos
    from public.compra_documentos d where d.venda_id = p_venda_id;
  select e.id into v_id from public.compra_eliminacoes e
   where e.venda_id = p_venda_id and e.status = 'aguardando_arquivos';
  if found then
    update public.compra_eliminacoes e set caminhos = v_caminhos where e.id = v_id;
  else
    insert into public.compra_eliminacoes (venda_id, motivo, solicitante, caminhos)
    values (p_venda_id, btrim(p_motivo), btrim(p_solicitante), v_caminhos)
    returning id into v_id;
  end if;
  return query select v_id, v_caminhos;
end;
$$;

-- Passo 2 (depois de apagar os arquivos pelo Storage): confere no próprio Storage que não sobrou
-- arquivo da venda (registrado ou não), apaga os registros de documentos e anonimiza a venda.
-- Se ainda houver arquivo, recusa: nunca sobra arquivo sem registro.
create or replace function public.compra_concluir_eliminacao(p_eliminacao_id uuid)
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_venda  uuid;
  v_status text;
  v_qtd    integer;
begin
  select e.venda_id into v_venda from public.compra_eliminacoes e where e.id = p_eliminacao_id;
  if not found then
    raise exception 'compra_concluir_eliminacao: pedido inexistente' using errcode = 'P0002';
  end if;
  -- Venda primeiro, depois o pedido.
  perform 1 from public.compra_vendas v where v.id = v_venda for update;
  select e.status into v_status from public.compra_eliminacoes e where e.id = p_eliminacao_id for update;
  if v_status <> 'aguardando_arquivos' then
    raise exception 'compra_concluir_eliminacao: pedido ja concluido' using errcode = '55000';
  end if;
  if exists (
    select 1 from storage.objects o
     where o.bucket_id = 'compra-documentos'
       and (o.name like v_venda::text || '/%'
            or o.name in (select d.caminho from public.compra_documentos d where d.venda_id = v_venda))
  ) then
    raise exception 'compra_concluir_eliminacao: ainda ha arquivos no Storage' using errcode = '55000';
  end if;
  delete from public.compra_documentos d where d.venda_id = v_venda;
  get diagnostics v_qtd = row_count;
  update public.compra_vendas v
     set cliente_nome = 'Titular removido', cliente_whatsapp = null, dados = '{}'::jsonb,
         observacoes = null, anonimizada_em = now()
   where v.id = v_venda;
  update public.compra_eliminacoes e
     set status = 'concluida', concluida_em = now(), documentos_removidos = v_qtd
   where e.id = p_eliminacao_id;
  return v_qtd;
end;
$$;

-- 9) Permissões: RLS ligado e nenhuma política. O Supabase concede ALL por padrão a anon,
--    authenticated e service_role: revoga tudo e devolve só o necessário ao service_role.
alter table public.compra_vendas enable row level security;
alter table public.compra_convites enable row level security;
alter table public.compra_documentos enable row level security;
alter table public.compra_retencao enable row level security;
alter table public.compra_eliminacoes enable row level security;

revoke all on public.compra_vendas, public.compra_convites, public.compra_documentos,
              public.compra_retencao, public.compra_eliminacoes
  from public, anon, authenticated, service_role;
grant select, insert, update on public.compra_vendas to service_role;
grant select, insert, update on public.compra_convites to service_role;
grant select, insert, delete on public.compra_documentos to service_role;
grant select, update on public.compra_retencao to service_role;
grant select, insert, update on public.compra_eliminacoes to service_role;

revoke all on function public.compra_vendas_antes_atualizar() from public, anon, authenticated, service_role;
revoke all on function public.compra_vendas_ao_encerrar() from public, anon, authenticated, service_role;
revoke all on function public.compra_criar_venda_com_convite(uuid, uuid, uuid, text, text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.compra_criar_convite(uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.compra_cancelar_convites(uuid) from public, anon, authenticated, service_role;
revoke all on function public.compra_abrir_convite(text) from public, anon, authenticated, service_role;
revoke all on function public.compra_vendas_elegiveis_eliminacao() from public, anon, authenticated, service_role;
revoke all on function public.compra_preparar_eliminacao(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.compra_concluir_eliminacao(uuid) from public, anon, authenticated, service_role;
grant execute on function public.compra_criar_venda_com_convite(uuid, uuid, uuid, text, text, text, integer) to service_role;
grant execute on function public.compra_criar_convite(uuid, text, integer) to service_role;
grant execute on function public.compra_cancelar_convites(uuid) to service_role;
grant execute on function public.compra_abrir_convite(text) to service_role;
grant execute on function public.compra_vendas_elegiveis_eliminacao() to service_role;
grant execute on function public.compra_preparar_eliminacao(uuid, text, text) to service_role;
grant execute on function public.compra_concluir_eliminacao(uuid) to service_role;

comment on table public.compra_vendas is 'compranaplanta: vendas na planta. Só service_role (servidor do app).';
comment on table public.compra_convites is 'compranaplanta: convites do cliente. Só o hash SHA-256 do token. Só service_role.';
comment on table public.compra_documentos is 'compranaplanta: documentos no bucket privado compra-documentos. Só service_role.';
comment on table public.compra_retencao is 'compranaplanta: prazos de retenção. Vazios até aprovação; nada é apagado automaticamente.';
comment on table public.compra_eliminacoes is 'compranaplanta: registro das eliminações de dados pessoais (LGPD).';

-- 10) Bucket privado para os documentos. Sem políticas em storage.objects: anon e authenticated
--     não leem nem gravam; o servidor usa a service_role e entrega links assinados curtos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('compra-documentos', 'compra-documentos', false, 8388608,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

commit;

-- Conferência depois de aplicar (só leitura):
--   select relname, relrowsecurity from pg_class where relname like 'compra\_%' and relkind = 'r';
--   select grantee, table_name, privilege_type from information_schema.role_table_grants
--    where table_name like 'compra\_%' order by 1, 2, 3;        -- só service_role
--   select id, public, file_size_limit from storage.buckets where id = 'compra-documentos';  -- public = false
--   select has_function_privilege('anon', 'public.compra_abrir_convite(text)', 'execute');   -- false
