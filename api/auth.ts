import {
  clearSessionCookie,
  createAdminSession,
  csrfDaSessao,
  csrfDoCookie,
  isSessionConfigured,
  readAdminSession,
  sameText,
  setSessionCookie,
} from '../lib/server/session.js';
import { chaveIp, obterLimiteStore, REGRAS_LOGIN } from '../lib/server/limite.js';
import { rota } from '../lib/server/http.js';

async function handler(req: any, res: any) {
  const action = String(req.body?.action || 'login');

  if (action === 'status') {
    const session = readAdminSession(req);
    return session
      ? res.status(200).json({ success: true, role: 'admin', csrfToken: csrfDaSessao(req) })
      : res.status(401).json({ success: false, error: 'Sessão expirada.' });
  }

  if (action === 'logout') {
    clearSessionCookie(res);
    return res.status(200).json({ success: true });
  }

  if (action !== 'login') return res.status(400).json({ success: false, error: 'Ação inválida.' });

  const password = String(req.body?.password || '').trim();
  if (!password) return res.status(400).json({ success: false, error: 'Senha obrigatória.' });

  // Sem senha configurada ou sem segredo de sessão, ninguém entra (falha fechada).
  const adminPassword = String(process.env.COMPRA_ADMIN_PASSWORD || '').trim();
  if (!adminPassword || !isSessionConfigured()) {
    console.error('[auth] configuração de acesso incompleta');
    return res.status(503).json({ success: false, error: 'Acesso indisponível. Avise o administrador.' });
  }

  // Limite de tentativas ANTES de conferir a senha: primeiro por IP, depois global.
  let store;
  let chaveDoIp = '';
  const recusar = (espera: number) => {
    res.setHeader('Retry-After', String(Math.max(1, espera)));
    return res.status(429).json({ success: false, error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' });
  };
  try {
    store = obterLimiteStore();
    chaveDoIp = chaveIp('login', req);
    const i = REGRAS_LOGIN.porIp;
    const porIp = await store.consumir(chaveDoIp, i.limite, i.janelaSeg, i.bloqueioSeg, i.bloqueioMaxSeg);
    if (!porIp.permitido) return recusar(porIp.retryAfter);
    const g = REGRAS_LOGIN.global;
    const global = await store.consumir('cnp:login:global', g.limite, g.janelaSeg, g.bloqueioSeg, g.bloqueioMaxSeg);
    if (!global.permitido) return recusar(global.retryAfter);
  } catch {
    console.error('[auth] limitador de tentativas indisponível');
    return res.status(503).json({ success: false, error: 'Acesso indisponível. Tente novamente em instantes.' });
  }

  if (!sameText(password, adminPassword)) {
    return res.status(401).json({ success: false, error: 'Senha incorreta.' });
  }

  await store.zerar(chaveDoIp).catch(() => console.warn('[auth] não zerou contador'));
  const token = createAdminSession();
  setSessionCookie(res, token);
  return res.status(200).json({ success: true, role: 'admin', csrfToken: csrfDoCookie(token) });
}

// Login, status e logout exigem Origin exato do app (contra login/logout forçados por outro site).
export default rota(handler, { metodos: ['POST'], exigirOrigin: true, limiteBytes: 2 * 1024, campos: ['action', 'password'] });
