-- Fora das migrações automáticas. Homologar com Storage privado antes de autorizar.
begin;
set local lock_timeout = '5s';
alter table public.compra_vendas add column recebimento jsonb,
  add constraint compra_recebimento_aberto check (recebimento is null or
    (status = 'aguardando_cliente' and eliminacao_iniciada_em is null and dados_removidos_em is null));
grant update (recebimento) on public.compra_vendas to service_role;

-- O servidor gera uma chave exclusiva por tentativa. Uma reserva não expira
-- sozinha, pois o Storage pode concluir uma gravação depois do timeout.
create function public.compra_reservar_envio(p_hash text, p_chave uuid, p_itens jsonb)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  v uuid;
  c uuid;
  itens jsonb := '[]';
  item jsonb;
  ext text;
  total bigint := 0;
begin
  if p_chave is null or jsonb_typeof(p_itens) is distinct from 'array'
     or jsonb_array_length(p_itens) not between 1 and 36 then
    raise exception 'lote invalido' using errcode='22023';
  end if;
  select x.id into v from public.compra_vendas x join public.compra_convites y on y.venda_id=x.id
    where y.token_hash=p_hash and x.status='aguardando_cliente' and x.recebimento is null
      and x.eliminacao_iniciada_em is null and x.dados_removidos_em is null for update of x;
  if v is null then return null; end if;
  select id into c from public.compra_convites where venda_id=v and token_hash=p_hash
    and revogado_em is null for update;
  if c is null or not exists (select from public.compra_convites where id=c and expira_em>clock_timestamp())
    then return null; end if;
  for item in select value from jsonb_array_elements(p_itens) loop
    ext := case item->>'mime' when 'image/jpeg' then 'jpg' when 'image/png' then 'png'
      when 'image/webp' then 'webp' when 'image/heic' then 'heic' when 'application/pdf' then 'pdf' end;
    if ext is null or coalesce(item->>'pessoa','') not in ('comprador','conjuge')
      or coalesce(item->>'tipo','') not in ('rg','cnh','cpf','comprovante_residencia','certidao_estado_civil','comprovante_renda')
      or coalesce(item->>'tamanho','') !~ '^[1-9][0-9]{0,6}$' or (item->>'tamanho')::int > 8388608 then
      raise exception 'item invalido' using errcode='22023';
    end if;
    total := total + (item->>'tamanho')::int;
    itens := itens || jsonb_build_object('pessoa',item->>'pessoa','tipo',item->>'tipo','mime',item->>'mime',
      'tamanho',(item->>'tamanho')::int,'caminho',v::text || '/' || gen_random_uuid()::text || '.' || ext);
  end loop;
  if total > 50331648 or exists (select from jsonb_array_elements(itens) i
     group by i->>'pessoa',i->>'tipo' having count(*) > 6) then
    raise exception 'limite do lote' using errcode='22023';
  end if;
  update public.compra_vendas set recebimento=jsonb_build_object('chave',p_chave,'convite',c,
    'inicio',clock_timestamp(),'itens',itens,'fase','gravando') where id=v;
  return jsonb_build_object('venda',v,'itens',itens);
end $$;

-- Todas as decisões sobre o lote são serializadas pela venda. Antes de apagar
-- qualquer objeto é obrigatório obter 'limpar'. Nunca apagar se a resposta se perdeu.
create function public.compra_resolver_envio(p_venda uuid, p_chave uuid, p_acao text, p_hash text, p_ficha jsonb)
returns text language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  r jsonb;
  anterior text;
  c uuid;
begin
  select recebimento,dados->>'protocolo' into r,anterior from public.compra_vendas where id=p_venda for update;
  if p_chave is null or not found then return 'indisponivel'; end if;
  if anterior=p_chave::text then return 'recebido'; end if;
  if r->>'chave' is distinct from p_chave::text then return 'indisponivel'; end if;
  if p_acao='cancelar' then
    if exists(select from public.compra_bloqueios_legais where venda_id=p_venda and liberado_em is null)
      then return 'pendente'; end if;
    update public.compra_vendas set recebimento=r || '{"fase":"limpeza"}'::jsonb where id=p_venda;
    return 'limpar';
  end if;
  if p_acao='liberar' and r->>'fase'='limpeza' then
    if exists (select from storage.objects o join jsonb_array_elements(r->'itens') i on o.name=i->>'caminho'
       where o.bucket_id='compra-documentos') then return 'pendente'; end if;
    update public.compra_vendas set recebimento=null where id=p_venda;
    return 'liberado';
  end if;
  if p_acao is distinct from 'confirmar' or r->>'fase' <> 'gravando' then return 'indisponivel'; end if;
  if jsonb_typeof(p_ficha) is distinct from 'object' or jsonb_typeof(p_ficha->'titular') is distinct from 'object'
    or octet_length(p_ficha::text)>16384 then return 'invalido'; end if;
  select id into c from public.compra_convites where venda_id=p_venda and id=(r->>'convite')::uuid
    and token_hash=p_hash and revogado_em is null for update;
  if c is null or not exists (select from public.compra_convites where id=c and expira_em>clock_timestamp())
    then return 'indisponivel'; end if;
  if exists (select from jsonb_array_elements(r->'itens') i where not exists
    (select from storage.objects o where o.bucket_id='compra-documentos' and o.name=i->>'caminho'
     and o.metadata->>'size'=i->>'tamanho' and o.metadata->>'mimetype'=i->>'mime'))
    then return 'incompleto'; end if;
  insert into public.compra_documentos(venda_id,pessoa,tipo,caminho,mime,tamanho)
    select p_venda,i->>'pessoa',i->>'tipo',i->>'caminho',i->>'mime',(i->>'tamanho')::integer
    from jsonb_array_elements(r->'itens') i;
  update public.compra_vendas set recebimento=null, status='enviada', enviada_em=clock_timestamp(),
    dados=dados || jsonb_build_object('protocolo',p_chave,'ficha',p_ficha) where id=p_venda;
  return 'recebido';
end $$;
revoke all on function public.compra_reservar_envio(text,uuid,jsonb),
  public.compra_resolver_envio(uuid,uuid,text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.compra_reservar_envio(text,uuid,jsonb),
  public.compra_resolver_envio(uuid,uuid,text,text,jsonb) to service_role;
commit;
