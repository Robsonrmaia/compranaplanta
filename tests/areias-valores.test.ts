import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fichaCompleta, lerPlano, semValores } from '../lib/server/areias-valores.js';

test('semValores tira só a parte 04 (parcelas, dia, observações)', () => {
  const f = { 'titular.nome': 'Ana', unidade: '12', r0c1: '1', r0c2: '10,00', r0c4: '2027-01-10', r11c2: '5,00', dia: 'Dia 10', obs: 'x', meio: 'Celular' };
  assert.deepEqual(semValores(f), { 'titular.nome': 'Ana', unidade: '12', meio: 'Celular' });
});

test('fichaCompleta: valores da equipe por cima da ficha do cliente; sem ficha, null', () => {
  assert.equal(fichaCompleta({}), null);
  assert.deepEqual(fichaCompleta({ areias: { 'titular.nome': 'Ana', r0c2: '9,00' } }), { 'titular.nome': 'Ana', r0c2: '9,00' });
  assert.deepEqual(fichaCompleta({ areias: { 'titular.nome': 'Ana', r0c2: '9,00', r1c2: '1,00' }, valores: { campos: { r5c1: '2', r5c2: '3,00', r5c4: '2027-02-10' } } }),
    { 'titular.nome': 'Ana', r5c1: '2', r5c2: '3,00', r5c4: '2027-02-10' });
});

test('lerPlano: monta os campos da página, com linhas fixas valendo 1', () => {
  const r = lerPlano({ plano: '[[0,1,"20.000,00","2027-01-10"],[7,2,"10.000,00","2027-06-10"]]', dia: 'Dia 15', obs: '  ok  ' });
  assert.ok('campos' in r);
  assert.deepEqual((r as any).campos, { r0c1: '1', r0c2: '20.000,00', r0c4: '2027-01-10', r7c1: '2', r7c2: '10.000,00', r7c4: '2027-06-10', dia: 'Dia 15', obs: 'ok' });
  assert.ok('erro' in lerPlano({ plano: 'x' }));
  assert.ok('erro' in lerPlano({ plano: '[[12,1,"1,00","2027-01-10"]]' }));
  assert.ok('erro' in lerPlano({ plano: '[[0,1,"0,00","2027-01-10"]]' }));
  assert.ok('erro' in lerPlano({ plano: '[[0,1,"1,00","2027-02-30"]]' }));
});
