-- compranaplanta: vendas na planta, convites do cliente, documentos e eliminação (LGPD).
-- RASCUNHO PARA APROVAÇÃO. Aplicar somente com autorização do Robson, em uma única transação.
-- Tudo privado: só o servidor do app (service_role) lê e grava. Sem políticas para anon/authenticated.
-- Funções SECURITY INVOKER com search_path fixo. Reversão em supabase/reversao/ (dois scripts, A e B).
--
-- Ordem de travas, igual em todas as funções e gatilhos: primeiro a venda (compra_vendas), depois
-- convites, documentos ou pedidos de eliminação. Assim nada se cruza nem entra em impasse.
--
-- Códigos de erro próprios (SQLSTATE):
--   22023 parâmetros inválidos            P0002 venda, empreendimento ou pedido inexistente
--   55000 venda que não aceita a operação CN001 unidade de outro empreendimento
--   CN002 chave de idempotência reutilizada com outros dados
--   CN003 prazo de retenção não cumprido e sem exceção autorizada
--   CN004 bloqueio legal ativo            CN005 venda incompatível com a eliminação
--   CN006 ainda há arquivos da venda no Storage

begin;

-- Não segura o CRM esperando trava: as chaves estrangeiras para lancamentos e lancamento_unidades
-- pedem uma trava curta nessas tabelas. Se alguma transação longa estiver nelas, a migração
-- desiste em 5 s em vez de enfileirar as gravações dos outros sistemas.
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- 1) Venda: um cliente comprando uma unidade (ou ainda sem unidade definida) de um empreendimento.
--    Nome do empreendimento e rótulo da unidade ficam copiados para a venda não depender
--    de a Central de Lançamentos manter a linha original.
create table if not exists public.compra_vendas (
  id                      uuid primary key default gen_random_uuid(),
  chave_idempotencia      uuid not null unique,
  lancamento_id           uuid references public.lancamentos(id) on delete set null,
  unidade_id              uuid references public.lancamento_unidades(id) on delete set null,
  empreendimento_nome     text not null check (length(empreendimento_nome) between 1 and 200),
  unidade_rotulo          text check (unidade_rotulo is null or length(unidade_rotulo) between 1 and 120),
  cliente_nome            text not null check (length(cliente_nome) between 2 and 160),
  cliente_whatsapp        text check (cliente_whatsapp is null or cliente_whatsapp ~ '^55[0-9]{10,11}$'),
  status                  text not null default 'aguardando_cliente'
                            check (status in ('aguardando_cliente', 'enviada', 'em_analise', 'concluida', 'cancelada')),
  dados                   jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  observacoes             text check (observacoes is null or length(observacoes) <= 2000),
  enviada_em              timestamptz,
  encerrada_em            timestamptz,
  -- Eliminação em andamento (persistente): enquanto preenchido, a venda não reabre, não recebe
  -- convite nem documento. Continua preenchido depois da conclusão, como histórico.
  eliminacao_iniciada_em  timestamptz,
  -- Dados pessoais do comprador removidos. A linha fica PSEUDONIMIZADA, não anônima: empreendimento,
  -- unidade e datas ainda permitem reidentificar por cruzamento com o CRM.
  dados_removidos_em      timestamptz,
  criado_em               timestamptz not null default now(),
  atualizado_em           timestamptz not null default now(),
  check (eliminacao_iniciada_em is null or status in ('concluida', 'cancelada')),
  check (dados_removidos_em is null or eliminacao_iniciada_em is not null)
);
create index if not exists compra_vendas_lancamento_idx on public.compra_vendas (lancamento_id, criado_em desc);
create index if not exists compra_vendas_unidade_idx on public.compra_vendas (unidade_id);

-- Antes de gravar: carimba datas e impede reabrir ou alterar a venda durante ou depois da eliminação.
create or replace function public.compra_vendas_antes_atualizar()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if old.eliminacao_iniciada_em is not null then
    if new.status is distinct from old.status
       or new.eliminacao_iniciada_em is distinct from old.eliminacao_iniciada_em then
      raise exception 'compra_vendas: eliminacao em andamento ou concluida' using errcode = '55000';
    end if;
  end if;
  if old.dados_removidos_em is not null then
    if new.cliente_nome is distinct from old.cliente_nome
       or new.cliente_whatsapp is distinct from old.cliente_whatsapp
       or new.dados is distinct from old.dados
       or new.observacoes is distinct from old.observacoes
       or new.dados_removidos_em is distinct from old.dados_removidos_em then
      raise exception 'compra_vendas: dados pessoais ja removidos' using errcode = '55000';
    end if;
  end if;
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

