// PDF da ficha do Areias do Sul para a equipe, pela Íris. É a única resposta da rota da Íris com dados
// pessoais completos. Quem garante o destino é a Íris: só o Telegram privado da Gisele ou do Robson.
import { ehUuid } from './vendas.js';
import { lerVenda, type Resultado } from './assinatura.js';
import { fichaCompleta } from './areias-valores.js';
import { pdfAreias } from './areias-pdf.js';
import { naoCabem } from './areias-campos.js';

const PEDEM = new Set(['gisele', 'robson']);

export async function pdfDaFicha(vendaId: unknown, pedidoPor: unknown): Promise<Resultado> {
  if (!ehUuid(vendaId)) return { status: 400, corpo: { success: false, error: 'Venda inválida.' } };
  if (typeof pedidoPor !== 'string' || !PEDEM.has(pedidoPor)) return { status: 400, corpo: { success: false, error: 'Informe quem pediu o PDF.' } };
  const v = await lerVenda(String(vendaId));
  if (!v) return { status: 404, corpo: { success: false, error: 'Venda não encontrada.' } };
  const ficha = v.enviada_em ? fichaCompleta(v.dados) : null;
  if (!ficha) return { status: 409, corpo: { success: false, code: 'sem_ficha', error: 'Esta venda ainda não tem ficha recebida.' } };
  const r = pdfAreias(ficha);
  // Os problemas citam trechos da ficha: não voltam na resposta.
  if (!('pdf' in r)) return { status: 409, corpo: { success: false, code: 'pdf_nao_montado', error: 'O PDF não pôde ser montado. ' + naoCabem(ficha).join('; ') + '.' } };
  return { status: 200, corpo: { success: true, pdf: r.pdf.toString('base64'), unidade: v.unidade_rotulo || null, valoresDefinidos: Boolean(v.dados?.valores?.campos) } };
}
