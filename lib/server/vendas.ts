/** Regras de entrada das vendas (validação no servidor; o navegador nunca é confiável). */

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const espacos = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** Nome do cliente: 2 a 160 caracteres, sem caracteres de controle. */
export const nomeCliente = (v: unknown): string | null => {
  const nome = espacos(v);
  if (nome.length < 2 || nome.length > 160) return null;
  if (/[\u0000-\u001f\u007f<>]/.test(nome)) return null;
  return nome;
};

/**
 * WhatsApp brasileiro em dígitos com DDI 55. Aceita "(73) 99816-7532", "073998167532", "+55 73 99816-7532".
 * Vazio → null (é opcional). Inválido → undefined.
 */
export const whatsappBr = (v: unknown): string | null | undefined => {
  if (v === undefined || v === null || espacos(v) === '') return null;
  let d = String(v).replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return d;
  d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return undefined;
};

/** Erros do PostgREST/Postgres que indicam que a migração das vendas ainda não foi aplicada. */
export const tabelasPendentes = (erro: any) => ['PGRST205', 'PGRST202', 'PGRST200', '42P01', '42883'].includes(String(erro?.code || ''));

export const rotuloUnidade = (u: any): string | null => {
  const partes = [espacos(u?.unidade), espacos(u?.tipologia)].filter(Boolean);
  const r = partes.join(' · ').slice(0, 120);
  return r || null;
};
