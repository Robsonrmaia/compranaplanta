-- Imita o necessário do Supabase do CRM (roles já existem no cluster).
create extension if not exists pgcrypto;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create table public.lancamentos (id uuid primary key default gen_random_uuid(), slug text, status text, ficha jsonb);
create table public.lancamento_unidades (id uuid primary key default gen_random_uuid(), lancamento_id uuid references public.lancamentos(id) on delete cascade, unidade text, tipologia text);
insert into public.lancamentos values ('11111111-1111-1111-1111-111111111111','mar-azul',null,'{"nome":"  Residencial   Mar Azul "}'),
  ('22222222-2222-2222-2222-222222222222','outro',null,'{"nome":5}');
insert into public.lancamento_unidades values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','101','2 quartos'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','22222222-2222-2222-2222-222222222222','201',null);
create schema storage;
grant usage on schema storage to service_role;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
grant all on storage.objects, storage.buckets to service_role;
