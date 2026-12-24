import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';

const L1 = '11111111-1111-1111-1111-111111111111';
const V1 = '44444444-4444-4444-4444-444444444444';
const K1 = '55555555-5555-4555-8555-555555555555';
const CHAVE = 'iris-' + 'x'.repeat(40);
const areias = { unidade: '12', 'titular.nome': 'Paula Teste Lima', 'titular.cpf': '52998224725', 'titular.rg': '12.345.678-9',
  'titular.renda': '10.000,00', 'titular.logradouro': 'Rua Secreta', r0c1: '1', r0c2: '50.000,00' };
let rpcs: any[] = []; let abertas: any[] = []; let venda: any;
const fake = criarFake(({ tabela, terminal, ops }) => {
  const lanc = { id: L1, slug: 'areias', status: 'publicado', ficha: { nome: 'Residencial Areias do Sul', construtora: 'X' } };
  if (tabela === 'lancamentos') return { data: terminal === 'maybeSingle' ? lanc : [lanc], error: null };
  if (tabela === 'lancamento_unidades') return { data: [{ id: 'u1', unidade: '12', disponivel: true }], error: null };
  if (tabela === 'compra_vendas' && ops.some(o => o.op === 'eq' && o.args[0] === 'cliente_whatsapp')) return { data: abertas, error: null };
  if (tabela === 'compra_vendas' && terminal === 'lista') return { data: [{ id: V1, unidade_rotulo: '12', cliente_nome: 'Paula Teste Lima', status: 'recebida',
    criado_em: '2026-12-20T10:00:00Z', enviada_em: '2026-12-20T12:00:00Z', areias, compra_convites: [] }], error: null };
  if (tabela === 'compra_vendas') return { data: venda, error: null };
  if (tabela === 'applications' || tabela === 'leads') return { data: [], error: null };
  return { data: null, error: { message: 'inesperado' } };
}, (nome, args) => { rpcs.push({ nome, args }); return { data: [{ venda_id: V1, expira_em: '2026-12-27T12:00:00Z', reaproveitada: false }], error: null }; });
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/iris.js');

beforeEach(() => {
  process.env.COMPRA_IRIS_TOKEN = CHAVE; process.env.COMPRA_CONVITE_SECRET = SEGREDO; process.env.COMPRA_SESSION_SECRET = SEGREDO;
  rpcs = []; abertas = []; venda = { id: V1 }; fake.chamadas.length = 0;
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
});
const chamar = async (body: any, chave: string | null = CHAVE) => {
  const res = fakeRes();
  await handler(fakeReq({ body, headers: { host: 'compranaplanta.vercel.app', ...(chave !== null && { authorization: 'Bearer ' + chave }) } }), res);
  return res;
};

test('sem a chave da Íris, ou com chave errada ou curta demais configurada: 401 sem consultar', async () => {
  assert.equal((await chamar({ action: 'empreendimentos' }, null)).statusCode, 401);
  assert.equal((await chamar({ action: 'empreendimentos' }, 'outra-' + 'y'.repeat(40))).statusCode, 401);
  process.env.COMPRA_IRIS_TOKEN = 'curta';
  assert.equal((await chamar({ action: 'empreendimentos' }, 'curta')).statusCode, 401);
  assert.equal(fake.chamadas.length, 0);
});

test('ação desconhecida ou campo a mais: 400', async () => {
  assert.equal((await chamar({ action: 'apagar_venda' })).statusCode, 400);
  assert.equal((await chamar({ action: 'ficha', vendaId: V1, extra: 1 })).statusCode, 400);
});

test('acha o empreendimento pelo nome', async () => {
  const r = await chamar({ action: 'empreendimentos', busca: 'areias' });
  assert.equal(r.body.empreendimentos[0].nome, 'Residencial Areias do Sul');
});

test('vendas mostram situação, pendências e total, sem CPF, RG, renda ou endereço', async () => {
  const r = await chamar({ action: 'vendas', lancamentoId: L1 });
  assert.equal(r.statusCode, 200);
  const v = r.body.vendas[0];
  assert.equal(v.cliente, 'Paula');
  assert.equal(v.total, 'R$ 50.000,00');
  assert.ok(v.pendencias.includes('1º proponente: estado civil'));
  assert.equal(v.painel, 'https://compranaplanta.vercel.app/areias-do-sul.html#painel-' + V1);
  const texto = JSON.stringify(r.body);
  for (const segredo of ['52998224725', '12.345.678', '10.000,00', 'Rua Secreta', 'Lima']) assert.ok(!texto.includes(segredo), segredo);
});

