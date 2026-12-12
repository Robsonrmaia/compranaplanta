import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const guardado = new Map<string, string>();
(globalThis as any).sessionStorage = {
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => { guardado.set(k, v); },
  removeItem: (k: string) => { guardado.delete(k); },
};
const { envioPendente, respostaDefinitiva } = await import('../src/lib/envioPendente.js');
const { ErroApi } = await import('../src/lib/api.js');

const L = '11111111-1111-1111-1111-111111111111';
const K = '55555555-5555-4555-8555-555555555555';
beforeEach(() => guardado.clear());

test('guarda só a chave do envio e o horário, por empreendimento, na sessão da aba', () => {
  envioPendente.gravar(L, K);
  assert.equal(envioPendente.ler(L), K);
  assert.equal(envioPendente.ler('22222222-2222-2222-2222-222222222222'), null);
  const bruto = [...guardado.values()].join('');
  assert.deepEqual(Object.keys(JSON.parse(bruto)).sort(), ['chave', 'em']);
  envioPendente.limpar(L);
  assert.equal(envioPendente.ler(L), null);
});

test('valor adulterado ou vencido é descartado', () => {
  guardado.set(`cnp:envio-pendente:${L}`, JSON.stringify({ chave: 'Maria 5573998167532', em: Date.now() }));
  assert.equal(envioPendente.ler(L), null);
  assert.equal(guardado.size, 0);
  guardado.set(`cnp:envio-pendente:${L}`, JSON.stringify({ chave: K, em: Date.now() - 25 * 3600 * 1000 }));
  assert.equal(envioPendente.ler(L), null);
  guardado.set(`cnp:envio-pendente:${L}`, '{quebrado');
  assert.equal(envioPendente.ler(L), null);
});

test('resultado incerto mantém a chave; resposta definitiva a libera', () => {
  assert.equal(respostaDefinitiva(new TypeError('Failed to fetch')), false);
  assert.equal(respostaDefinitiva(new ErroApi('x', 502)), false);
  assert.equal(respostaDefinitiva(new ErroApi('x', 503)), false);
  assert.equal(respostaDefinitiva(new ErroApi('x', 429)), false);
  assert.equal(respostaDefinitiva(new ErroApi('x', 400)), true);
  assert.equal(respostaDefinitiva(new ErroApi('x', 409, 'chave_reutilizada')), true);
});
