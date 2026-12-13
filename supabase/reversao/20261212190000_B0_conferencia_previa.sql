-- Conferência prévia da reversão B da migração 20261212190000_compra_vendas_convites.
-- OBRIGATÓRIA e SOMENTE LEITURA: roda numa transação read only e termina em rollback; não muda nada.
-- Rodar DEPOIS de interromper as gravações do app e ANTES de apagar qualquer arquivo do bucket
-- compra-documentos. Mostra:
--   1. bloqueios legais ativos (por categoria);
--   2. obrigações de conservação (bloqueios dessa categoria e vendas encerradas com prazo de
--      retenção não aprovado ou não cumprido, ainda com dados pessoais);
--   3. eliminações pendentes;
--   4. necessidade de exportação (dados pessoais, documentos, arquivos, histórico).
-- Resultado:
--   PARE            -> não apague arquivos e não rode a reversão B. Nenhum código é emitido.
--   DECIDIR/EXPORTAR -> só apague arquivos depois da decisão registrada (com base legal) e da
--                       exportação do que precisa ser guardado.
--   LIBERADO        -> nada a conservar nem a exportar.
-- Fora do PARE, emite um CODIGO DE CONFERENCIA. A reversão B exige esse código e recalcula: se
-- qualquer venda, convite, documento, eliminação, bloqueio ou prazo mudar depois desta conferência, B recusa
-- e esta conferência precisa ser refeita. Apagar os arquivos do Storage não muda o código.

begin transaction isolation level repeatable read read only;

set local timezone = 'UTC';
set local datestyle = 'ISO, YMD';

do $$
declare
  v_vendas       integer;
  v_abertas      integer;
  v_com_dados    integer;
  v_convites     integer;
  v_docs         integer;
  v_arquivos     integer;
  v_bloq         integer;
  v_bloq_cons    integer;
  v_bloq_disp    integer;
  v_bloq_outra   integer;
  v_prazo_aberto integer;
  v_aprovado     boolean;
  v_pendentes    integer;
  v_historico    integer;
  v_codigo       text;
  v_pare         boolean;
  v_decidir      boolean;
begin
  if exists (select from pg_catalog.pg_attribute where attrelid='public.compra_vendas'::regclass
             and attname='recebimento' and not attisdropped) then
    raise notice 'RESULTADO: PARE. Desfaca a proposta de recebimento antes da reversao geral.'; return;
  end if;
  select count(*),
         count(*) filter (where status not in ('concluida', 'cancelada')),
         count(*) filter (where dados_removidos_em is null),
         count(*) filter (where status in ('concluida', 'cancelada') and dados_removidos_em is null
                            and not public.compra_prazo_cumprido(status, encerrada_em))
    into v_vendas, v_abertas, v_com_dados, v_prazo_aberto
    from public.compra_vendas;
  select count(*) into v_convites from public.compra_convites;
  select count(*) into v_docs from public.compra_documentos;
  select count(*) into v_arquivos from storage.objects where bucket_id = 'compra-documentos';
  select count(*),
         count(*) filter (where categoria = 'obrigacao_de_conservacao'),
         count(*) filter (where categoria = 'disputa_contratual'),
         count(*) filter (where categoria = 'outra_necessidade_legal')
    into v_bloq, v_bloq_cons, v_bloq_disp, v_bloq_outra
    from public.compra_bloqueios_legais where liberado_em is null;
  select aprovado_em is not null into v_aprovado from public.compra_retencao;
  select count(*) filter (where status = 'aguardando_arquivos'), count(*)
    into v_pendentes, v_historico from public.compra_eliminacoes;

  raise notice '1. Bloqueios legais ativos: % (conservacao %, disputa %, outra %)', v_bloq, v_bloq_cons, v_bloq_disp, v_bloq_outra;
  raise notice '2. Obrigacoes de conservacao: bloqueios de conservacao %; vendas encerradas com dados e prazo nao cumprido %; prazos aprovados: %; vendas ainda abertas %',
    v_bloq_cons, v_prazo_aberto, case when coalesce(v_aprovado, false) then 'sim' else 'NAO' end, v_abertas;
  raise notice '3. Eliminacoes pendentes: %', v_pendentes;
  raise notice '4. Exportacao: vendas % (com dados pessoais %), convites %, documentos registrados %, arquivos no bucket %, historico de eliminacoes %',
    v_vendas, v_com_dados, v_convites, v_docs, v_arquivos, v_historico;

  v_pare := v_bloq > 0 or v_pendentes > 0;
  v_decidir := v_prazo_aberto > 0 or v_abertas > 0 or v_com_dados > 0 or v_convites > 0 or v_docs > 0 or v_arquivos > 0 or v_historico > 0;

  if v_pare then
    raise notice 'RESULTADO: PARE. Ha bloqueio legal ativo ou eliminacao pendente. Nao apague arquivos e nao rode a reversao B.';
    return;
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

  if v_decidir then
    raise notice 'RESULTADO: DECIDIR/EXPORTAR. Antes de apagar arquivos: registrar a decisao (com base legal) sobre os dados ainda em prazo ou abertos e exportar o que precisa ser guardado.';
  else
    raise notice 'RESULTADO: LIBERADO. Nada a conservar nem a exportar.';
  end if;
  raise notice 'CODIGO DE CONFERENCIA: %', v_codigo;
end $$;

rollback;
