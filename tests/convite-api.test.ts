import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';
import { gerarToken, hashToken } from '../lib/server/convites.js';

const TOKEN = gerarToken();
let permitir = true;
let consultasLimite = 0;
let rpcErro: any = null;
const fake = criarFake(
  () => ({ data: null, error: { message: 'a rota pública não lê tabelas' } }),
  (_n, args) => (rpcErro ? { data: null, error: rpcErro } : {
    data: args.p_token_hash === hashToken(TOKEN)
      ? [{ cliente_nome: 'Mariana Souza', empreendimento: 'Areias do Sul', unidade: '302', expira_em: '2026-12-19T12:00:00Z', ja_enviado: false }]
      : [],
    error: null,
  }),
);
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/convite.js');

beforeEach(() => {
  process.env.COMPRA_SESSION_SECRET = SEGREDO; permitir = true; consultasLimite = 0; rpcErro = null; fake.chamadas.length = 0;
  definirLimiteStoreParaTestes({ async consumir() { consultasLimite++; return { permitido: permitir, tentativas: 1, retryAfter: 60 }; }, async zerar() {} });
});
const ORIGEM = 'https://compranaplanta.vercel.app';
const req = (token: unknown, origin = ORIGEM, headers: Record<string, string> = {}) => fakeReq({ body: { token }, headers: { origin, ...headers } });

test('token certo abre o convite e devolve só o resumo autorizado', async () => {
  const res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body.convite).sort(), ['clienteNome', 'empreendimento', 'expiraEm', 'jaEnviado', 'unidade']);
  assert.equal(res.body.convite.empreendimento, 'Areias do Sul');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(fake.chamadas.filter((c) => c.tabela).length, 0);
});

test('token inexistente, expirado, revogado ou de venda encerrada: mesmo 404', async () => {
  const res = fakeRes();
  await handler(req(gerarToken()), res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.code, 'convite_indisponivel');
});

test('token mal formado: 404 igual, sem consultar o limitador nem o banco', async () => {
  for (const t of ['x', 42, null, 'a'.repeat(43) + '!', TOKEN + 'A']) {
    const res = fakeRes();
    await handler(req(t), res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.code, 'convite_indisponivel');
  }
  assert.equal(consultasLimite, 0);
  assert.equal(fake.chamadas.length, 0);
});

test('método, origem, tipo e tamanho são barrados antes do banco', async () => {
  const casos: [any, number][] = [
    [{ ...req(TOKEN), method: 'GET' }, 405],
    [req(TOKEN, 'https://outro.site'), 403],
    [req(TOKEN, ORIGEM, { 'content-type': 'text/plain' }), 415],
    [req(TOKEN, ORIGEM, { 'content-length': '5000' }), 413],
    [fakeReq({ body: { token: TOKEN, extra: 1 }, headers: { origin: ORIGEM } }), 400],
    [fakeReq({ body: { token: 'a'.repeat(300) }, headers: { origin: ORIGEM } }), 413],
  ];
  for (const [r, status] of casos) {
    const res = fakeRes();
    await handler(r, res);
    assert.equal(res.statusCode, status);
  }
  assert.equal(consultasLimite, 0);
  assert.equal(fake.chamadas.length, 0);
});

test('limite estourado: 429; limitador fora do ar: 503', async () => {
  permitir = false;
  let res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 429);
  definirLimiteStoreParaTestes({ async consumir() { throw new Error('fora'); }, async zerar() {} });
  res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 503);
  assert.equal(fake.chamadas.length, 0);
});
