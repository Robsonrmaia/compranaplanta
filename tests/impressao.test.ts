import test from 'node:test';
import assert from 'node:assert/strict';
import { fichaVazia } from '../src/convite/tipos.js';
import { montarFicha } from '../src/impressao/modelos.js';

const venda = { empreendimento: 'Teste', unidade: '102', pagamento: 'À vista' };
test('resumo inclui somente identificação, contato e imóvel', () => {
  const f = fichaVazia();
  f.estadoCivil = 'casado';
  const r = montarFicha(f, venda, 'reserva');
  assert.deepEqual(r.blocos.flatMap(b => b.campos.map(c => c.chave)), [
    'empreendimento', 'unidade', 'titular.nome', 'titular.cpf', 'titular.email', 'titular.whatsapp',
  ]);
});
test('dados do cônjuge só entram quando aplicáveis e datas são brasileiras', () => {
  const f = fichaVazia();
  f.conjuge.nome = 'Pessoa exemplo';
  f.conjuge.nascimento = '1990-04-23';
  for (const estadoCivil of ['solteiro', 'divorciado', 'viuvo', 'casado', 'uniao_estavel'] as const) {
    const r = montarFicha({ ...f, estadoCivil }, venda, 'cadastro');
    const incluir = ['casado', 'uniao_estavel'].includes(estadoCivil);
    assert.equal(JSON.stringify(r).includes('Pessoa exemplo'), incluir);
    assert.equal(JSON.stringify(r).includes('23/04/1990'), incluir);
  }
});
test('campo obrigatório em branco gera pendência, complemento é opcional', () => {
  const r = montarFicha(fichaVazia(), { ...venda, unidade: '   ' }, 'cadastro');
  assert.ok(r.faltas.some(f => f.endsWith('Unidade')));
  assert.ok(!r.faltas.some(f => f.endsWith('Complemento')));
});
