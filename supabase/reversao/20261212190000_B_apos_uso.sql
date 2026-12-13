-- Reversão B da migração 20261212190000_compra_vendas_convites: DEPOIS do uso do app (há dados reais).
-- Fica fora de supabase/migrations para nunca ser aplicada por engano. Só com autorização do Robson.
-- Script completo e independente do A. APAGA vendas, convites, registros de documentos, bloqueios
-- e o histórico de eliminações. Roda numa única transação; se qualquer conferência falhar, nada muda.
--
-- Antes de rodar:
--   1. Interromper as gravações do Compra na Planta (tirar o app do ar ou bloquear /api/vendas e
--      /api/convite). Os outros sistemas do CRM continuam funcionando.
--   2. Rodar a conferência prévia OBRIGATÓRIA, somente leitura:
--      20261212190000_B0_conferencia_previa.sql. Ela mostra bloqueios legais, obrigações de
--      conservação, eliminações pendentes e o que precisa ser exportado. Se der PARE, parar aqui.
--   3. Registrar a decisão sobre o que a conferência apontou e exportar o que precisa ser guardado
--      (vendas, histórico de eliminações, bloqueios, documentos).
--   4. Só então apagar TODOS os arquivos do bucket compra-documentos pela API do Storage. O script
--      recusa se sobrar arquivo, para não deixar documento sem registro.
--   5. Contar as vendas: select count(*) from public.compra_vendas;
--   6. Preencher as três confirmações abaixo (descomentar; N é o número contado e C o código da
--      conferência prévia). Se algo mudou depois da conferência, B recusa: refazer o passo 2.
-- Depois de rodar: remover o bucket vazio pelo painel ou pela API do Storage.
--
-- Travas: só as tabelas compra_* (ACCESS EXCLUSIVE). lock_timeout de 5 s para não segurar o CRM.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Confirmações explícitas (obrigatórias):
-- set local compra.confirmo_reversao_apos_uso = 'APAGAR DADOS DO COMPRA NA PLANTA';
-- set local compra.vendas_esperadas = 'N';
-- set local compra.codigo_conferencia = 'C';

lock table public.compra_vendas, public.compra_convites, public.compra_documentos,
           public.compra_retencao, public.compra_bloqueios_legais, public.compra_eliminacoes
  in access exclusive mode;

set local timezone = 'UTC';
set local datestyle = 'ISO, YMD';

do $$
declare
  v_vendas integer;
  v_codigo text;
begin
  if exists (select from pg_catalog.pg_attribute where attrelid='public.compra_vendas'::regclass
             and attname='recebimento' and not attisdropped) then
    raise exception 'Desfaca a proposta de recebimento antes da reversao geral';
  end if;
  if coalesce(current_setting('compra.confirmo_reversao_apos_uso', true), '') <> 'APAGAR DADOS DO COMPRA NA PLANTA' then
    raise exception 'reversao B: confirmacao ausente';
  end if;
  select count(*) into v_vendas from public.compra_vendas;
  if coalesce(current_setting('compra.vendas_esperadas', true), '') <> v_vendas::text then
    raise exception 'reversao B: o numero de vendas (%) nao confere com a confirmacao', v_vendas;
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'compra-documentos') then
    raise exception 'reversao B: ha arquivos no bucket; apague-os antes para nao deixar orfaos';
  end if;
  if exists (select 1 from public.compra_eliminacoes where status = 'aguardando_arquivos') then
    raise exception 'reversao B: ha eliminacao pendente; conclua-a antes';
  end if;
  if exists (select 1 from public.compra_bloqueios_legais where liberado_em is null) then
    raise exception 'reversao B: ha bloqueio legal ativo; os dados precisam ser conservados';
  end if;
  -- Mesma ordem e serialização em B0 e B. Só os resumos das linhas entram na agregação.
  -- O Storage deve ser esvaziado entre as etapas e é conferido à parte.
  select encode(sha256(convert_to(concat_ws('|',
    (select coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'),
                                '' order by t.id), '') from public.compra_vendas t),
    (select coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'),
                                '' order by t.id), '') from public.compra_convites t),
    (select coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'),
                                '' order by t.id), '') from public.compra_documentos t),
    (select coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'),
                                '' order by t.id), '') from public.compra_retencao t),
    (select coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'),
                                '' order by t.id), '') from public.compra_bloqueios_legais t),
    (select coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'),
                                '' order by t.id), '') from public.compra_eliminacoes t)
  ), 'UTF8')), 'hex') into v_codigo;
  if coalesce(current_setting('compra.codigo_conferencia', true), '') <> v_codigo then
    raise exception 'reversao B: codigo de conferencia ausente ou desatualizado; rode a conferencia previa (B0) de novo';
  end if;
  raise notice 'reversao B: removendo % vendas', v_vendas;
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
