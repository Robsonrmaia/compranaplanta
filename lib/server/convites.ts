/**
 * Convite do cliente: link com o código embutido, com validade e cancelável.
 * O token (32 bytes aleatórios) aparece uma única vez, no link. O banco guarda só o HMAC do par.
 * O token vai depois do "#" no link, então não chega ao servidor nos logs de acesso nem no Referer.
 */
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';

export const VALIDADE_PADRAO_DIAS = 7;
export const VALIDADES_DIAS = [3, 7, 15, 30] as const;

export const gerarToken = () => randomBytes(32).toString('base64url');
export const tokenComFormatoValido = (token: unknown): token is string =>
  typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
export const hashToken = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');

export const gerarCodigo = () => randomInt(100_000_000).toString().padStart(8, '0');
export const codigoValido = (codigo: unknown): codigo is string =>
  typeof codigo === 'string' && /^[0-9]{8}$/.test(codigo);

export function hashConvite(token: string, codigo: string) {
  const segredo = process.env.COMPRA_CONVITE_SECRET?.trim();
  if (!segredo || segredo.length < 32) throw new Error('Verificação de convite indisponível.');
  return createHmac('sha256', segredo).update('convite:v2|' + token + '|' + codigo).digest('hex');
}

export const validadeDias = (valor: unknown) => {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : VALIDADE_PADRAO_DIAS;
};

/** O código vai junto, depois do token, para o cliente só abrir o link (pedido do Robson em 21/12). */
export const linkConvite = (origem: string, token: string, codigo?: string) =>
  `${origem.replace(/\/+$/, '')}/convite#${token}${codigo ? '.' + codigo : ''}`;

export type SituacaoConvite = 'aberto' | 'expirado' | 'cancelado' | 'sem_link';
type LinhaConvite = { expira_em: string; revogado_em: string | null; criado_em: string; ultimo_acesso_em?: string | null; acessos?: number };

/** Situação do convite mais recente de uma venda. */
export const situacaoConvite = (convites: LinhaConvite[] | null | undefined, agora = Date.now()) => {
  const lista = [...(convites || [])].sort((a, b) => Date.parse(b.criado_em) - Date.parse(a.criado_em));
  const atual = lista[0];
  if (!atual) return { situacao: 'sem_link' as SituacaoConvite, expiraEm: null, ultimoAcesso: null, acessos: 0 };
  const situacao: SituacaoConvite = atual.revogado_em ? 'cancelado' : Date.parse(atual.expira_em) <= agora ? 'expirado' : 'aberto';
  return { situacao, expiraEm: atual.expira_em, ultimoAcesso: atual.ultimo_acesso_em || null, acessos: Number(atual.acessos) || 0 };
};
