import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ehUuid, nomeCliente, rotuloUnidade, tabelasPendentes, whatsappBr } from '../lib/server/vendas.js';

test('WhatsApp brasileiro vira dígitos com 55', () => {
  assert.equal(whatsappBr('(73) 99816-7532'), '5573998167532');
  assert.equal(whatsappBr('073 99816-7532'), '5573998167532');
  assert.equal(whatsappBr('+55 73 99816-7532'), '5573998167532');
  assert.equal(whatsappBr('(73) 3231-0000'), '557332310000');
  assert.equal(whatsappBr(''), null);
  assert.equal(whatsappBr(undefined), null);
  assert.equal(whatsappBr('12345'), undefined);
  assert.equal(whatsappBr('+1 415 555 0100 99'), undefined);
});

test('nome do cliente: tamanho e caracteres', () => {
  assert.equal(nomeCliente('  Mariana   Souza '), 'Mariana Souza');
  assert.equal(nomeCliente('A'), null);
  assert.equal(nomeCliente('x'.repeat(161)), null);
  assert.equal(nomeCliente('<script>'), null);
  assert.equal(nomeCliente(42), null);
});

test('uuid, rótulo e erros de tabela ausente', () => {
  assert.ok(ehUuid('00000000-0000-0000-0000-000000000001'));
  assert.equal(ehUuid('1; drop table'), false);
  assert.equal(rotuloUnidade({ unidade: '302', tipologia: '2 quartos' }), '302 · 2 quartos');
  assert.equal(rotuloUnidade({}), null);
  assert.ok(tabelasPendentes({ code: 'PGRST205' }));
  assert.ok(tabelasPendentes({ code: '42P01' }));
  assert.equal(tabelasPendentes({ code: '23505' }), false);
});