-- Barreira no próprio banco: convite novo só para venda aberta e sem eliminação.
-- Vale também para gravações que não passem pelas funções abaixo.
create or replace function public.compra_convites_antes_inserir()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v record;
begin
  select x.status, x.eliminacao_iniciada_em into v
    from public.compra_vendas x where x.id = new.venda_id for share;
  if not found or v.status in ('concluida', 'cancelada') or v.eliminacao_iniciada_em is not null then
    raise exception 'compra_convites: venda nao aceita convite' using errcode = '55000';
  end if;
  return new;
end;
$$;
drop trigger if exists compra_convites_antes_inserir on public.compra_convites;
create trigger compra_convites_antes_inserir
  before insert on public.compra_convites
  for each row execute function public.compra_convites_antes_inserir();

-- 3) Cria a venda e o primeiro convite na MESMA transação, de forma idempotente.
--    p_chave é gerada pelo painel para cada nova venda e reenviada nas repetições do mesmo envio.
--    Repetição com a mesma chave e os mesmos dados devolve a venda existente (reaproveitada = true)
--    e NÃO mexe em convite: o link já entregue continua valendo e um convite cancelado continua
--    cancelado. Para recuperar um link perdido, o administrador gera outro de forma explícita
--    (compra_criar_convite). Mesma chave com outros dados: erro CN002.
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
    from public.lancamentos l where l.id = p_lancamento_id
     for key share;
  -- Trava o empreendimento (FOR KEY SHARE) ANTES da unidade. No CRM, lancamento_unidades tem FK para
  -- lancamentos com ON DELETE CASCADE: quem exclui um empreendimento trava o empreendimento e depois
  -- as unidades. Travando na mesma ordem, criação de venda e exclusão (Central de Lançamentos) não
  -- se cruzam: uma espera a outra, sem impasse. Se o empreendimento for excluído antes, P0002.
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

  -- Repetições simultâneas da mesma chave: a segunda espera a primeira terminar e cai no reaproveitamento.
  insert into public.compra_vendas as v
         (chave_idempotencia, lancamento_id, unidade_id, empreendimento_nome, unidade_rotulo, cliente_nome, cliente_whatsapp)
  values (p_chave, p_lancamento_id, p_unidade_id, v_nome_emp, v_rotulo, p_cliente_nome, p_cliente_whatsapp)
  on conflict (chave_idempotencia) do nothing
  returning v.id into v_venda;

  if v_venda is null then
    select v.id, v.lancamento_id, v.unidade_id, v.cliente_nome, v.cliente_whatsapp
      into v_exist
      from public.compra_vendas v where v.chave_idempotencia = p_chave
       for share;
    if v_exist.lancamento_id is distinct from p_lancamento_id
       or v_exist.unidade_id is distinct from p_unidade_id
       or v_exist.cliente_nome is distinct from p_cliente_nome
       or v_exist.cliente_whatsapp is distinct from p_cliente_whatsapp then
      raise exception 'compra_criar_venda_com_convite: chave reutilizada com outros dados' using errcode = 'CN002';
    end if;
    -- Só informa a validade do convite aberto, se houver. Nenhum convite é criado ou revogado.
    return query
      select v_exist.id,
             (select c.expira_em from public.compra_convites c
               where c.venda_id = v_exist.id and c.revogado_em is null),
             true;
    return;
  end if;

  return query
    insert into public.compra_convites as c (venda_id, token_hash, expira_em)
    values (v_venda, p_token_hash, now() + make_interval(days => p_dias))
    returning c.venda_id, c.expira_em, false;
end;
$$;

-- 4) Novo convite para uma venda existente (ação explícita do administrador, inclusive para
--    recuperar um link perdido): trava a venda, confere o status e troca o convite aberto.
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
  v record;
