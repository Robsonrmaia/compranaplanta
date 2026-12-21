import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensagemConvite, dataCurta } from '../src/convite/mensagem.js';

const base = { clienteNome: 'Maria da Silva', link: 'https://compranaplanta.vercel.app/convite#' + 'a'.repeat(43) + '.01234567', codigo: '01234567' };

test('mensagem do Areias: nome, empreendimento, unidade, validade, assistente, link e código, assinada pela Gisele', () => {
  const m = mensagemConvite({ ...base, empreendimento: 'Residencial Areias do Sul', unidade: '004', expiraEm: '2026-12-28T02:00:00Z' });
  assert.match(m, /^Olá, Maria! Aqui é a Gisele, da Sonho & Mar Imóveis\./);
  assert.match(m, /ficha de proposta de compra do Residencial Areias do Sul, unidade 004\./);
  assert.match(m, /assistente virtual/);
  assert.match(m, /quando a construtora exigir, devolvemos para a sua assinatura digital/);
  assert.match(m, /Sua ficha:\n/);
  assert.doesNotMatch(m, /válid|27\/12/);
  assert.ok(m.includes('\n' + base.link + '\n'));
  assert.match(m, /é 01234567\./);
  assert.match(m, /Gisele Carneiro\nSonho & Mar Imóveis$/);
});

test('outros empreendimentos: sem a frase do assistente; sem nome nem validade, a frase continua correta', () => {
  const m = mensagemConvite({ ...base, empreendimento: 'Vista Park Residence' });
  assert.doesNotMatch(m, /assistente/);
  assert.match(m, /compra do Vista Park Residence\./);
  assert.match(m, /Sua ficha:\n/);
  assert.match(mensagemConvite({ ...base, clienteNome: '', empreendimento: '' }), /^Olá! Aqui é a Gisele[\s\S]*compra do empreendimento\./);
  assert.equal(dataCurta('x'), '');
});
