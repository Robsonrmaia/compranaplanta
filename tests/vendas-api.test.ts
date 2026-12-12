import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { COOKIE, createAdminSession, csrfDoCookie } from '../lib/server/session.js';
import { hashToken } from '../lib/server/convites.js';

const L1 = '11111111-1111-1111-1111-111111111111';
const L2 = '22222222-2222-2222-2222-222222222222';
const U1 = '33333333-3333-3333-3333-333333333333';
const V1 = '44444444-4444-4444-4444-444444444444';

let vendasErro: any = null;
let rpcErro: any = null;
const fake = criarFake(({ tabela, ops, terminal }) => {
  const eq = (col: string) => ops.find((o) => o.op === 'eq' && o.args[0] === col)?.args[1];
  if (tabela === 'lancamento_unidades' && terminal === 'lista') return { data: [{ id: U1, unidade: '302', tipologia: '2 quartos', pavimento: '3º', preco: 500000, disponivel: true }], error: null };
  if (tabela === 'lancamento_unidades') return { data: eq('lancamento_id') === L1 && eq('id') === U1 ? { id: U1, unidade: '302', tipologia: '2 quartos' } : null, error: null };
  if (tabela === 'lancamentos') return { data: eq('id') === L1 ? { id: L1, slug: 'areias', ficha: { nome: 'Residencial Areias do Sul' } } : null, error: null };
  if (tabela === 'compra_vendas' && terminal === 'lista') return vendasErro ? { data: null, error: vendasErro } : { data: [], error: null };
  if (tabela === 'compra_vendas' && terminal === 'single') return vendasErro ? { data: null, error: vendasErro } : { data: { id: V1 }, error: null };
  if (tabela === 'compra_vendas') return { data: { id: V1, status: 'aguardando_cliente' }, error: null };
  if (tabela === 'compra_convites') return { data: null, error: null };
  return { data: null, error: { message: 'tabela inesperada' } };
}, () => (rpcErro ? { data: null, error: rpcErro } : { data: [{ convite_id: 'c', expira_em: '2026-12-19T12:00:00Z' }], error: null }));

const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/vendas.js');

beforeEach(() => { process.env.COMPRA_SESSION_SECRET = SEGREDO; vendasErro = null; rpcErro = null; fake.chamadas.length = 0; });

const sessao = () => { const t = createAdminSession(); return { t, cookie: `${COOKIE}=${encodeURIComponent(t)}` }; };
const get = (url: string) => { const { cookie } = sessao(); return { ...fakeReq({ method: 'GET', headers: { cookie } }), url }; };
const post = (body: any, { csrf = true } = {}) => {
  const { t, cookie } = sessao();
  return fakeReq({ body, headers: { cookie, origin: 'https://compranaplanta.vercel.app', ...(csrf ? { 'x-csrf-token': csrfDoCookie(t) } : {}) } });
};

test('sem sessão: 401', async () => {
  const res = fakeRes();
  await handler({ ...fakeReq({ method: 'GET' }), url: `/api/vendas?lancamento=${L1}` }, res);
  assert.equal(res.statusCode, 401);
});

test('empreendimento inválido: 400', async () => {
  const res = fakeRes();
  await handler(get('/api/vendas?lancamento=abc'), res);
  assert.equal(res.statusCode, 400);
});

test('sem a migração: devolve as unidades e avisa que as tabelas estão pendentes', async () => {
  vendasErro = { code: 'PGRST205', message: 'not found' };
  const res = fakeRes();
  await handler(get(`/api/vendas?lancamento=${L1}`), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.tabelasPendentes, true);
  assert.equal(res.body.unidades[0].rotulo, '302 · 2 quartos');
});

test('gravação sem CSRF: 403', async () => {
  const res = fakeRes();
  await handler(post({ action: 'criar', lancamentoId: L1, clienteNome: 'Mariana' }, { csrf: false }), res);
  assert.equal(res.statusCode, 403);
});

test('criar venda: grava cópia do nome, normaliza WhatsApp e só envia o hash do token', async () => {
  const res = fakeRes();
  await handler(post({ action: 'criar', lancamentoId: L1, unidadeId: U1, clienteNome: ' Mariana  Souza ', clienteWhatsapp: '(73) 99816-7532', validadeDias: 15 }), res);
  assert.equal(res.statusCode, 201);
  const insert = fake.chamadas.find((c) => c.tabela === 'compra_vendas' && c.op === 'insert')!.args[0];
  assert.equal(insert.empreendimento_nome, 'Residencial Areias do Sul');
  assert.equal(insert.unidade_rotulo, '302 · 2 quartos');
  assert.equal(insert.cliente_nome, 'Mariana Souza');
  assert.equal(insert.cliente_whatsapp, '5573998167532');
  const token = new URL(res.body.link).hash.slice(1);
  assert.match(res.body.link, /^https:\/\/compranaplanta\.vercel\.app\/convite#/);
  const rpc = fake.chamadas.find((c) => c.rpc === 'compra_criar_convite')!.args[0];
  assert.equal(rpc.p_token_hash, hashToken(token));
  assert.equal(rpc.p_dias, 15);
  assert.ok(!JSON.stringify(fake.chamadas).includes(token));
});

test('unidade de outro empreendimento é recusada', async () => {
  const res = fakeRes();
  await handler(post({ action: 'criar', lancamentoId: L1, unidadeId: L2, clienteNome: 'Mariana' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(fake.chamadas.some((c) => c.op === 'insert'), false);
});

test('WhatsApp inválido é recusado antes de gravar', async () => {
  const res = fakeRes();
  await handler(post({ action: 'criar', lancamentoId: L1, clienteNome: 'Mariana', clienteWhatsapp: '123' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(fake.chamadas.length, 0);
});

test('migração pendente na gravação: 503 com código próprio', async () => {
  vendasErro = { code: 'PGRST205', message: 'not found' };
  const res = fakeRes();
  await handler(post({ action: 'criar', lancamentoId: L1, clienteNome: 'Mariana' }), res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'tabelas_pendentes');
});

test('novo link e cancelar link', async () => {
  let res = fakeRes();
  await handler(post({ action: 'novo_link', vendaId: V1 }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(fake.chamadas.find((c) => c.rpc)!.args[0].p_dias, 7);
  res = fakeRes();
  await handler(post({ action: 'cancelar_link', vendaId: V1 }), res);
  assert.equal(res.statusCode, 200);
  assert.ok(fake.chamadas.some((c) => c.tabela === 'compra_convites' && c.op === 'is' && c.args[0] === 'revogado_em' && c.args[1] === null));
});