begin
  if p_venda_id is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_dias is null or p_dias not between 1 and 30 then
    raise exception 'compra_criar_convite: parametros invalidos' using errcode = '22023';
  end if;
  select x.status, x.eliminacao_iniciada_em into v from public.compra_vendas x where x.id = p_venda_id for update;
  if not found then
    raise exception 'compra_criar_convite: venda inexistente' using errcode = 'P0002';
  end if;
  if v.status in ('concluida', 'cancelada') or v.eliminacao_iniciada_em is not null then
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

-- 6) Abre o convite pelo hash do token. Trava a venda (FOR SHARE, compartilhada com outras aberturas)
--    e depois o convite (FOR UPDATE). Só então confere revogação e validade com clock_timestamp():
--    a hora real depois das travas, não a hora em que a transação começou. Um convite que expira
--    enquanto a chamada espera uma trava não abre nem conta acesso.
--    Vazio em qualquer caso inválido (o servidor responde o mesmo 404).
create or replace function public.compra_abrir_convite(p_token_hash text)
returns table (cliente_nome text, empreendimento text, unidade text, expira_em timestamptz, ja_enviado boolean)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_venda   uuid;
  v_dados   record;
  v_conv    record;
  v_agora   timestamptz;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select c.venda_id into v_venda from public.compra_convites c where c.token_hash = p_token_hash;
  if not found then
    return;
  end if;
  select v.cliente_nome, v.empreendimento_nome, v.unidade_rotulo, v.status, v.eliminacao_iniciada_em
    into v_dados
    from public.compra_vendas v where v.id = v_venda
     for share;
  if not found or v_dados.status in ('concluida', 'cancelada') or v_dados.eliminacao_iniciada_em is not null then
    return;
  end if;
  select c.id, c.expira_em, c.revogado_em into v_conv
    from public.compra_convites c
   where c.token_hash = p_token_hash and c.venda_id = v_venda
     for update;
  v_agora := clock_timestamp();
  if v_conv.id is null or v_conv.revogado_em is not null or v_conv.expira_em <= v_agora then
    return;
  end if;
  update public.compra_convites c
     set acessos = least(c.acessos, 2000000000) + 1, ultimo_acesso_em = v_agora
   where c.id = v_conv.id;
  return query select v_dados.cliente_nome, v_dados.empreendimento_nome, v_dados.unidade_rotulo,
                      v_conv.expira_em, v_dados.status <> 'aguardando_cliente';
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

-- Barreira: nenhum registro de documento novo para venda em eliminação ou com dados removidos.
-- A futura rota de upload grava o registro depois do arquivo; se este gatilho recusar, a rota
-- TEM de apagar o arquivo recém-enviado (requisito documentado no README).
create or replace function public.compra_documentos_antes_inserir()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v record;
begin
  select x.eliminacao_iniciada_em, x.dados_removidos_em into v
    from public.compra_vendas x where x.id = new.venda_id for share;
  if not found or v.eliminacao_iniciada_em is not null or v.dados_removidos_em is not null then
    raise exception 'compra_documentos: venda em eliminacao' using errcode = '55000';
  end if;
  return new;
end;
$$;
drop trigger if exists compra_documentos_antes_inserir on public.compra_documentos;
create trigger compra_documentos_antes_inserir
  before insert on public.compra_documentos
  for each row execute function public.compra_documentos_antes_inserir();

-- 8) LGPD: prazos de retenção (vazios até aprovação), bloqueios legais e registro das eliminações.
--    Nada é apagado automaticamente: um administrador decide, venda a venda.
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

-- Bloqueio por obrigação de conservação, disputa contratual ou outra necessidade legal.
-- Enquanto ativo (liberado_em vazio), nenhuma eliminação começa nem termina para a venda.
-- "referencia" identifica o caso (ex.: número interno), sem dados pessoais.
create table if not exists public.compra_bloqueios_legais (
  id              uuid primary key default gen_random_uuid(),
  venda_id        uuid not null references public.compra_vendas(id) on delete restrict,
  categoria       text not null check (categoria in ('obrigacao_de_conservacao', 'disputa_contratual', 'outra_necessidade_legal')),
  referencia      text check (referencia is null or length(referencia) between 2 and 200),
  registrado_por  text not null check (length(registrado_por) between 2 and 120),
  registrado_em   timestamptz not null default now(),
  liberado_por    text check (liberado_por is null or length(liberado_por) between 2 and 120),
  liberado_em     timestamptz,
  check ((liberado_em is null) = (liberado_por is null))
);
create index if not exists compra_bloqueios_ativos_idx on public.compra_bloqueios_legais (venda_id) where liberado_em is null;

