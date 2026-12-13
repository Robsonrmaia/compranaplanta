import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpfValido, mascararCpf } from '../lib/shared/cpf.js';

test('valida CPF pelos dígitos verificadores', () => {
  assert.equal(cpfValido('529.982.247-25'), true);
  assert.equal(cpfValido('52998224724'), false);
  assert.equal(cpfValido('111.111.111-11'), false);
  assert.equal(cpfValido('123'), false);
});

test('aplica a máscara enquanto digita', () => {
  assert.equal(mascararCpf('529'), '529');
  assert.equal(mascararCpf('5299822'), '529.982.2');
  assert.equal(mascararCpf('52998224725999'), '529.982.247-25');
});
