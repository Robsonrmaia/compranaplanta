-- Reversão da migração 20261212190000_compra_vendas_convites. NÃO fica em supabase/migrations
-- para nunca ser aplicada por engano. Só com autorização do Robson. Escolha UM dos dois caminhos.
--
-- Regra comum: a reversão nunca roda com arquivos no bucket compra-documentos, para não deixar
-- documento físico sem registro. Arquivos saem antes, pelo fluxo de eliminação do app ou pela
-- API do Storage (o Supabase não permite apagar direto em storage.objects).
-- O bucket vazio é removido depois, pelo painel ou pela API do Storage.

-- =====================================================================================
-- A) ANTES de existirem dados reais (nenhuma venda criada). Recusa se houver qualquer linha.
-- =====================================================================================
begin;
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'compra-documentos') then
    raise exception 'reversao A: ha arquivos no bucket compra-documentos';
  end if;
  if exists (select 1 from public.compra_vendas) or exists (select 1 from public.compra_convites)
     or exists (select 1 from public.compra_documentos) or exists (select 1 from public.compra_eliminacoes) then
    raise exception 'reversao A: ja existem dados; use o caminho B';
  end if;
end $$;
drop function if exists public.compra_concluir_eliminacao(uuid);
drop function if exists public.compra_preparar_eliminacao(uuid, text, text);
drop function if exists public.compra_vendas_elegiveis_eliminacao();
drop function if exists public.compra_abrir_convite(text);
drop function if exists public.compra_cancelar_convites(uuid);
drop function if exists public.compra_criar_convite(uuid, text, integer);
drop function if exists public.compra_criar_venda_com_convite(uuid, uuid, uuid, text, text, text, integer);
drop table if exists public.compra_eliminacoes;
drop table if exists public.compra_retencao;
drop table if exists public.compra_documentos;
drop table if exists public.compra_convites;
drop table if exists public.compra_vendas;
drop function if exists public.compra_vendas_ao_encerrar();
drop function if exists public.compra_vendas_antes_atualizar();
commit;

-- =====================================================================================
-- B) DEPOIS do uso do app. Apaga vendas, convites, registros e o histórico de eliminações.
--    Antes: 1) exportar o que precisa ser guardado; 2) apagar todos os arquivos do bucket;
--    3) confirmar na mesma sessão com: set compra.confirmo_reversao_apos_uso = 'sim';
-- =====================================================================================
-- begin;
-- do $$
-- begin
--   if coalesce(current_setting('compra.confirmo_reversao_apos_uso', true), '') <> 'sim' then
--     raise exception 'reversao B: confirmacao ausente';
--   end if;
--   if exists (select 1 from storage.objects where bucket_id = 'compra-documentos') then
--     raise exception 'reversao B: ha arquivos no bucket; apague-os antes para nao deixar orfaos';
--   end if;
--   if exists (select 1 from public.compra_eliminacoes where status = 'aguardando_arquivos') then
--     raise exception 'reversao B: ha eliminacao pendente; conclua-a antes';
--   end if;
-- end $$;
-- (mesmos drops do caminho A, na mesma ordem)
-- commit;