-- Registro das eliminações. O motivo é uma categoria (sem texto livre com dados pessoais).
-- A exceção ao prazo exige quem autorizou e o fundamento. Os caminhos dos arquivos só existem
-- enquanto o pedido está pendente; ao concluir, a lista é limpa.
create table if not exists public.compra_eliminacoes (
  id                      uuid primary key default gen_random_uuid(),
  venda_id                uuid not null references public.compra_vendas(id) on delete restrict,
  motivo                  text not null check (motivo in ('prazo_de_retencao', 'pedido_do_titular', 'excecao_autorizada')),
  solicitante             text not null check (length(solicitante) between 2 and 120),
  excecao_autorizada_por  text check (excecao_autorizada_por is null or length(excecao_autorizada_por) between 2 and 120),
  excecao_fundamento      text check (excecao_fundamento is null or length(excecao_fundamento) between 10 and 1000),
  status                  text not null default 'aguardando_arquivos' check (status in ('aguardando_arquivos', 'concluida')),
  caminhos                text[] not null default '{}',
  documentos_removidos    integer,
  criado_em               timestamptz not null default now(),
  concluida_em            timestamptz,
  check ((excecao_autorizada_por is null) = (excecao_fundamento is null)),
  check (status = 'aguardando_arquivos' or (caminhos = '{}' and concluida_em is not null))
);
create unique index if not exists compra_eliminacoes_uma_pendente_por_venda
  on public.compra_eliminacoes (venda_id) where status = 'aguardando_arquivos';
create index if not exists compra_eliminacoes_venda_idx on public.compra_eliminacoes (venda_id, criado_em desc);

-- Prazo aprovado e cumprido para uma venda encerrada. Sem aprovação, sempre falso.
create or replace function public.compra_prazo_cumprido(p_status text, p_encerrada_em timestamptz)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select coalesce((
    select case
             when p_encerrada_em is null then false
             when p_status = 'concluida' and r.dias_apos_conclusao is not null
               then p_encerrada_em < now() - make_interval(days => r.dias_apos_conclusao)
             when p_status = 'cancelada' and r.dias_apos_cancelamento is not null
               then p_encerrada_em < now() - make_interval(days => r.dias_apos_cancelamento)
             else false
           end
      from public.compra_retencao r
     where r.id and r.aprovado_em is not null), false);
$$;

-- Vendas encerradas, com prazo aprovado cumprido e sem bloqueio legal. Só lista, não apaga.
create or replace function public.compra_vendas_elegiveis_eliminacao()
returns table (venda_id uuid, status text, encerrada_em timestamptz)
language sql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select v.id, v.status, v.encerrada_em
    from public.compra_vendas v
   where v.dados_removidos_em is null
     and public.compra_prazo_cumprido(v.status, v.encerrada_em)
     and not exists (select 1 from public.compra_bloqueios_legais b where b.venda_id = v.id and b.liberado_em is null)
   order by v.encerrada_em;
$$;

-- Passo 1 da eliminação. Trava a venda e exige: venda encerrada, sem bloqueio legal ativo e prazo
-- aprovado cumprido, ou exceção com quem autorizou e fundamento. Marca a venda como "eliminação em
-- andamento" (persistente), revoga convites, registra o pedido e devolve os arquivos a apagar.
-- Repetir devolve o mesmo pedido pendente (revalidado). Se a venda já teve os dados removidos,
-- devolve o pedido concluído, sem refazer nada.
create or replace function public.compra_preparar_eliminacao(
  p_venda_id                uuid,
  p_motivo                  text,
  p_solicitante             text,
  p_excecao_autorizada_por  text default null,
  p_excecao_fundamento      text default null
)
returns table (eliminacao_id uuid, caminhos text[], status text, documentos_removidos integer)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v        record;
  v_pedido record;
  v_caminhos text[];
  v_excecao boolean;
