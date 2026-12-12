/**
 * Eliminação controlada de dados pessoais de uma venda encerrada (LGPD). Não roda sozinha e não
 * tem rota nem botão ainda: só quando um administrador pedir. O banco exige venda encerrada, sem
 * bloqueio legal e com prazo de retenção aprovado e cumprido, ou exceção com quem autorizou e o
 * fundamento.
 *
 * 1. compra_preparar_eliminacao: trava a venda, marca "eliminação em andamento" (a venda não reabre,
 *    não recebe convite nem documento), revoga convites, registra o pedido e devolve os arquivos.
 *    Se a venda já foi eliminada, devolve o pedido concluído e nada mais é feito.
 * 2. Apaga os arquivos no bucket privado (os registrados e qualquer outro sob "<venda_id>/").
 *    Isso roda FORA da transação do banco.
 * 3. compra_concluir_eliminacao: revalida tudo, confere no Storage que nada sobrou e só então apaga
 *    os registros dos documentos e remove os dados pessoais. Pedido já concluído devolve o resultado
 *    anterior sem refazer nada.
 * Se algo falhar no meio, repetir é seguro: o pedido pendente é reaproveitado e revalidado.
 */
import { ehUuid } from './vendas.js';

export const BUCKET_DOCUMENTOS = 'compra-documentos';
const LOTE = 100;
export const MOTIVOS = ['prazo_de_retencao', 'pedido_do_titular', 'excecao_autorizada'] as const;
export type Motivo = (typeof MOTIVOS)[number];

export type ResultadoEliminacao = {
  eliminacaoId: string; arquivosApagados: number; documentosRemovidos: number; jaConcluida: boolean;
};
export type Excecao = { autorizadaPor: string; fundamento: string };

export type CodigoEliminacao =
  | 'invalido' | 'pedido_inexistente' | 'venda_incompativel' | 'retencao_nao_cumprida'
  | 'bloqueio_legal' | 'arquivos_restantes' | 'falha';

export class ErroEliminacao extends Error {
  constructor(public codigo: CodigoEliminacao, message: string) { super(message); }
}

const ERROS: Record<string, [CodigoEliminacao, string]> = {
  '22023': ['invalido', 'Dados inválidos.'],
  P0002: ['pedido_inexistente', 'Venda ou pedido de eliminação não encontrado.'],
  CN005: ['venda_incompativel', 'A venda precisa estar encerrada, em eliminação e ainda com os dados.'],
  CN003: ['retencao_nao_cumprida', 'O prazo de retenção aprovado ainda não foi cumprido e não há exceção autorizada.'],
  CN004: ['bloqueio_legal', 'Há um bloqueio legal ativo para esta venda.'],
  CN006: ['arquivos_restantes', 'Ainda há arquivos da venda no Storage. Nada foi removido do banco.'],
};
const traduzir = (error: any): ErroEliminacao => {
  const [codigo, msg] = ERROS[String(error?.code || '')] || ['falha', 'Falha ao eliminar os dados.'];
  return new ErroEliminacao(codigo, msg);
};
const linhaDe = (data: any) => (Array.isArray(data) ? data[0] : data);

async function listarSobPrefixo(storage: any, vendaId: string): Promise<string[]> {
  const nomes: string[] = [];
  for (let offset = 0; ; offset += LOTE) {
    const { data, error } = await storage.list(vendaId, { limit: LOTE, offset });
    if (error) throw new ErroEliminacao('falha', 'Não foi possível listar os arquivos.');
    for (const item of data || []) if (item?.name) nomes.push(`${vendaId}/${item.name}`);
    if (!data || data.length < LOTE) return nomes;
  }
}

export async function eliminarDadosDaVenda(
  supabase: any, vendaId: string, motivo: Motivo, solicitante: string, excecao?: Excecao,
): Promise<ResultadoEliminacao> {
  if (!ehUuid(vendaId) || !MOTIVOS.includes(motivo)) throw new ErroEliminacao('invalido', 'Dados inválidos.');
  const preparo = await supabase.rpc('compra_preparar_eliminacao', {
    p_venda_id: vendaId, p_motivo: motivo, p_solicitante: solicitante,
    p_excecao_autorizada_por: excecao?.autorizadaPor ?? null, p_excecao_fundamento: excecao?.fundamento ?? null,
  });
  if (preparo.error) throw traduzir(preparo.error);
  const pedido = linhaDe(preparo.data);
  if (!pedido?.eliminacao_id) throw new ErroEliminacao('falha', 'Pedido de eliminação sem retorno.');
  if (pedido.status === 'concluida') {
    // Já eliminada antes (resposta perdida): devolve o resultado anterior, sem apagar nada de novo.
    return { eliminacaoId: pedido.eliminacao_id, arquivosApagados: 0, documentosRemovidos: Number(pedido.documentos_removidos) || 0, jaConcluida: true };
  }

  const storage = supabase.storage.from(BUCKET_DOCUMENTOS);
  const caminhos = new Set<string>((pedido.caminhos || []).filter((c: unknown) => typeof c === 'string' && c.startsWith(`${vendaId}/`)));
  for (const c of await listarSobPrefixo(storage, vendaId)) caminhos.add(c);
  const lista = [...caminhos];
  for (let i = 0; i < lista.length; i += LOTE) {
    const { error } = await storage.remove(lista.slice(i, i + LOTE));
    if (error) throw new ErroEliminacao('falha', 'Não foi possível apagar os arquivos. Nada foi removido do banco; tente de novo.');
  }

  const fim = await supabase.rpc('compra_concluir_eliminacao', { p_eliminacao_id: pedido.eliminacao_id });
  if (fim.error) throw traduzir(fim.error);
  const r = linhaDe(fim.data);
  return {
    eliminacaoId: pedido.eliminacao_id, arquivosApagados: lista.length,
    documentosRemovidos: Number(r?.documentos_removidos) || 0, jaConcluida: r?.ja_concluida === true,
  };
}
