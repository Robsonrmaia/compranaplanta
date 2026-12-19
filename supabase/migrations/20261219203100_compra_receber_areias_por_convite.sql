create or replace function public.compra_receber_areias(p_hash text,p_ficha jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare venda public.compra_vendas%rowtype; convite public.compra_convites%rowtype;
begin
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_ficha is null or jsonb_typeof(p_ficha)<>'object' or octet_length(p_ficha::text)>24576
    or length(trim(coalesce(p_ficha->>'titular.nome','')))<2 or p_ficha->>'confirmacao' is distinct from 'sim' then return false; end if;
 select * into venda from public.compra_vendas where id=(select venda_id from public.compra_convites where token_hash=p_hash) for update;
 if not found or venda.eliminacao_iniciada_em is not null or venda.dados_removidos_em is not null
    or lower(trim(venda.empreendimento_nome)) not in ('residencial areias do sul','areias do sul') then return false; end if;
 select * into convite from public.compra_convites where venda_id=venda.id and token_hash=p_hash for update;
 if not found or convite.revogado_em is not null or convite.expira_em<=clock_timestamp() then return false; end if;
 if nullif(trim(venda.unidade_rotulo),'') is not null then
   if p_ficha->>'unidade' is distinct from venda.unidade_rotulo then return false; end if;
 end if;
 if venda.status='enviada' then return coalesce(venda.dados->'areias'=p_ficha,false); end if;
 if venda.status<>'aguardando_cliente' or venda.dados ? 'areias' then return false; end if;
 update public.compra_vendas set dados=jsonb_set(dados,'{areias}',p_ficha),status='enviada',enviada_em=clock_timestamp(),atualizado_em=clock_timestamp() where id=venda.id;
 return true;
end $$;
revoke all on function public.compra_receber_areias(text,jsonb) from public,anon,authenticated;
grant execute on function public.compra_receber_areias(text,jsonb) to service_role;