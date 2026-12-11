import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarEmpreendimento, ordenarEmpreendimentos } from '../lib/server/empreendimentos.js';

test('normaliza a ficha da Central de Lançamentos', () => {
  const e = normalizarEmpreendimento(
    { id: 'a', slug: 'areiasdosul', status: 'publicado', ficha: { nome: '  Residencial  Areias ', construtora: 'Hughes', cidade: 'Ilhéus', previsaoEntrega: 'Dez/2028' } },
    [{ disponivel: true }, { disponivel: false }, { disponivel: null }],
  );
  assert.equal(e.nome, 'Residencial Areias');
  assert.equal(e.unidades, 3);
  assert.equal(e.unidadesDisponiveis, 2);
  assert.equal(e.previsaoEntrega, 'Dez/2028');
});

test('ficha vazia usa o slug como nome e ignora tipos estranhos', () => {
  const e = normalizarEmpreendimento({ id: 'b', slug: 'vog-amado', status: 'rascunho', ficha: { nome: 123 } });
  assert.equal(e.nome, 'vog-amado');
  assert.equal(e.construtora, '');
});

test('publicados primeiro, depois por nome', () => {
  const base = { id: '', slug: '', construtora: '', cidade: '', bairro: '', fase: '', previsaoEntrega: '', unidades: 0, unidadesDisponiveis: 0 };
  const lista = ordenarEmpreendimentos([
    { ...base, nome: 'Zeta', status: 'publicado' },
    { ...base, nome: 'Alfa', status: 'rascunho' },
    { ...base, nome: 'Beta', status: 'publicado' },
  ]);
  assert.deepEqual(lista.map((e) => e.nome), ['Beta', 'Zeta', 'Alfa']);
});

test('falha ao ler unidades vira null, não zero', () => {
  const e = normalizarEmpreendimento({ id: 'c', slug: 'x', status: 'publicado', ficha: {} }, null);
  assert.equal(e.unidades, null);
  assert.equal(e.unidadesDisponiveis, null);
});