begin
  if p_venda_id is null or p_motivo is null
     or p_motivo not in ('prazo_de_retencao', 'pedido_do_titular', 'excecao_autorizada')
     or p_solicitante is null or length(btrim(p_solicitante)) not between 2 and 120
     or ((p_excecao_autorizada_por is null) <> (p_excecao_fundamento is null))
     or (p_excecao_autorizada_por is not null and length(btrim(p_excecao_autorizada_por)) not between 2 and 120)
     or (p_excecao_fundamento is not null and length(btrim(p_excecao_fundamento)) not between 10 and 1000)
     or (p_motivo = 'excecao_autorizada' and p_excecao_fundamento is null) then
    raise exception 'compra_preparar_eliminacao: parametros invalidos' using errcode = '22023';
  end if;

  select x.status, x.encerrada_em, x.eliminacao_iniciada_em, x.dados_removidos_em into v
    from public.compra_vendas x where x.id = p_venda_id for update;
  if not found then
    raise exception 'compra_preparar_eliminacao: venda inexistente' using errcode = 'P0002';
  end if;

  if v.dados_removidos_em is not null then
    -- Já eliminada (resposta perdida, repetição): devolve o resultado anterior.
    return query
      select e.id, e.caminhos, e.status, e.documentos_removidos
        from public.compra_eliminacoes e
       where e.venda_id = p_venda_id and e.status = 'concluida'
       order by e.concluida_em desc limit 1;
    if not found then
      raise exception 'compra_preparar_eliminacao: venda incompativel' using errcode = 'CN005';
    end if;
    return;
  end if;

  if v.status not in ('concluida', 'cancelada') then
    raise exception 'compra_preparar_eliminacao: venda aberta' using errcode = 'CN005';
  end if;
  if exists (select 1 from public.compra_bloqueios_legais b where b.venda_id = p_venda_id and b.liberado_em is null) then
    raise exception 'compra_preparar_eliminacao: bloqueio legal ativo' using errcode = 'CN004';
  end if;

  select e.id, e.excecao_fundamento into v_pedido
    from public.compra_eliminacoes e
   where e.venda_id = p_venda_id and e.status = 'aguardando_arquivos'
     for update;
  v_excecao := p_excecao_fundamento is not null or (found and v_pedido.excecao_fundamento is not null);
  if not public.compra_prazo_cumprido(v.status, v.encerrada_em) and not v_excecao then
    raise exception 'compra_preparar_eliminacao: prazo de retencao nao cumprido' using errcode = 'CN003';
  end if;

  update public.compra_convites c set revogado_em = now()
   where c.venda_id = p_venda_id and c.revogado_em is null;
  select coalesce(array_agg(d.caminho order by d.caminho), '{}') into v_caminhos
    from public.compra_documentos d where d.venda_id = p_venda_id;

  if v_pedido.id is not null then
    update public.compra_eliminacoes e
       set caminhos = v_caminhos,
           excecao_autorizada_por = coalesce(e.excecao_autorizada_por, btrim(p_excecao_autorizada_por)),
           excecao_fundamento = coalesce(e.excecao_fundamento, btrim(p_excecao_fundamento))
     where e.id = v_pedido.id;
  else
    insert into public.compra_eliminacoes as e
           (venda_id, motivo, solicitante, excecao_autorizada_por, excecao_fundamento, caminhos)
    values (p_venda_id, p_motivo, btrim(p_solicitante), btrim(p_excecao_autorizada_por), btrim(p_excecao_fundamento), v_caminhos)
    returning e.id into v_pedido.id;
  end if;

  if v.eliminacao_iniciada_em is null then
    update public.compra_vendas x set eliminacao_iniciada_em = clock_timestamp() where x.id = p_venda_id;
  end if;

  return query select v_pedido.id, v_caminhos, 'aguardando_arquivos'::text, null::integer;
end;
$$;

