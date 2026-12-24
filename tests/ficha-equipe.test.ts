import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';

const V1 = '44444444-4444-4444-4444-444444444444';
const CHAVE = 'iris-' + 'x'.repeat(40);
const completa = { 'titular.nome': 'Paula Teste Lima', 'titular.estado': 'Solteira', 'titular.nacionalidade': 'Brasileira', 'titular.nascimento': '02/03/1980',
  'titular.rg': '12.345.678-9', 'titular.orgaoEmissor': 'SSP/BA', 'titular.cpf': '529.982.247-25', 'titular.profissao': 'Professora', 'titular.renda': '10.000,00',
  'titular.logradouro': 'Rua Secreta', 'titular.numero': '10', 'titular.bairro': 'Centro', 'titular.cep': '45650-000', 'titular.cidade': 'Ilhéus/BA',
  'titular.whatsapp': '(73) 98888-0001', 'titular.email': 'paula@exemplo.com' };
let venda: any, gravou: any;
const fake = criarFake(({ ops }) => {
  const up = ops.find(o => o.op === 'update');
  if (!up) return { data: venda, error: null };
  gravou = { valores: up.args[0], filtros: ops.filter(o => o.op === 'eq').map(o => o.args) };
  return { data: venda ? { id: V1 } : null, error: null };
}, () => ({ data: null, error: { message: 'inesperado' } }));
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/iris.js');
const { lerFicha, mesmaPessoa } = await import('../lib/server/ficha-equipe.js');

beforeEach(() => {
  process.env.COMPRA_IRIS_TOKEN = CHAVE; process.env.COMPRA_CONVITE_SECRET = SEGREDO; process.env.COMPRA_SESSION_SECRET = SEGREDO;
  gravou = null;
  venda = { id: V1, status: 'aguardando_cliente', atualizado_em: 't1', enviada_em: null, unidade_rotulo: '304 · Cobertura duplex',
    empreendimento_nome: 'Residencial Areias do Sul', cliente_nome: 'Paula Lima', dados: { inicio: { versao: 1 } } };
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
});
const chamar = async (body: any) => {
  const res = fakeRes();
  await handler(fakeReq({ body, headers: { host: 'compranaplanta.vercel.app', authorization: 'Bearer ' + CHAVE } }), res);
  return res;
};
const conferir = (f: any) => chamar({ action: 'conferir_ficha', vendaId: V1, ficha: JSON.stringify(f) });
const registrar = (f: any, por: any = 'robson') => chamar({ action: 'registrar_ficha', vendaId: V1, ficha: JSON.stringify(f), confirmadoPor: por });

test('conferir não grava e responde sem CPF, RG, renda ou endereço', async () => {
  const r = await conferir(completa);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.pronta, true);
  assert.equal(r.body.resumo.unidade, '304 · Cobertura duplex');
  assert.equal(gravou, null);
  const t = JSON.stringify(r.body);
  for (const s of ['529.982', '52998224725', '12.345.678', '10.000,00', 'Rua Secreta', '98888', 'exemplo.com']) assert.ok(!t.includes(s), s);
});

test('conferir lista o que falta e o que corrigir', async () => {
  const { 'titular.rg': _r, ...semRg } = completa;
  const r = await conferir({ ...semRg, 'titular.cpf': '111.222.333-44' });
  assert.equal(r.body.pronta, false);
  assert.deepEqual(r.body.faltam, ['1º proponente: RG']);
  assert.match(r.body.pontos.join(), /CPF inválido/);
});

test('registrar exige confirmação e ficha completa', async () => {
  assert.equal((await registrar(completa, 'cliente')).statusCode, 400);
  assert.equal((await registrar({ ...completa, 'titular.email': '' })).body.code, 'ficha_incompleta');
  assert.equal(gravou, null);
});

test('corretor e gerente podem vir na ficha e aparecem no resumo; imobiliária é fixa no PDF', async () => {
  const r = await registrar({ ...completa, corretor: 'Corretora Teste', gerente: 'Gerente Teste' });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.resumo.corretor, 'Corretora Teste');
  assert.equal(gravou.valores.dados.areias.corretor, 'Corretora Teste');
  assert.equal(gravou.valores.dados.areias.gerente, 'Gerente Teste');
  assert.equal((await conferir({ ...completa, imob: 'Outra' })).statusCode, 400);
});

test('registrar grava na venda existente, marcada como preenchida pela equipe', async () => {
  const r = await registrar(completa);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.painel, 'https://compranaplanta.vercel.app/areias-do-sul.html#painel-' + V1);
  const { dados, status, enviada_em } = gravou.valores;
  assert.equal(status, 'enviada');
  assert.ok(enviada_em);
  assert.deepEqual(dados.inicio, { versao: 1 });
  assert.equal(dados.areias.confirmacao, 'equipe');
  assert.equal(dados.areias.unidade, '304 · Cobertura duplex');
  assert.equal(dados.areias['titular.nascimento'], '1980-03-02');
  assert.equal(dados.origemFicha.confirmadoPor, 'robson');
  assert.ok(gravou.filtros.some((f: any) => f[0] === 'atualizado_em' && f[1] === 't1'));
});

test('recusa outra pessoa, venda com ficha, outro empreendimento e venda inexistente', async () => {
  assert.equal((await registrar({ ...completa, 'titular.nome': 'Maria Teste Lima' })).body.code, 'cliente_diferente');
  venda.dados = { areias: { x: '1' } };
  assert.equal((await registrar(completa)).body.code, 'ja_recebida');
  venda.dados = {}; venda.empreendimento_nome = 'Outro';
  assert.equal((await registrar(completa)).body.code, 'empreendimento');
  venda = null;
  assert.equal((await registrar(completa)).statusCode, 404);
  assert.equal(gravou, null);
});

test('valores, campos desconhecidos e textos inválidos não entram pela ficha', async () => {
  for (const extra of [{ r0c2: '1.000,00' }, { confirmacao: 'sim' }, { token: 'x' }, { 'titular.empresa': '<b>' }, { 'titular.empresa': 5 }]) {
    assert.equal((await conferir({ ...completa, ...extra })).statusCode, 400);
  }
  assert.ok('erro' in lerFicha('[]'));
  assert.ok('erro' in lerFicha('{'));
});

test('texto longo só é aceito na ficha', async () => {
  assert.equal((await chamar({ action: 'buscar_cadastro', termo: 'a'.repeat(1001) })).statusCode, 400);
});

test('regime aceita forma curta e o nome curto da venda casa com o nome completo', () => {
  assert.deepEqual(lerFicha('{"titular.regime":"comunhao parcial"}'), { ficha: { 'titular.regime': 'Comunhão parcial de bens' }, naoLidos: [] });
  assert.ok(mesmaPessoa('Ana Paula', 'ANA PAULA de Souza'));
  assert.ok(!mesmaPessoa('Ana Paula', 'Ana Souza'));
  assert.ok(!mesmaPessoa('', 'Ana Souza'));
});
