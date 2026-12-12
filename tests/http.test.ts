import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { lerCorpoJson, rota } from '../lib/server/http.js';
import { fakeRes } from './helpers.js';
import { mensagemSegura } from '../lib/server/log.js';

const JSON_CT = { 'content-type': 'application/json' };
/** Requisição como fluxo, sem Content-Length (transferência em partes). */
const fluxo = (partes: string[], headers: Record<string, string> = JSON_CT) =>
  Object.assign(Readable.from(partes.map((p) => Buffer.from(p))), { method: 'POST', headers });

const falha = async (p: Promise<unknown>, status: number) => {
  await assert.rejects(p, (e: any) => e.status === status);
};

test('corpo lido do fluxo sem Content-Length respeita o limite efetivo', async () => {
  assert.deepEqual(await lerCorpoJson(fluxo(['{"a":', '"b"}']), 100, ['a']), { a: 'b' });
  await falha(lerCorpoJson(fluxo(['{"a":"', 'x'.repeat(200), '"}']), 100, ['a']), 413);
});

test('Content-Type diferente de JSON: 415; Content-Length inválido ou grande: 400/413', async () => {
  await falha(lerCorpoJson({ headers: { 'content-type': 'text/plain' }, body: '{}' }, 100), 415);
  await falha(lerCorpoJson({ headers: {}, body: {} }, 100), 415);
  await falha(lerCorpoJson({ headers: { ...JSON_CT, 'content-length': '-1' }, body: {} }, 100), 400);
  await falha(lerCorpoJson({ headers: { ...JSON_CT, 'content-length': '101' }, body: {} }, 100), 413);
  assert.deepEqual(await lerCorpoJson({ headers: { 'content-type': 'application/json; charset=utf-8' }, body: '{}' }, 100), {});
});

test('JSON estrito: inválido, vazio, lista, aninhado, campo extra e __proto__ são recusados', async () => {
  const r = (body: any) => lerCorpoJson({ headers: JSON_CT, body }, 1000, ['a']);
  await falha(r('{"a":'), 400);
  await falha(r(''), 400);
  await falha(r('[1]'), 400);
  await falha(r('{"a":{"b":1}}'), 400);
  await falha(r('{"a":[1]}'), 400);
  await falha(r('{"b":1}'), 400);
  await falha(r('{"__proto__":{"x":1}}'), 400);
  await falha(r(Buffer.from('{"a":"' + 'x'.repeat(1001) + '"}')), 413);
  assert.deepEqual(await r(Buffer.from('{"a":null}')), { a: null });
});

test('corpo que a plataforma já interpretou é medido e conferido do mesmo jeito', async () => {
  await falha(lerCorpoJson({ headers: JSON_CT, body: { a: 'x'.repeat(200) } }, 100, ['a']), 413);
  await falha(lerCorpoJson({ headers: JSON_CT, get body() { throw new Error('Invalid JSON'); } }, 100, ['a']), 400);
});

test('rota: erro interno não vaza detalhes e o log sai sem dados pessoais', async () => {
  const registros: string[] = [];
  const original = console.error;
  console.error = (...a: any[]) => { registros.push(a.join(' ')); };
  try {
    const h = rota(() => { throw Object.assign(new Error('invalid input syntax for type uuid: "Maria Souza" tel 5573998167532 token AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abc'), { code: '22P02' }); }, { metodos: ['POST'] });
    const res = fakeRes();
    await h({ method: 'POST', headers: JSON_CT, body: {} }, res);
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, 'Erro interno.');
  } finally { console.error = original; }
  const log = registros.join('\n');
  assert.ok(!log.includes('Maria') && !log.includes('5573998167532') && !log.includes('AbCdEfGh'), log);
  assert.ok(log.includes('22P02'));
});

test('mensagemSegura tira valores entre aspas, detalhes de chave e números longos', () => {
  const m = mensagemSegura({ code: '23505', message: 'duplicate key (cliente_whatsapp)=(5573998167532) "Ana"' });
  assert.equal(m.includes('5573998167532') || m.includes('Ana'), false);
});
