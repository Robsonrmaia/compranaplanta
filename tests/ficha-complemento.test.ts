import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';

const V1 = '44444444-4444-4444-4444-444444444444';
const CHAVE = 'iris-' + 'x'.repeat(40);
const base = { unidade: '304', corretor: 'Corretora Teste', 'titular.nome': 'Paula Teste Lima', 'titular.estado': 'Solteira', 'titular.nacionalidade': 'Brasileira', 'titular.nascimento': '1980-03-02',
  'titular.rg': '12.345.678-9', 'titular.orgaoEmissor': 'SSP/BA', 'titular.cpf': '529.982.247-25', 'titular.profissao': 'Professora', 'titular.renda': '10.000,00',
  'titular.logradouro': 'Rua Secreta', 'titular.numero': '10', 'titular.bairro': 'Centro', 'titular.cep': '45650-000', 'titular.cidade': 'Ilhéus/BA',
  'titular.whatsapp': '(73) 98888-0001', 'titular.email': 'paula@exemplo.com' };
const VALORES = { campos: { r0c1: '1', r0c2: '1.000,00', r0c4: '2027-01-10' }, definidosPor: 'robson' };
let venda: any, gravou: any;
const fake = criarFake(({ ops }) => {
  const up = ops.find(o => o.op === 'update');
  if (!up) return { data: venda, error: null };
  gravou = { ...up.args[0], filtros: ops.filter(o => o.op === 'eq').map(o => o.args) };
  return { data: { id: V1 }, error: null };
}, () => ({ data: null, error: { message: 'inesperado' } }));
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/iris.js');
const { lerFicha } = await import('../lib/server/ficha-equipe.js');

beforeEach(() => {
  process.env.COMPRA_IRIS_TOKEN = CHAVE; process.env.COMPRA_CONVITE_SECRET = SEGREDO; process.env.COMPRA_SESSION_SECRET = SEGREDO;
  gravou = null;
  venda = { id: V1, status: 'enviada', atualizado_em: 't1', enviada_em: '2026-12-22T12:00:00Z', unidade_rotulo: '304', empreendimento_nome: 'Residencial Areias do Sul',
    cliente_nome: 'Paula Lima', dados: { inicio: { v: 1 }, valores: VALORES, origemFicha: { meio: 'equipe' }, areias: { ...base, confirmacao: 'equipe' } } };
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
});
const chamar = async (action: string, ficha: any, extra: any = {}) => {
  const res = fakeRes();
  await handler(fakeReq({ body: { action, vendaId: V1, ficha: JSON.stringify(ficha), ...extra }, headers: { host: 'compranaplanta.vercel.app', authorization: 'Bearer ' + CHAVE } }), res);
  return res;
};
const conferir = (f: any) => chamar('conferir_complemento', f);
const completar = (f: any, por: any = 'robson') => chamar('completar_ficha', f, { confirmadoPor: por });
const PARTE3 = { hora: 'comercial', meio: 'celular', destino: 'residencial' };

test('conferir mostra a parte 03 e não grava', async () => {
  const r = await conferir(PARTE3);
  assert.equal(r.statusCode, 200);
  assert.equal(gravou, null);
  assert.deepEqual(r.body.mudancas.map((m: any) => [m.antes, m.depois]), [['em branco', 'Horário comercial'], ['em branco', 'Celular'], ['em branco', 'Residencial']]);
  assert.deepEqual(r.body.emBranco, ['torre', 'gerente', 'local', 'data da proposta']);
});

test('completar grava só a mudança, mantém valores e registra quem fez', async () => {
  const r = await completar({ ...PARTE3, torre: 'Única' });
  assert.equal(r.statusCode, 200);
  assert.ok(r.body.painel.endsWith('#painel-' + V1));
  assert.deepEqual(gravou.dados.areias, { ...base, confirmacao: 'equipe', hora: 'Horário comercial', meio: 'Celular', destino: 'Residencial', torre: 'Única' });
  assert.deepEqual(gravou.dados.valores, VALORES);
  assert.deepEqual(gravou.dados.inicio, { v: 1 });
  assert.equal(gravou.dados.ajustes[0].por, 'robson');
  assert.deepEqual(gravou.dados.ajustes[0].campos, ['hora', 'meio', 'destino', 'torre']);
  assert.equal(gravou.status, undefined);
  assert.ok(gravou.filtros.some((f: any) => f[0] === 'atualizado_em' && f[1] === 't1'));
});

