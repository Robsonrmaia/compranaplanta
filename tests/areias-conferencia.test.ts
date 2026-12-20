import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conferenciaAreias } from '../lib/server/areias-conferencia.js';
import { pendenciasAreias, temSegundo } from '../lib/server/areias-obrigatorios.js';

const HOJE = new Date('2026-12-20T12:00:00Z');
const base: Record<string, string> = {
  unidade: '12', 'titular.nome': 'Paula Teste Lima', 'titular.estado': 'Solteira', 'titular.nacionalidade': 'Brasileira',
  'titular.nascimento': '1985-03-05', 'titular.rg': '123', 'titular.orgaoEmissor': 'SSP/BA', 'titular.cpf': '52998224725',
  'titular.profissao': 'Médica', 'titular.renda': '10.000,00', 'titular.logradouro': 'Rua A', 'titular.numero': '1',
  'titular.bairro': 'Pontal', 'titular.cep': '45654-000', 'titular.cidade': 'Ilhéus/BA', 'titular.whatsapp': '73988880001',
  'titular.email': 'paula@example.com', r0c2: '1.000,00', r0c4: '2027-01-10', data: '2026-12-20',
};
const textos = (f: Record<string, string>) => conferenciaAreias(f, HOJE).map(p => p.texto);

test('ficha coerente não tem pontos', () => {
  assert.deepEqual(conferenciaAreias(base, HOJE), []);
});

test('CPF, idade, CEP, renda e celular fora do padrão bloqueiam com o campo certo', () => {
  const p = conferenciaAreias({ ...base, 'titular.cpf': '52998224700', 'titular.nascimento': '2010-01-01', 'titular.cep': '4565',
    'titular.renda': 'dez mil', 'titular.whatsapp': '9888' }, HOJE);
  assert.deepEqual(p.map(x => x.campo), ['titular.cpf', 'titular.nascimento', 'titular.whatsapp', 'titular.cep', 'titular.renda']);
  assert.match(p[1].texto, /menos de 18 anos/);
});

test('regime sem casamento e 2º proponente repetido são contradições', () => {
  assert.ok(textos({ ...base, 'titular.regime': 'Comunhão parcial de bens' }).some(t => /regime de comunhão marcado/.test(t)));
  const casal = { ...base, 'titular.estado': 'Casada', 'titular.regime': 'Comunhão parcial de bens', 'conjuge.nome': 'paula teste  LIMA',
    'conjuge.cpf': '529.982.247-25', 'conjuge.nascimento': '1980-01-01' };
  const t = textos(casal);
  assert.ok(t.includes('2º proponente: o CPF é igual ao do 1º proponente'));
  assert.ok(t.includes('2º proponente: o nome é igual ao do 1º proponente'));
});

test('vencimentos antes da proposta ou fora de ordem', () => {
  const t = textos({ ...base, r0c4: '2026-12-01', r1c2: '500,00', r1c4: '2027-01-20', r2c2: '500,00', r2c4: '2027-01-15' });
  assert.ok(t.includes('Parcelas: o 1º vencimento de Ato é anterior à data da proposta'));
  assert.ok(t.includes('Parcelas: o vencimento de 60 dias vem antes do de 30 dias'));
  // sem data na proposta, a referência é a data de envio
  assert.ok(textos({ ...base, data: '', r0c4: '2026-12-19' }).some(x => /anterior à data da proposta/.test(x)));
});

test('2º proponente assina: preenchido ou casado exige celular e e-mail dele', () => {
  assert.equal(temSegundo(base), false);
  assert.equal(temSegundo({ ...base, 'conjuge.nome': 'Carlos' }), true);
  const faltam = pendenciasAreias({ ...base, 'conjuge.nome': 'Carlos Teste' });
  assert.ok(faltam.includes('2º proponente: celular'));
  assert.ok(faltam.includes('2º proponente: e-mail'));
  assert.ok(!faltam.includes('1º proponente: regime de comunhão'), 'regime só para casado(a) ou união estável');
});
