import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import {
  COOKIE, createAdminSession, csrfDoCookie, csrfValido, origemConfere, readAdminSession, requireAdmin,
} from '../lib/server/session.js';

beforeEach(() => { process.env.COMPRA_SESSION_SECRET = SEGREDO; });

const comCookie = (token: string, extra: Record<string, string> = {}, method = 'GET') =>
  fakeReq({ method, headers: { cookie: `${COOKIE}=${encodeURIComponent(token)}`, ...extra } });

test('sessão válida é lida', () => {
  const token = createAdminSession();
  assert.equal(readAdminSession(comCookie(token))?.role, 'admin');
});

test('assinatura adulterada é recusada', () => {
  const token = createAdminSession();
  const [payload] = token.split('.');
  assert.equal(readAdminSession(comCookie(`${payload}.xxxx`)), null);
});

test('sessão expirada é recusada', () => {
  const antigo = Math.floor(Date.now() / 1000) - 13 * 60 * 60;
  assert.equal(readAdminSession(comCookie(createAdminSession(antigo))), null);
});

test('sessão assinada com outro segredo é recusada', () => {
  const token = createAdminSession();
  process.env.COMPRA_SESSION_SECRET = 'outro-segredo-diferente-com-mais-de-32-caracteres';
  assert.equal(readAdminSession(comCookie(token)), null);
});

test('sem segredo configurado nenhuma sessão vale', () => {
  const token = createAdminSession();
  process.env.COMPRA_SESSION_SECRET = 'curto';
  assert.equal(readAdminSession(comCookie(token)), null);
});

test('Origin precisa ser exatamente a do app', () => {
  assert.equal(origemConfere(fakeReq({ headers: { origin: 'https://compranaplanta.vercel.app' } })), true);
  assert.equal(origemConfere(fakeReq({ headers: { origin: 'https://compranaplanta.vercel.app.evil.com' } })), false);
  assert.equal(origemConfere(fakeReq({ headers: { origin: 'http://compranaplanta.vercel.app' } })), false);
  assert.equal(origemConfere(fakeReq({ headers: { origin: 'null' } })), false);
  assert.equal(origemConfere(fakeReq()), false);
});

test('gravação exige Origin e CSRF da própria sessão', () => {
  const token = createAdminSession();
  const origin = 'https://compranaplanta.vercel.app';
  assert.equal(csrfValido(comCookie(token, { origin }, 'POST')), false);
  assert.equal(csrfValido(comCookie(token, { origin, 'x-csrf-token': 'errado' }, 'POST')), false);
  assert.equal(csrfValido(comCookie(token, { 'x-csrf-token': csrfDoCookie(token) }, 'POST')), false);
  assert.equal(csrfValido(comCookie(token, { origin, 'x-csrf-token': csrfDoCookie(token) }, 'POST')), true);
  const outro = createAdminSession(Math.floor(Date.now() / 1000) - 5);
  assert.equal(csrfValido(comCookie(token, { origin, 'x-csrf-token': csrfDoCookie(outro) }, 'POST')), false);
});

test('requireAdmin responde 401 sem sessão e 403 sem CSRF', () => {
  const r1 = fakeRes();
  assert.equal(requireAdmin(fakeReq({ method: 'GET' }), r1), null);
  assert.equal(r1.statusCode, 401);
  const token = createAdminSession();
  const r2 = fakeRes();
  assert.equal(requireAdmin(comCookie(token, { origin: 'https://compranaplanta.vercel.app' }, 'POST'), r2), null);
  assert.equal(r2.statusCode, 403);
  const r3 = fakeRes();
  assert.ok(requireAdmin(comCookie(token), r3));
});