test('dado pessoal pode ser corrigido na ficha da equipe, sem aparecer na resposta', async () => {
  const r = await completar({ 'titular.rg': '99.888.777-6' });
  assert.equal(r.statusCode, 200);
  assert.equal(gravou.dados.areias['titular.rg'], '99.888.777-6');
  const t = JSON.stringify(r.body);
  assert.ok(!t.includes('99.888') && !t.includes('12.345') && !t.includes('Secreta'));
});

test('na ficha do cliente, só o que estava em branco e os dados da imobiliária', async () => {
  venda.dados.areias = { ...base, confirmacao: 'sim', meio: 'E-mail' };
  assert.equal((await completar({ 'titular.rg': '1' })).body.code, 'declarado_pelo_cliente');
  assert.equal((await completar({ meio: 'Celular' })).body.code, 'declarado_pelo_cliente');
  assert.equal(gravou, null);
  assert.equal((await completar({ hora: 'Manhã', corretor: 'Outra Corretora' })).statusCode, 200);
  assert.equal((gravou as any).dados.areias.confirmacao, 'sim');
});

test('depois de ir para assinatura não muda mais', async () => {
  venda.status = 'em_analise';
  venda.dados.assinatura = { estado: 'enviada', documento: 'd', atualizadaEm: new Date().toISOString() };
  assert.equal((await completar(PARTE3)).body.code, 'nao_pode_completar');
  venda.status = 'aguardando_cliente'; venda.dados = {};
  assert.equal((await completar(PARTE3)).body.code, 'nao_pode_completar');
  assert.equal(gravou, null);
});

test('recusa mudança que piora a ficha, e problema antigo não trava outro campo', async () => {
  assert.equal((await completar({ 'titular.email': '' })).body.code, 'mudanca_invalida');
  assert.equal((await completar({ 'titular.cpf': '111.222.333-44' })).body.code, 'mudanca_invalida');
  assert.equal((await completar({ data: '15/02/2027' })).body.code, 'mudanca_invalida');
  const longo = await completar({ torre: 'Torre Sigilosa '.repeat(12) });
  assert.equal(longo.body.code, 'mudanca_invalida');
  assert.ok(!JSON.stringify(longo.body).includes('Sigilosa'));
  assert.equal(gravou, null);
  delete venda.dados.areias['titular.bairro'];
  assert.equal((await completar(PARTE3)).statusCode, 200);
});

test('recusa sem confirmação, valores, unidade, opção errada, outra pessoa e nada a mudar', async () => {
  assert.equal((await completar(PARTE3, 'cliente')).statusCode, 400);
  for (const f of [{ r0c2: '1' }, { obs: 'x' }, { unidade: '101' }, { hora: 'madrugada' }, { data: '31/02/2027' }, { confirmacao: 'sim' }]) assert.equal((await completar(f)).statusCode, 400);
  assert.equal((await completar({ 'titular.nome': 'Maria Teste Lima' })).body.code, 'cliente_diferente');
  assert.equal((await completar({ corretor: 'Corretora Teste' })).body.code, 'nada_mudou');
  assert.equal(gravou, null);
});

test('leitura do print aceita a parte 03, mais de uma marcação e a data', () => {
  assert.deepEqual(lerFicha(JSON.stringify({ hora: 'Manhã, Tarde', meio: 'e-mail | celular', data: '22/12/2026', local: 'Ilhéus' })),
    { ficha: { hora: 'Manhã|Tarde', meio: 'Celular|E-mail', data: '2026-12-22', local: 'Ilhéus' } });
});
