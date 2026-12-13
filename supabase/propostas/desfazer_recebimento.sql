-- Suspender os envios primeiro. Preserva fichas e documentos já aceitos.
begin;
set local lock_timeout='5s';
lock table public.compra_vendas in access exclusive mode;
do $$ begin
  if exists(select from public.compra_vendas where recebimento is not null) then
    raise exception 'Ha envios pendentes';
  end if;
end $$;
drop function public.compra_reservar_envio(text,uuid,jsonb);
drop function public.compra_resolver_envio(uuid,uuid,text,text,jsonb);
alter table public.compra_vendas drop column recebimento;
commit;
