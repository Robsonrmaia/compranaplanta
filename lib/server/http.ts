import { origemConfere } from './session.js';
import { logErro } from './log.js';

type Opcoes = {
  metodos: string[];
  exigirOrigin?: boolean;
  /** Tamanho máximo do corpo, contado no corpo efetivo (não só no Content-Length). */
  limiteBytes?: number;
  /** Campos aceitos no corpo JSON. Qualquer outro campo é recusado. */
  campos?: readonly string[];
  /** Tamanho máximo de cada texto do corpo (padrão 1000). */
  textoMax?: number;
};

const TIPO_JSON = /^application\/json\s*(;\s*charset\s*=\s*"?utf-8"?\s*)?$/i;
const TEXTO_MAX = 1000;

class ErroCorpo extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Lê o fluxo da requisição contando bytes; para assim que passa do limite. */
const lerFluxo = (req: any, limite: number) => new Promise<Buffer>((resolve, reject) => {
  const partes: Buffer[] = [];
  let total = 0;
  req.on('data', (parte: Buffer) => {
    total += parte.length;
    if (total > limite) { req.removeAllListeners('data'); req.resume?.(); reject(new ErroCorpo(413, 'Conteúdo grande demais.')); return; }
    partes.push(Buffer.from(parte));
  });
  req.on('end', () => resolve(Buffer.concat(partes)));
  req.on('error', () => reject(new ErroCorpo(400, 'Corpo inválido.')));
});

/**
 * Obtém o texto do corpo. Na Vercel o corpo já chega lido pela plataforma (até 4,5 MB) e pode vir
 * como objeto, texto ou Buffer; fora dela, é lido do fluxo com limite. Objeto já interpretado é
 * medido pela forma serializada.
 */
async function textoDoCorpo(req: any, limite: number): Promise<string> {
  let corpo: unknown;
  try { corpo = req.body; } catch { throw new ErroCorpo(400, 'JSON inválido.'); }
  if (Buffer.isBuffer(corpo)) return corpo.toString('utf8');
  if (typeof corpo === 'string') return corpo;
  if (corpo !== undefined && corpo !== null) return JSON.stringify(corpo) ?? '';
  if (typeof req?.on === 'function' && !req.readableEnded) return (await lerFluxo(req, limite)).toString('utf8');
  return '';
}

const objetoSimples = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));

/** Corpo JSON estrito: objeto simples, só campos permitidos, só valores primitivos e textos curtos. */
export async function lerCorpoJson(req: any, limite: number, campos: readonly string[] = [], textoMax = TEXTO_MAX): Promise<Record<string, unknown>> {
  const tipo = String(req?.headers?.['content-type'] || '').trim();
  if (!TIPO_JSON.test(tipo)) throw new ErroCorpo(415, 'Envie os dados em JSON.');
  const declarado = req?.headers?.['content-length'];
  if (declarado !== undefined && declarado !== '') {
    if (!/^\d{1,9}$/.test(String(declarado))) throw new ErroCorpo(400, 'Tamanho inválido.');
    if (Number(declarado) > limite) throw new ErroCorpo(413, 'Conteúdo grande demais.');
  }
  const texto = await textoDoCorpo(req, limite);
  if (Buffer.byteLength(texto, 'utf8') > limite) throw new ErroCorpo(413, 'Conteúdo grande demais.');
  let valor: unknown;
  try { valor = JSON.parse(texto); } catch { throw new ErroCorpo(400, 'JSON inválido.'); }
  if (!objetoSimples(valor)) throw new ErroCorpo(400, 'Formato inválido.');
  for (const [chave, v] of Object.entries(valor)) {
    if (!campos.includes(chave)) throw new ErroCorpo(400, 'Campo não permitido.');
    const tipoV = typeof v;
    if (!(v === null || tipoV === 'string' || tipoV === 'boolean' || (tipoV === 'number' && Number.isFinite(v)))) {
      throw new ErroCorpo(400, 'Formato inválido.');
    }
    if (tipoV === 'string' && (v as string).length > textoMax) throw new ErroCorpo(400, 'Texto grande demais.');
  }
  return valor;
}

/** Só os campos listados podem aparecer neste corpo (validação por ação). */
export const somenteCampos = (corpo: Record<string, unknown>, campos: readonly string[]) =>
  Object.keys(corpo).every((c) => campos.includes(c));

/**
 * Envolve uma rota do navegador: confere método, Origin exato (quando exigido), Content-Type,
 * tamanho efetivo e formato do corpo antes da lógica. Sempre responde sem cache.
 */
export const rota = (handler: (req: any, res: any) => Promise<any> | any, opcoes: Opcoes) => async (req: any, res: any) => {
  res.setHeader('Cache-Control', 'no-store');
  const metodo = String(req?.method || 'GET').toUpperCase();
  if (!opcoes.metodos.includes(metodo)) {
    res.setHeader('Allow', opcoes.metodos.join(', '));
    return res.status(405).json({ success: false, error: 'Método não permitido.' });
  }
  if (opcoes.exigirOrigin && !origemConfere(req)) {
    return res.status(403).json({ success: false, error: 'Origem não autorizada.' });
  }
  if (metodo !== 'GET' && metodo !== 'HEAD') {
    try {
      const corpo = await lerCorpoJson(req, opcoes.limiteBytes ?? 4 * 1024, opcoes.campos ?? [], opcoes.textoMax);
      Object.defineProperty(req, 'body', { value: corpo, writable: true, configurable: true, enumerable: true });
    } catch (erro: any) {
      if (erro instanceof ErroCorpo) return res.status(erro.status).json({ success: false, error: erro.message });
      throw erro;
    }
  }
  try {
    return await handler(req, res);
  } catch (error: any) {
    const diagnostico = logErro('rota', error);
    return res.status(500).json({ success: false, error: 'Erro interno.', diagnostico });
  }
};
