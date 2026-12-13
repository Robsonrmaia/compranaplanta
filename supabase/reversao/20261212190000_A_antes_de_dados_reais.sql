-- Reversão A da migração 20261212190000_compra_vendas_convites: ANTES de existirem dados reais.
-- Fica fora de supabase/migrations para nunca ser aplicada por engano. Só com autorização do Robson.
-- Script completo e independente do B. Roda numa única transação; se qualquer conferência falhar,
-- nada é desfeito.
--
-- Antes de rodar:
--   1. Interromper as gravações do Compra na Planta (tirar o app do ar ou bloquear /api/vendas e
--      /api/convite). Os outros sistemas do CRM continuam funcionando.
--   2. Conferir que o bucket compra-documentos está vazio.
-- Depois de rodar: remover o bucket vazio pelo painel ou pela API do Storage.
--
-- Travas: só as tabelas compra_* (ACCESS EXCLUSIVE), que nenhum outro sistema usa. Apagar as chaves
-- estrangeiras pede uma trava curta em lancamentos e lancamento_unidades; com lock_timeout de 5 s,
-- o script desiste em vez de enfileirar as gravações do CRM.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Trava primeiro, confere depois: nada entra entre a conferência e a remoção.
lock table public.compra_vendas, public.compra_convites, public.compra_documentos,
           public.compra_retencao, public.compra_bloqueios_legais, public.compra_eliminacoes
  in access exclusive mode;

do $$
begin
  if exists (select from pg_catalog.pg_attribute where attrelid='public.compra_vendas'::regclass
             and attname='recebimento' and not attisdropped) then
    raise exception 'Desfaca a proposta de recebimento antes da reversao geral';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'compra-documentos') then
    raise exception 'reversao A: ha arquivos no bucket compra-documentos';
  end if;
  if exists (select 1 from public.compra_vendas) or exists (select 1 from public.compra_convites)
     or exists (select 1 from public.compra_documentos) or exists (select 1 from public.compra_eliminacoes)
     or exists (select 1 from public.compra_bloqueios_legais)
     or exists (select 1 from public.compra_retencao where aprovado_em is not null) then
    raise exception 'reversao A: ja existem dados; use a reversao B';
  end if;
end $$;

drop function if exists public.compra_concluir_eliminacao(uuid);
drop function if exists public.compra_preparar_eliminacao(uuid, text, text, text, text);
drop function if exists public.compra_vendas_elegiveis_eliminacao();
drop function if exists public.compra_prazo_cumprido(text, timestamptz);
drop function if exists public.compra_abrir_convite(text);
drop function if exists public.compra_cancelar_convites(uuid);
drop function if exists public.compra_criar_convite(uuid, text, integer);
drop function if exists public.compra_criar_venda_com_convite(uuid, uuid, uuid, text, text, text, integer);
drop table public.compra_eliminacoes;
drop table public.compra_bloqueios_legais;
drop table public.compra_retencao;
drop table public.compra_documentos;
drop table public.compra_convites;
drop table public.compra_vendas;
drop function if exists public.compra_documentos_antes_inserir();
drop function if exists public.compra_convites_antes_inserir();
drop function if exists public.compra_vendas_ao_encerrar();
drop function if exists public.compra_vendas_antes_atualizar();
commit;
