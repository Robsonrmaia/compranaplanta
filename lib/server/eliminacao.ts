/**
 * Eliminação controlada de dados pessoais de uma venda encerrada (LGPD). Não roda sozinha:
 * só quando um administrador pedir, e o banco recusa vendas abertas.
 *
 * 1. compra_preparar_eliminacao: trava a venda, revoga convites, registra o pedido e devolve os arquivos.
 * 2. Apaga os arquivos no bucket privado (os registrados e qualquer outro sob "<venda_id>/").
 * 3. compra_concluir_eliminacao: o banco confere no Storage que nada sobrou; só então apaga os
 *    registros dos documentos e anonimiza a venda. Se sobrar arquivo, recusa e nada muda.
 * Se algo falhar no meio, repetir é seguro: o pedido pendente é reaproveitado.
 */
import { ehUuid } from './vendas.js';

export const BUCKET_DOCUMENTOS = 'compra-documentos';
const LOTE = 100;

export type ResultadoEliminacao = { eliminacaoId: string; arquivosApagados: number; documentosRemovidos: number };

export class ErroEliminacao extends Error {
  constructor(public codigo: 'invalido' | 'nao_encontrada' | 'venda_aberta' | 'arquivos_restantes' | 'falha', message: string) { super(message); }
}

const traduzir = (error: any): ErroEliminacao => {
  const c = String(error?.code || '');
  if (c === 'P0002') return new ErroEliminacao('nao_encontrada', 'Venda ou pedido não encontrado.');
  if (c === '55000') return new ErroEliminacao('venda_aberta', 'A venda precisa estar encerrada e ainda não eliminada.');
  if (c === '22023') return new ErroEliminacao('invalido', 'Dados inválidos.');
  return new ErroEliminacao('falha', 'Falha ao eliminar os dados.');
};

async function listarSobPrefixo(storage: any, vendaId: string): Promise<string[]> {
  const nomes: string[] = [];
  for (let offset = 0; ; offset += LOTE) {
    const { data, error } = await storage.list(vendaId, { limit: LOTE, offset });
    if (error) throw new ErroEliminacao('falha', 'Não foi possível listar os arquivos.');
    for (const item of data || []) if (item?.name) nomes.push(`${vendaId}/${item.name}`);
    if (!data || data.length < LOTE) return nomes;
  }
}

export async function eliminarDadosDaVenda(supabase: any, vendaId: string, motivo: string, solicitante: string): Promise<ResultadoEliminacao> {
  if (!ehUuid(vendaId)) throw new ErroEliminacao('invalido', 'Venda inválida.');
  const preparo = await supabase.rpc('compra_preparar_eliminacao', { p_venda_id: vendaId, p_motivo: motivo, p_solicitante: solicitante });
  if (preparo.error) throw traduzir(preparo.error);
  const linha = Array.isArray(preparo.data) ? preparo.data[0] : preparo.data;
  if (!linha?.eliminacao_id) throw new ErroEliminacao('falha', 'Pedido de eliminação sem retorno.');

  const storage = supabase.storage.from(BUCKET_DOCUMENTOS);
  const caminhos = new Set<string>((linha.caminhos || []).filter((c: unknown) => typeof c === 'string' && c.startsWith(`${vendaId}/`)));
  for (const c of await listarSobPrefixo(storage, vendaId)) caminhos.add(c);
  const lista = [...caminhos];
  for (let i = 0; i < lista.length; i += LOTE) {
    const { error } = await storage.remove(lista.slice(i, i + LOTE));
    if (error) throw new ErroEliminacao('falha', 'Não foi possível apagar os arquivos. Nada foi anonimizado; tente de novo.');
  }

  const fim = await supabase.rpc('compra_concluir_eliminacao', { p_eliminacao_id: linha.eliminacao_id });
  if (fim.error) {
    if (String(fim.error.code) === '55000') throw new ErroEliminacao('arquivos_restantes', 'Ainda há arquivos da venda no Storage. Nada foi anonimizado.');
    throw traduzir(fim.error);
  }
  return { eliminacaoId: linha.eliminacao_id, arquivosApagados: lista.length, documentosRemovidos: Number(fim.data) || 0 };
}
