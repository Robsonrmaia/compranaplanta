import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';
import { gerarToken, hashToken } from '../lib/server/convites.js';

const TOKEN = gerarToken();
let permitir = true;
let status = 'aguardando_cliente';
const fake = criarFake(
  () => ({ data: { cliente_nome: 'Mariana Souza', empreendimento_nome: 'Areias do Sul', unidade_rotulo: '302', status }, error: null }),
  (_n, args) => ({ data: args.p_token_hash === hashToken(TOKEN) ? [{ convite_id: 'c', venda_id: 'v', expira_em: '2026-12-19T12:00:00Z' }] : [], error: null }),
);
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/convite.js');

beforeEach(() => {
  process.env.COMPRA_SESSION_SECRET = SEGREDO; permitir = true; status = 'aguardando_cliente';
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: permitir, tentativas: 1, retryAfter: 60 }; }, async zerar() {} });
});
const req = (token: unknown, origin = 'https://compranaplanta.vercel.app') => fakeReq({ body: { token }, headers: { origin } });

test('token certo abre o convite', async () => {
  const res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.convite.empreendimento, 'Areias do Sul');
  assert.equal(res.body.convite.jaEnviado, false);
});

test('token errado, mal formado ou venda cancelada: mesma resposta 404', async () => {
  for (const t of [gerarToken(), 'x', 42]) {
    const res = fakeRes();
    await handler(req(t), res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.code, 'convite_indisponivel');
  }
  status = 'cancelada';
  const res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 404);
});

test('outra origem: 403; limite estourado: 429', async () => {
  let res = fakeRes();
  await handler(req(TOKEN, 'https://outro.site'), res);
  assert.equal(res.statusCode, 403);
  permitir = false;
  res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 429);
});
