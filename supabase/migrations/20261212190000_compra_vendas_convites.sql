-- compranaplanta: vendas na planta, convites do cliente e documentos.
-- RASCUNHO PARA APROVAÇÃO. Aplicar somente com autorização do Robson, em uma única transação.
-- Tudo privado: só o servidor do app (service_role) lê e grava. Sem políticas para anon/authenticated.
-- Reversão no fim do arquivo.

begin;

-- 1) Venda: um cliente comprando uma unidade (ou ainda sem unidade definida) de um empreendimento.
--    Nome do empreendimento e rótulo da unidade ficam copiados para a venda não depender
--    de a Central de Lançamentos manter a linha original.
create table if not exists public.compra_vendas (
  id                   uuid primary key default gen_random_uuid(),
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
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now()
);
create index if not exists compra_vendas_lancamento_idx on public.compra_vendas (lancamento_id, criado_em desc);
create index if not exists compra_vendas_unidade_idx on public.compra_vendas (unidade_id);

create or replace function public.compra_tocar_atualizado_em()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;
drop trigger if exists compra_vendas_atualizado_em on public.compra_vendas;
create trigger compra_vendas_atualizado_em
  before update on public.compra_vendas
  for each row execute function public.compra_tocar_atualizado_em();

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

-- Gera um novo convite: revoga o anterior (se houver) e cria o novo na mesma transação.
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
begin
  if p_venda_id is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_dias is null or p_dias not between 1 and 30 then
    raise exception 'compra_criar_convite: parametros invalidos' using errcode = '22023';
  end if;
  -- Trava a venda para dois cliques simultâneos não criarem dois convites abertos.
  perform 1 from public.compra_vendas v where v.id = p_venda_id for update;
  if not found then
    raise exception 'compra_criar_convite: venda inexistente' using errcode = 'P0002';
  end if;
  update public.compra_convites c set revogado_em = now()
   where c.venda_id = p_venda_id and c.revogado_em is null;
  return query
    insert into public.compra_convites as c (venda_id, token_hash, expira_em)
    values (p_venda_id, p_token_hash, now() + make_interval(days => p_dias))
    returning c.id, c.expira_em;
end;
$$;

-- Confere um token (pelo hash) e registra o acesso. Devolve vazio se não existe, expirou ou foi revogado.
create or replace function public.compra_abrir_convite(p_token_hash text)
returns table (convite_id uuid, venda_id uuid, expira_em timestamptz)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  return query
    update public.compra_convites c
       set acessos = least(c.acessos, 2000000000) + 1, ultimo_acesso_em = now()
     where c.token_hash = p_token_hash and c.revogado_em is null and c.expira_em > now()
    returning c.id, c.venda_id, c.expira_em;
end;
$$;

-- 3) Documentos do cliente (arquivos no bucket privado compra-documentos).
create table if not exists public.compra_documentos (
  id             uuid primary key default gen_random_uuid(),
  venda_id       uuid not null references public.compra_vendas(id) on delete cascade,
  pessoa         text not null check (pessoa in ('comprador', 'conjuge')),
  tipo           text not null check (tipo in ('rg', 'cnh', 'cpf', 'comprovante_residencia',
                                               'certidao_estado_civil', 'comprovante_renda', 'outro')),
  caminho        text not null unique check (length(caminho) between 1 and 400 and caminho !~ '\.\.'),
  nome_original  text check (nome_original is null or length(nome_original) <= 200),
  mime           text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf')),
  tamanho        integer not null check (tamanho between 1 and 8388608),
  criado_em      timestamptz not null default now()
);
create index if not exists compra_documentos_venda_idx on public.compra_documentos (venda_id, criado_em);

-- 4) Permissões: RLS ligado e nenhuma política. O Supabase concede ALL por padrão a anon,
--    authenticated e service_role: revoga tudo e devolve só o necessário ao service_role.
alter table public.compra_vendas enable row level security;
alter table public.compra_convites enable row level security;
alter table public.compra_documentos enable row level security;

revoke all on public.compra_vendas, public.compra_convites, public.compra_documentos
  from public, anon, authenticated, service_role;
grant select, insert, update on public.compra_vendas to service_role;
grant select, insert, update on public.compra_convites to service_role;
grant select, insert, delete on public.compra_documentos to service_role;

revoke all on function public.compra_tocar_atualizado_em() from public, anon, authenticated, service_role;
revoke all on function public.compra_criar_convite(uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.compra_abrir_convite(text) from public, anon, authenticated, service_role;
grant execute on function public.compra_criar_convite(uuid, text, integer) to service_role;
grant execute on function public.compra_abrir_convite(text) to service_role;

comment on table public.compra_vendas is 'compranaplanta: vendas na planta. Só service_role (servidor do app).';
comment on table public.compra_convites is 'compranaplanta: convites do cliente. Só o hash SHA-256 do token. Só service_role.';
comment on table public.compra_documentos is 'compranaplanta: documentos do cliente no bucket privado compra-documentos. Só service_role.';

-- 5) Bucket privado para os documentos. Sem políticas em storage.objects: anon e authenticated
--    não leem nem gravam; o servidor usa a service_role e entrega links assinados curtos.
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

-- Reversão (só com autorização; apaga vendas, convites e registros de documentos):
-- begin;
--   drop function if exists public.compra_abrir_convite(text);
--   drop function if exists public.compra_criar_convite(uuid, text, integer);
--   drop table if exists public.compra_documentos;
--   drop table if exists public.compra_convites;
--   drop trigger if exists compra_vendas_atualizado_em on public.compra_vendas;
--   drop table if exists public.compra_vendas;
--   drop function if exists public.compra_tocar_atualizado_em();
--   -- O bucket só pode ser removido vazio (apague os arquivos pelo painel antes):
--   -- delete from storage.buckets where id = 'compra-documentos';
-- commit;
