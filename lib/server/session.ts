/**
 * Sessão do painel administrativo (mesmo padrão do CRM-Facil, segunda fase de segurança).
 * Cookie HttpOnly assinado com HMAC, CSRF vinculado à sessão e Origin exato nas gravações.
 * Só existe o perfil admin: o cliente nunca tem sessão, ele usa o link com token da própria ficha.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export type AdminSession = { v: number; role: 'admin'; iat: number; exp: number };

export const COOKIE = 'cnp_admin_session';
export const MAX_AGE_SECONDS = 12 * 60 * 60;
export const SESSION_VERSION = 1;
export const SESSION_SECRET_MIN_LENGTH = 32;

const secret = () => {
  const value = String(process.env.COMPRA_SESSION_SECRET || '').trim();
  if (value.length < SESSION_SECRET_MIN_LENGTH) throw new Error('COMPRA_SESSION_SECRET ausente ou curto.');
  return value;
};

export const isSessionConfigured = () => {
  try { secret(); return true; } catch { return false; }
};

const b64 = (value: string) => Buffer.from(value, 'utf8').toString('base64url');
const unb64 = (value: string) => Buffer.from(value, 'base64url').toString('utf8');
const sign = (payload: string) => createHmac('sha256', secret()).update(`sessao|${payload}`).digest('base64url');

export const sameText = (a: string, b: string) => {
  const aa = Buffer.from(String(a ?? ''), 'utf8');
  const bb = Buffer.from(String(b ?? ''), 'utf8');
  return aa.length === bb.length && timingSafeEqual(aa, bb);
};

export const parseCookies = (header: unknown): Record<string, string> => Object.fromEntries(
  String(header || '').split(';').map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    let value = part.slice(index + 1).trim();
    try { value = decodeURIComponent(value); } catch { value = ''; }
    return [part.slice(0, index).trim(), value];
  }).filter(([key]) => key)
);

export const createAdminSession = (agora = Math.floor(Date.now() / 1000)) => {
  const value: AdminSession = { v: SESSION_VERSION, role: 'admin', iat: agora, exp: agora + MAX_AGE_SECONDS };
  const payload = b64(JSON.stringify(value));
  return `${payload}.${sign(payload)}`;
};

export const readAdminSession = (req: any): AdminSession | null => {
  try {
    const token = parseCookies(req?.headers?.cookie)[COOKIE];
    if (!token) return null;
    const parts = String(token).split('.');
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    if (!payload || !signature || !sameText(signature, sign(payload))) return null;
    const parsed = JSON.parse(unb64(payload)) as AdminSession;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.v !== SESSION_VERSION || parsed.role !== 'admin') return null;
    if (!Number.isInteger(parsed.iat) || !Number.isInteger(parsed.exp)) return null;
    if (parsed.exp <= parsed.iat || parsed.exp <= now || parsed.iat > now + 60 || parsed.exp - parsed.iat > MAX_AGE_SECONDS) return null;
    return parsed;
  } catch {
    return null;
  }
};

export const setSessionCookie = (res: any, token: string) => {
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE_SECONDS}`);
};

export const clearSessionCookie = (res: any) => {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
};

// ---------------- Origem e CSRF ----------------
const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const metodoSeguro = (req: any) => METODOS_SEGUROS.has(String(req?.method || 'GET').toUpperCase());

/** Origem do próprio app, montada só com cabeçalhos definidos pela Vercel (host e x-forwarded-proto). */
export const origemEsperada = (req: any): string | null => {
  const host = String(req?.headers?.host || '').trim().toLowerCase();
  if (!host || /[\s/@]/.test(host)) return null;
  const protoCabecalho = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const proto = protoCabecalho === 'http' || protoCabecalho === 'https' ? protoCabecalho : (local ? 'http' : 'https');
  try { return new URL(`${proto}://${host}`).origin; } catch { return null; }
};

/** true quando o cabeçalho Origin existe e é exatamente a origem do app. */
export const origemConfere = (req: any): boolean => {
  const origem = req?.headers?.origin;
  if (origem === undefined || origem === null || origem === '' || origem === 'null') return false;
  const esperada = origemEsperada(req);
  if (!esperada) return false;
  try { return new URL(String(origem)).origin === esperada; } catch { return false; }
};

export const csrfDoCookie = (cookieToken: string) => createHmac('sha256', secret()).update(`csrf|${cookieToken}`).digest('base64url');

export const csrfDaSessao = (req: any): string | null => {
  try {
    const token = parseCookies(req?.headers?.cookie)[COOKIE];
    if (!token || !readAdminSession(req)) return null;
    return csrfDoCookie(token);
  } catch {
    return null;
  }
};

/** Gravação autenticada por cookie: Origin exato E token CSRF da sessão no cabeçalho X-CSRF-Token. */
export const csrfValido = (req: any): boolean => {
  if (metodoSeguro(req)) return true;
  if (!origemConfere(req)) return false;
  const esperado = csrfDaSessao(req);
  const recebido = String(req?.headers?.['x-csrf-token'] || '');
  return Boolean(esperado && recebido && sameText(recebido, esperado));
};

/** Exige sessão admin válida (e CSRF nas gravações). Responde 401/403 e devolve null quando falha. */
export const requireAdmin = (req: any, res: any): AdminSession | null => {
  const session = readAdminSession(req);
  if (!session) {
    res.status(401).json({ success: false, error: 'Sessão ausente ou expirada.' });
    return null;
  }
  if (!csrfValido(req)) {
    res.status(403).json({ success: false, code: 'csrf', error: 'Sessão precisa ser confirmada. Atualize a página.' });
    return null;
  }
  return session;
};