-- Passo 2 (depois de apagar os arquivos pelo Storage, que roda FORA desta transação).
-- Trava a venda e o pedido e revalida tudo: venda ainda encerrada e em eliminação, sem bloqueio legal,
-- prazo ou exceção válidos, e nenhum arquivo da venda no Storage (registrado ou não).
-- Só então apaga os registros de documentos, remove os dados pessoais e fecha o pedido.
-- Pedido já concluído: devolve o resultado anterior (ja_concluida = true) sem refazer nada.
create or replace function public.compra_concluir_eliminacao(p_eliminacao_id uuid)
returns table (documentos_removidos integer, ja_concluida boolean)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_venda  uuid;
  v        record;
  v_pedido record;
  v_qtd    integer;
begin
  if p_eliminacao_id is null then
    raise exception 'compra_concluir_eliminacao: parametros invalidos' using errcode = '22023';
  end if;
  select e.venda_id into v_venda from public.compra_eliminacoes e where e.id = p_eliminacao_id;
  if not found then
    raise exception 'compra_concluir_eliminacao: pedido inexistente' using errcode = 'P0002';
  end if;
  -- Venda primeiro, depois o pedido.
  select x.status, x.encerrada_em, x.eliminacao_iniciada_em, x.dados_removidos_em into v
    from public.compra_vendas x where x.id = v_venda for update;
  select e.status, e.documentos_removidos, e.excecao_fundamento into v_pedido
    from public.compra_eliminacoes e where e.id = p_eliminacao_id for update;
  if v_pedido.status = 'concluida' then
    return query select v_pedido.documentos_removidos, true;
    return;
  end if;

  if v.status not in ('concluida', 'cancelada') or v.eliminacao_iniciada_em is null or v.dados_removidos_em is not null then
    raise exception 'compra_concluir_eliminacao: venda incompativel' using errcode = 'CN005';
  end if;
  if exists (select 1 from public.compra_bloqueios_legais b where b.venda_id = v_venda and b.liberado_em is null) then
    raise exception 'compra_concluir_eliminacao: bloqueio legal ativo' using errcode = 'CN004';
  end if;
  if not public.compra_prazo_cumprido(v.status, v.encerrada_em) and v_pedido.excecao_fundamento is null then
    raise exception 'compra_concluir_eliminacao: prazo de retencao nao cumprido' using errcode = 'CN003';
  end if;
  if exists (
    select 1 from storage.objects o
     where o.bucket_id = 'compra-documentos'
       and (o.name like v_venda::text || '/%'
            or o.name in (select d.caminho from public.compra_documentos d where d.venda_id = v_venda))
  ) then
    raise exception 'compra_concluir_eliminacao: ainda ha arquivos no Storage' using errcode = 'CN006';
  end if;

  delete from public.compra_documentos d where d.venda_id = v_venda;
  get diagnostics v_qtd = row_count;
  update public.compra_vendas x
     set cliente_nome = 'Titular removido', cliente_whatsapp = null, dados = '{}'::jsonb,
         observacoes = null, dados_removidos_em = clock_timestamp()
   where x.id = v_venda;
  update public.compra_eliminacoes e
     set status = 'concluida', concluida_em = clock_timestamp(), documentos_removidos = v_qtd, caminhos = '{}'
   where e.id = p_eliminacao_id;
  return query select v_qtd, false;
end;
$$;

-- 9) Permissões: RLS ligado e nenhuma política. O Supabase concede ALL por padrão a anon,
--    authenticated e service_role: revoga tudo e devolve só o necessário ao service_role,
--    por coluna quando a gravação se limita a algumas colunas. Os privilégios gerais da
--    service_role no resto do CRM não mudam.
alter table public.compra_vendas enable row level security;
alter table public.compra_convites enable row level security;
alter table public.compra_documentos enable row level security;
alter table public.compra_retencao enable row level security;
alter table public.compra_bloqueios_legais enable row level security;
alter table public.compra_eliminacoes enable row level security;

revoke all on public.compra_vendas, public.compra_convites, public.compra_documentos,
              public.compra_retencao, public.compra_bloqueios_legais, public.compra_eliminacoes
  from public, anon, authenticated, service_role;

grant select on public.compra_vendas to service_role;
grant insert (chave_idempotencia, lancamento_id, unidade_id, empreendimento_nome, unidade_rotulo,
              cliente_nome, cliente_whatsapp) on public.compra_vendas to service_role;
