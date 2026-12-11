import { origemConfere } from './session.js';

type Opcoes = { metodos: string[]; exigirOrigin?: boolean; limiteBytes?: number };

/**
 * Envolve uma rota do navegador: confere método, Origin exato (quando exigido) e tamanho do corpo
 * antes da lógica. Sempre responde sem cache.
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
  const limite = opcoes.limiteBytes ?? 16 * 1024;
  const tamanho = Number(req?.headers?.['content-length'] || 0);
  if (tamanho > limite) return res.status(413).json({ success: false, error: 'Conteúdo grande demais.' });
  try {
    return await handler(req, res);
  } catch (error: any) {
    console.error('[rota]', error?.message || 'erro');
    return res.status(500).json({ success: false, error: 'Erro interno.' });
  }
};
