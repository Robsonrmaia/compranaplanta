import assert from 'node:assert/strict';
import test from 'node:test';
import { extrair } from '../lib/documentos/extrair.js';

test('identificação com rótulos na mesma linha ou na anterior', () => {
  assert.deepEqual(extrair('foto_titular', 'Nome completo\nAna Teste\nCPF 52998224725\nNascimento: 29/02/2000\nÓrgão emissor: SSP/BA\nRG 1234567'), {
    'titular.nome': 'Ana Teste', 'titular.cpf': '529.982.247-25', 'titular.nascimento': '2000-02-29',
    'titular.orgaoEmissor': 'SSP/BA', 'titular.rg': '1234567',
  });
});

test('descarta datas impossíveis, CPF inválido e valores conflitantes', () => {
  assert.deepEqual(extrair('foto_titular', 'Nome: Maria Teste\nNome: Outra Pessoa\nNome: Maria Teste\nCPF: 11111111111\nNascimento: 31/02/1990'), {});
});

test('recusa CPFs válidos divergentes entre páginas ou na ficha', () => {
  assert.throws(() => extrair('foto_conjuge', 'CPF: 52998224725\nCPF: 11144477735'));
  for (const tipo of ['foto_titular', 'renda_conjuge', 'residencia'] as const)
    assert.throws(() => extrair(tipo, 'CPF: 52998224725', '111.444.777-35'));
});

test('mantém cônjuge, renda e regime nos campos correspondentes', () => {
  const texto = 'Nome: Ana Teste\nSalário base: R$ 4.500,00\nRegime de bens: Comunhão parcial';
  assert.deepEqual(extrair('renda_conjuge', texto), { 'conjuge.renda': '4.500,00' });
  assert.deepEqual(extrair('foto_conjuge', texto), { 'conjuge.nome': 'Ana Teste' });
  assert.deepEqual(extrair('casamento', texto), { regimeBens: 'Comunhão parcial' });
});

test('comprovante sugere apenas endereço e rejeita UF desconhecida', () => {
  assert.deepEqual(extrair('residencia', 'Nome: Ana Teste\nEndereço: Rua Teste, 32\nCEP 45650000\nMunicípio: Ilhéus\nUF: XX'), {
    'endereco.logradouro': 'Rua Teste', 'endereco.numero': '32', 'endereco.cep': '45650-000', 'endereco.cidade': 'Ilhéus',
  });
});
