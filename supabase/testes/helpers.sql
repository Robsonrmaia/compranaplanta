create schema teste;
grant usage on schema teste to service_role, anon, authenticated;
create function teste.ok(c boolean, rotulo text) returns void language plpgsql as $$
begin
  if c is not true then raise exception 'FALHA: %', rotulo; end if;
  raise notice 'OK %', rotulo;
end $$;
create function teste.espera_erro(cmd text, estado text, rotulo text) returns void language plpgsql as $$
begin
  begin
    execute cmd;
  exception when others then
    if sqlstate = estado then raise notice 'OK % (%)', rotulo, estado; return; end if;
    raise exception 'FALHA %: esperado %, veio % (%)', rotulo, estado, sqlstate, sqlerrm;
  end;
  raise exception 'FALHA %: esperado erro %, nao houve erro', rotulo, estado;
end $$;
create function teste.h(t text) returns text language sql immutable as $$ select md5(t) || md5(t || 'x') $$;
grant execute on all functions in schema teste to service_role, anon, authenticated;