grant update (unidade_id, unidade_rotulo, cliente_nome, cliente_whatsapp, status, dados, observacoes,
              enviada_em, eliminacao_iniciada_em, dados_removidos_em) on public.compra_vendas to service_role;

grant select on public.compra_convites to service_role;
grant insert (venda_id, token_hash, expira_em) on public.compra_convites to service_role;
grant update (revogado_em, ultimo_acesso_em, acessos) on public.compra_convites to service_role;

grant select, delete on public.compra_documentos to service_role;
grant insert (venda_id, pessoa, tipo, caminho, nome_original, mime, tamanho) on public.compra_documentos to service_role;

grant select on public.compra_retencao to service_role;
grant update (dias_apos_conclusao, dias_apos_cancelamento, aprovado_por, aprovado_em, fundamento, atualizado_em)
  on public.compra_retencao to service_role;

grant select on public.compra_bloqueios_legais to service_role;
grant insert (venda_id, categoria, referencia, registrado_por) on public.compra_bloqueios_legais to service_role;
grant update (liberado_por, liberado_em) on public.compra_bloqueios_legais to service_role;

grant select on public.compra_eliminacoes to service_role;
grant insert (venda_id, motivo, solicitante, excecao_autorizada_por, excecao_fundamento, caminhos)
  on public.compra_eliminacoes to service_role;
grant update (caminhos, excecao_autorizada_por, excecao_fundamento, status, documentos_removidos, concluida_em)
  on public.compra_eliminacoes to service_role;

revoke all on function public.compra_vendas_antes_atualizar() from public, anon, authenticated, service_role;
revoke all on function public.compra_vendas_ao_encerrar() from public, anon, authenticated, service_role;
revoke all on function public.compra_convites_antes_inserir() from public, anon, authenticated, service_role;
revoke all on function public.compra_documentos_antes_inserir() from public, anon, authenticated, service_role;
revoke all on function public.compra_criar_venda_com_convite(uuid, uuid, uuid, text, text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.compra_criar_convite(uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.compra_cancelar_convites(uuid) from public, anon, authenticated, service_role;
revoke all on function public.compra_abrir_convite(text) from public, anon, authenticated, service_role;
revoke all on function public.compra_prazo_cumprido(text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.compra_vendas_elegiveis_eliminacao() from public, anon, authenticated, service_role;
revoke all on function public.compra_preparar_eliminacao(uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.compra_concluir_eliminacao(uuid) from public, anon, authenticated, service_role;
grant execute on function public.compra_criar_venda_com_convite(uuid, uuid, uuid, text, text, text, integer) to service_role;
grant execute on function public.compra_criar_convite(uuid, text, integer) to service_role;
grant execute on function public.compra_cancelar_convites(uuid) to service_role;
grant execute on function public.compra_abrir_convite(text) to service_role;
grant execute on function public.compra_prazo_cumprido(text, timestamptz) to service_role;
grant execute on function public.compra_vendas_elegiveis_eliminacao() to service_role;
grant execute on function public.compra_preparar_eliminacao(uuid, text, text, text, text) to service_role;
grant execute on function public.compra_concluir_eliminacao(uuid) to service_role;

comment on table public.compra_vendas is 'compranaplanta: vendas na planta. Só service_role (servidor do app).';
comment on table public.compra_convites is 'compranaplanta: convites do cliente. Só o hash SHA-256 do token. Só service_role.';
comment on table public.compra_documentos is 'compranaplanta: documentos no bucket privado compra-documentos. Só service_role.';
comment on table public.compra_retencao is 'compranaplanta: prazos de retenção. Vazios até aprovação; nada é apagado automaticamente.';
comment on table public.compra_bloqueios_legais is 'compranaplanta: bloqueios que impedem eliminar dados de uma venda.';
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
--   select grantee, table_name, column_name, privilege_type from information_schema.column_privileges
--    where table_name = 'compra_convites' and privilege_type = 'UPDATE';   -- 3 colunas
--   select id, public, file_size_limit from storage.buckets where id = 'compra-documentos';  -- public = false
--   select has_function_privilege('anon', 'public.compra_abrir_convite(text)', 'execute');   -- false
