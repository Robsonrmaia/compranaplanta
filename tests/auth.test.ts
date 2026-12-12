import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, cookieDe, fakeReq, fakeRes } from './helpers.js';
import handler from '../api/auth.js';
import { definirLimiteStoreParaTestes, type LimiteStore } from '../lib/server/limite.js';
import { readAdminSession } from '../lib/server/session.js';

const ORIGIN = { origin: 'https://compranaplanta.vercel.app' };
let consumos: string[] = [];
let permitir = true;
const store: LimiteStore = {
  async consumir(chave) { consumos.push(chave); return { permitido: permitir, tentativas: 1, retryAfter: 60 }; },
  async zerar() {},
};

beforeEach(() => {
  process.env.COMPRA_SESSION_SECRET = SEGREDO;
  process.env.COMPRA_ADMIN_PASSWORD = 'senha-certa';
  consumos = []; permitir = true;
  definirLimiteStoreParaTestes(store);
});

test('login certo abre sessão com cookie seguro', async () => {
  const res = fakeRes();
  await handler(fakeReq({ body: { action: 'login', password: 'senha-certa' }, headers: ORIGIN }), res);
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.csrfToken);
  const setCookie = String(res.headers['set-cookie']);
  assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /Secure/); assert.match(setCookie, /SameSite=Strict/);
  assert.ok(readAdminSession(fakeReq({ headers: { cookie: cookieDe(res) } })));
});

test('senha errada não abre sessão', async () => {
  const res = fakeRes();
  await handler(fakeReq({ body: { action: 'login', password: 'errada' }, headers: ORIGIN }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.headers['set-cookie'], undefined);
});

test('limite é consultado antes da senha e bloqueia com 429', async () => {
  permitir = false;
  const res = fakeRes();
  await handler(fakeReq({ body: { action: 'login', password: 'senha-certa' }, headers: ORIGIN }), res);
  assert.equal(res.statusCode, 429);
  assert.ok(consumos[0].startsWith('cnp:login:ip:'));
  assert.equal(res.headers['set-cookie'], undefined);
});

test('sem senha configurada ninguém entra', async () => {
  process.env.COMPRA_ADMIN_PASSWORD = '';
  const res = fakeRes();
  await handler(fakeReq({ body: { action: 'login', password: '' + 'qualquer' }, headers: ORIGIN }), res);
  assert.equal(res.statusCode, 503);
});

test('login vindo de outro site é recusado', async () => {
  const res = fakeRes();
  await handler(fakeReq({ body: { action: 'login', password: 'senha-certa' }, headers: { origin: 'https://evil.example' } }), res);
  assert.equal(res.statusCode, 403);
});

test('GET não é aceito', async () => {
  const res = fakeRes();
  await handler(fakeReq({ method: 'GET', headers: ORIGIN }), res);
  assert.equal(res.statusCode, 405);
});