test('gerar convite exige quem confirmou; com a confirmação, cria a venda e devolve link e código', async () => {
  const sem = await chamar({ action: 'criar_convite', chaveIdempotencia: K1, lancamentoId: L1, clienteNome: 'Paula Teste Lima' });
  assert.equal(sem.statusCode, 400);
  assert.equal(rpcs.length, 0);
  const com = await chamar({ action: 'criar_convite', chaveIdempotencia: K1, lancamentoId: L1, clienteNome: 'Paula Teste Lima',
    clienteWhatsapp: '73988880001', confirmadoPor: 'gisele' });
  assert.equal(com.statusCode, 201);
  assert.equal(rpcs[0].nome, 'compra_criar_venda_com_convite');
  assert.match(com.body.link, /^https:\/\/compranaplanta\.vercel\.app\/convite#[\w-]{43}\.\d{8}$/);
  assert.match(com.body.codigo, /^\d{8}$/);
  assert.ok(com.body.link.endsWith('.' + com.body.codigo));
  // Mensagem pronta para encaminhar: nome, empreendimento, assistente, link e código.
  assert.match(com.body.mensagem, /^Olá, Paula! Aqui é a Gisele/);
  assert.match(com.body.mensagem, /ficha de proposta de compra do Residencial Areias do Sul\./);
  assert.match(com.body.mensagem, /assistente virtual/);
  assert.ok(com.body.mensagem.includes(com.body.link));
  assert.ok(com.body.mensagem.includes('é ' + com.body.codigo + '.'));
});

test('gerar convite funciona com a requisição real do Node, em que os cabeçalhos ficam no protótipo', async () => {
  const base = fakeReq({ body: { action: 'criar_convite', chaveIdempotencia: K1, lancamentoId: L1, clienteNome: 'Paula Teste Lima',
    clienteWhatsapp: '73988880001', confirmadoPor: 'robson' }, headers: { host: 'compranaplanta.vercel.app', authorization: 'Bearer ' + CHAVE } });
  const proto = Object.defineProperty({}, 'headers', { get: () => base.headers, enumerable: false });
  const req = Object.assign(Object.create(proto), { method: base.method, body: base.body });
  const res = fakeRes();
  await handler(req, res);
  assert.equal(res.statusCode, 201);
  assert.match(res.body.link, /^https:\/\/compranaplanta\.vercel\.app\/convite#/);
});

test('cliente com venda aberta: não abre outra sem pedido; mesma chave segue o fluxo normal', async () => {
  const pedido = { action: 'criar_convite', chaveIdempotencia: K1, lancamentoId: L1, clienteNome: 'Paula Teste Lima', clienteWhatsapp: '(73) 98888-0001', confirmadoPor: 'robson' };
  abertas = [{ id: V1, status: 'enviada', unidade_rotulo: '304', criado_em: '2026-12-20T10:00:00Z', chave_idempotencia: 'outra' }];
  const r = await chamar(pedido);
  assert.equal(r.statusCode, 409);
  assert.equal(r.body.code, 'venda_aberta');
  assert.deepEqual(r.body.vendas, [{ vendaId: V1, unidade: '304', criadaEm: '2026-12-20T10:00:00Z', fichaRecebida: true }]);
  assert.equal(rpcs.length, 0);
  assert.equal((await chamar({ ...pedido, novaVenda: true })).statusCode, 201);
  abertas[0].chave_idempotencia = K1;
  assert.equal((await chamar(pedido)).statusCode, 201);
});

test('novo link para venda que já existe: exige confirmação e só enquanto aguarda a ficha', async () => {
  venda = { id: V1, status: 'aguardando_cliente', cliente_nome: 'Paula Teste Lima', unidade_rotulo: '304', empreendimento_nome: 'Residencial Areias do Sul' };
  assert.equal((await chamar({ action: 'novo_link', vendaId: V1 })).statusCode, 400);
  const r = await chamar({ action: 'novo_link', vendaId: V1, confirmadoPor: 'gisele' });
  assert.equal(r.statusCode, 200);
  assert.equal(rpcs[0].nome, 'compra_criar_convite');
  assert.match(r.body.link, /convite#[\w-]{43}\.\d{8}$/);
  assert.ok(r.body.mensagem.includes(r.body.link));
  venda.status = 'enviada';
  assert.equal((await chamar({ action: 'novo_link', vendaId: V1, confirmadoPor: 'gisele' })).statusCode, 409);
});
