import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';

const V1 = '44444444-4444-4444-4444-444444444444';
const CHAVE = 'iris-' + 'x'.repeat(40);
let venda: any, filtros: any[];
const fake = criarFake(({ ops }) => { filtros = ops.map(o => [o.op, ...o.args]); return { data: venda, error: null }; }, () => ({ data: null, error: { message: 'inesperado' } }));
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/iris.js');

beforeEach(() => {
  process.env.COMPRA_IRIS_TOKEN = CHAVE; process.env.COMPRA_CONVITE_SECRET = SEGREDO; process.env.COMPRA_SESSION_SECRET = SEGREDO;
  filtros = [];
  venda = { id: V1, status: 'enviada', enviada_em: '2026-12-22T12:00:00Z', unidade_rotulo: '304', dados: { areias: { 'titular.nome': 'Paula Teste', unidade: '304', corretor: 'Corretora Teste' } } };
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
});
const pedir = async (body: any = {}, chave = CHAVE) => {
  const res = fakeRes();
  await handler(fakeReq({ body: { action: 'pdf_ficha', vendaId: V1, pedidoPor: 'robson', ...body }, headers: { authorization: 'Bearer ' + chave } }), res);
  return res;
};

test('devolve o PDF da ficha a pedido da equipe', async () => {
  const r = await pedir();
  assert.equal(r.statusCode, 200);
  assert.equal(Buffer.from(r.body.pdf, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert.deepEqual([r.body.unidade, r.body.valoresDefinidos], ['304', false]);
  assert.deepEqual(Object.keys(r.body).sort(), ['pdf', 'success', 'unidade', 'valoresDefinidos']);
  assert.ok(filtros.some(f => f[0] === 'is' && f[1] === 'dados_removidos_em'));
});

test('recusa sem chave, sem quem pediu, sem ficha ou venda inexistente', async () => {
  assert.equal((await pedir({}, 'y'.repeat(45))).statusCode, 401);
  for (const p of ['cliente', undefined, ['robson']]) assert.equal((await pedir({ pedidoPor: p })).statusCode, 400);
  assert.equal((await pedir({ vendaId: 'x' })).statusCode, 400);
  venda.enviada_em = null;
  assert.equal((await pedir()).body.code, 'sem_ficha');
  venda = null;
  assert.equal((await pedir()).statusCode, 404);
});

test('texto que não cabe no formulário não vaza na resposta', async () => {
  venda.dados.areias['titular.nome'] = 'Nome Secreto 漢字';
  const r = await pedir();
  assert.equal(r.body.code, 'pdf_nao_montado');
  assert.ok(!JSON.stringify(r.body).includes('Secreto'));
});
