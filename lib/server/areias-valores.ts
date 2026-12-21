// Condições de pagamento do Areias do Sul. Desde 21/12 o cliente envia só os dados pessoais: a parte 04
// (parcelas, dia de vencimento e observações) é definida depois pela equipe, pela Íris, com a confirmação
// da Gisele ou do Robson. Os valores ficam em dados.valores, separados da ficha que o cliente enviou
// (dados.areias), e a ficha completa é a junção das duas.
import { conferenciaAreias, dataReal } from './areias-conferencia.js';
import { totaisAreias } from './areias-pdf.js';

export const LINHAS_PLANO = ['Ato', '30 dias', '60 dias', '90 dias', '120 dias', 'Mensal 1', 'Mensal 2', 'Semestral', 'Anual', 'Única', 'Móvel', 'Financiamento'];
export const DIAS_VENCIMENTO = ['Dia 05', 'Dia 10', 'Dia 15', 'Dia 20', 'Dia 25'];
export const CAMPOS_VALORES = [...LINHAS_PLANO.flatMap((_, i) => [1, 2, 4].map(j => 'r' + i + 'c' + j)), 'dia', 'obs'];
const VALORES = new Set(CAMPOS_VALORES);
const VALOR = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/;
const fixa = (i: number) => i < 5 || i >= 9;

/** A ficha sem a parte 04: o que o cliente pode enviar. */
export function semValores<T extends Record<string, unknown>>(f: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(f || {}).filter(([k]) => !VALORES.has(k)));
}

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Ficha completa da venda: o que o cliente enviou, com os valores definidos pela equipe por cima. */
export function fichaCompleta(dados: any): Record<string, string> | null {
  const areias = objeto(dados?.areias) ? dados.areias : null;
  if (!areias) return null;
  const valores = objeto(dados?.valores) && objeto(dados.valores.campos) ? dados.valores.campos : null;
  return (valores ? { ...semValores(areias), ...valores } : { ...areias }) as Record<string, string>;
}

export type EntradaValores = { plano: unknown; dia?: unknown; obs?: unknown };

/**
 * Lê o plano enviado pela Íris: texto JSON com até 12 linhas [índice, quantidade, valor, 1º vencimento],
 * por exemplo [[0,1,"20.000,00","2027-01-10"],[5,24,"2.500,00","2027-02-10"]]. Confere tudo como a página.
 */
export function lerPlano(e: EntradaValores): { campos: Record<string, string> } | { erro: string } {
  let linhas: unknown;
  try { linhas = typeof e.plano === 'string' ? JSON.parse(e.plano) : null; } catch { linhas = null; }
  if (!Array.isArray(linhas) || !linhas.length || linhas.length > 12) return { erro: 'Informe de 1 a 12 parcelas.' };
  const campos: Record<string, string> = {};
  const vistas = new Set<number>();
  for (const l of linhas) {
    if (!Array.isArray(l) || l.length !== 4) return { erro: 'Parcela em formato inválido.' };
    const [i, qtd, valor, venc] = l;
    if (!Number.isInteger(i) || i < 0 || i > 11 || vistas.has(i)) return { erro: 'Tipo de parcela inválido ou repetido.' };
    vistas.add(i);
    const nome = LINHAS_PLANO[i];
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 9999 || (fixa(i) && qtd !== 1)) return { erro: `Quantidade inválida em ${nome}.` };
    if (typeof valor !== 'string' || !VALOR.test(valor) || !/[1-9]/.test(valor)) return { erro: `Valor inválido em ${nome}. Use, por exemplo, 2.500,00.` };
    if (typeof venc !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(venc) || !dataReal(venc)) return { erro: `1º vencimento inválido em ${nome}.` };
    campos['r' + i + 'c1'] = String(qtd);
    campos['r' + i + 'c2'] = valor;
    campos['r' + i + 'c4'] = venc;
  }
  if (e.dia !== undefined && e.dia !== null && e.dia !== '') {
    if (typeof e.dia !== 'string' || !DIAS_VENCIMENTO.includes(e.dia)) return { erro: 'Dia de vencimento inválido. Use 05, 10, 15, 20 ou 25.' };
    campos.dia = e.dia;
  }
  if (e.obs !== undefined && e.obs !== null && e.obs !== '') {
    if (typeof e.obs !== 'string' || e.obs.trim().length > 1000) return { erro: 'Observações grandes demais (até 1000 caracteres).' };
    if (e.obs.trim()) campos.obs = e.obs.trim();
  }
  const t = totaisAreias(campos);
  if (t.soma === 'Revisar parcelas') return { erro: 'Revise os valores das parcelas.' };
  return { campos };
}

/** Resumo legível do plano, sem dados pessoais: para a Íris mostrar antes de gravar. */
export function resumoPlano(campos: Record<string, string>) {
  const t = totaisAreias(campos);
  const linhas = LINHAS_PLANO.map((parcela, i) => ({ parcela, quantidade: campos['r' + i + 'c1'], valor: campos['r' + i + 'c2'], total: t.linhas[i], vencimento: campos['r' + i + 'c4'] }))
    .filter(l => l.valor);
  return { linhas, total: t.soma, dia: campos.dia || null, obs: campos.obs || null };
}

/** Pontos de coerência do plano com a ficha (vencimentos antes da data da proposta, fora de ordem). */
export function conferirPlano(ficha: Record<string, unknown>, referencia: Date) {
  return conferenciaAreias(ficha, referencia).filter(p => /^r\d+c\d$|^dia$/.test(p.campo)).map(p => p.texto);
}
