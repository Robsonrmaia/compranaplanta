import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { COOKIE, createAdminSession, csrfDoCookie } from '../lib/server/session.js';
import { hashConvite } from '../lib/server/convites.js';

const L1 = '11111111-1111-1111-1111-111111111111';
const L2 = '22222222-2222-2222-2222-222222222222';
const U1 = '33333333-3333-3333-3333-333333333333';
const V1 = '44444444-4444-4444-4444-444444444444';

let vendasErro: any = null;
let rpcErro: any = null;
let reaproveitada = false;
const K1 = '55555555-5555-4555-8555-555555555555';
const fake = criarFake(({ tabela, ops, terminal }) => {
  const eq = (col: string) => ops.find((o) => o.op === 'eq' && o.args[0] === col)?.args[1];
  if (tabela === 'lancamento_unidades' && terminal === 'lista') return { data: [{ id: U1, unidade: '302', tipologia: '2 quartos', pavimento: '3º', preco: 500000, disponivel: true }], error: null };
  if (tabela === 'lancamento_unidades') return { data: eq('lancamento_id') === L1 && eq('id') === U1 ? { id: U1, unidade: '302', tipologia: '2 quartos' } : null, error: null };
  if (tabela === 'lancamentos') return { data: eq('id') === L1 ? { id: L1, slug: 'areias', ficha: { nome: 'Residencial Areias do Sul' } } : null, error: null };
  if (tabela === 'compra_vendas' && terminal === 'lista') return vendasErro ? { data: null, error: vendasErro } : { data: [], error: null };
  if (tabela === 'compra_vendas' && terminal === 'maybeSingle') return eq('chave_idempotencia') === K1
    ? { data: { id: V1, cliente_nome: 'Mariana Souza', cliente_whatsapp: null, status: 'aguardando_cliente', compra_convites: [] }, error: null }
    : { data: null, error: null };
  if (tabela === 'compra_vendas' && terminal === 'single') return vendasErro ? { data: null, error: vendasErro } : { data: { id: V1 }, error: null };
  if (tabela === 'compra_vendas') return { data: { id: V1, status: 'aguardando_cliente' }, error: null };
  if (tabela === 'compra_convites') return { data: null, error: null };
  return { data: null, error: { message: 'tabela inesperada' } };
}, (nome) => {
  if (rpcErro) return { data: null, error: rpcErro };
  if (nome === 'compra_criar_venda_com_convite') return { data: [{ venda_id: V1, expira_em: '2026-12-19T12:00:00Z', reaproveitada }], error: null };
  if (nome === 'compra_cancelar_convites') return { data: 1, error: null };
  return { data: [{ convite_id: 'c', expira_em: '2026-12-19T12:00:00Z' }], error: null };
});

const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/vendas.js');

beforeEach(() => { process.env.COMPRA_CONVITE_SECRET = SEGREDO; process.env.COMPRA_SESSION_SECRET = SEGREDO; vendasErro = null; rpcErro = null; reaproveitada = false; fake.chamadas.length = 0; });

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
  await handler(post({ action: 'criar', chaveIdempotencia: '55555555-5555-4555-8555-555555555555', lancamentoId: L1, clienteNome: 'Mariana' }, { csrf: false }), res);
  assert.equal(res.statusCode, 403);
});

const criarBody = (extra: any = {}) => ({ action: 'criar', chaveIdempotencia: K1, lancamentoId: L1, clienteNome: 'Mariana', ...extra });

test('criar venda: uma única RPC atômica, WhatsApp normalizado e só o hash do token vai ao banco', async () => {
  const res = fakeRes();
  await handler(post(criarBody({ unidadeId: U1, clienteNome: ' Mariana  Souza ', clienteWhatsapp: '(73) 99816-7532', validadeDias: 15 })), res);
  assert.equal(res.statusCode, 201);
  assert.equal(fake.chamadas.length, 1);
  const rpc = fake.chamadas[0];
  assert.equal(rpc.rpc, 'compra_criar_venda_com_convite');
  const a = rpc.args[0];
  assert.equal(a.p_chave, K1);
  assert.equal(a.p_unidade_id, U1);
  assert.equal(a.p_cliente_nome, 'Mariana Souza');
  assert.equal(a.p_cliente_whatsapp, '5573998167532');
  assert.equal(a.p_dias, 15);
  const token = new URL(res.body.link).hash.slice(1).split('.')[0];
  assert.ok(res.body.link.endsWith('.' + res.body.codigo));
  assert.match(res.body.link, /^https:\/\/compranaplanta\.vercel\.app\/convite#/);
  assert.equal(a.p_token_hash, hashConvite(token, res.body.codigo));
  assert.ok(!JSON.stringify(fake.chamadas).includes(token));
  assert.equal(res.body.reaproveitada, false);
});

test('repetição do mesmo envio: 200, mesma venda e nenhum link novo', async () => {
  reaproveitada = true;
  const res = fakeRes();
  await handler(post(criarBody()), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.vendaId, V1);
  assert.equal(res.body.reaproveitada, true);
  assert.equal(res.body.link, null);
  assert.equal(res.body.codigo, undefined);
  assert.equal(res.body.linkAtivo, true);
  assert.equal(fake.chamadas.length, 1);
});

test('consultar envio pendente: acha a venda pela chave, sem criar nada', async () => {
  let res = fakeRes();
  await handler(post({ action: 'consultar_envio', chaveIdempotencia: K1, lancamentoId: L1 }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.encontrada, true);
  assert.equal(res.body.vendaId, V1);
  assert.equal(fake.chamadas.some((c) => c.rpc), false);
  const filtros = fake.chamadas.filter((c) => c.op === 'eq').map((c) => c.args);
  assert.deepEqual(filtros, [['chave_idempotencia', K1], ['lancamento_id', L1]]);
  res = fakeRes();
  await handler(post({ action: 'consultar_envio', chaveIdempotencia: '66666666-6666-4666-8666-666666666666', lancamentoId: L1 }), res);
  assert.equal(res.body.encontrada, false);
  res = fakeRes();
  await handler(post({ action: 'consultar_envio', chaveIdempotencia: 'x', lancamentoId: L1 }), res);
  assert.equal(res.statusCode, 400);
});

test('sem chave de idempotência ou com campo estranho: 400 sem tocar no banco', async () => {
  for (const body of [criarBody({ chaveIdempotencia: undefined }), criarBody({ chaveIdempotencia: 'x' }), criarBody({ status: 'concluida' }), criarBody({ vendaId: V1 })]) {
    const res = fakeRes();
    await handler(post(body), res);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
  }
  assert.equal(fake.chamadas.length, 0);
});

test('erros da RPC viram respostas claras', async () => {
  const casos: [string, number][] = [['CN001', 400], ['CN002', 409], ['55000', 409], ['P0002', 404], ['22023', 400], ['PGRST202', 503], ['XX000', 502]];
  for (const [code, status] of casos) {
    rpcErro = { code, message: 'falha com "Mariana Souza" e 5573998167532' };
    const res = fakeRes();
    await handler(post(criarBody()), res);
    assert.equal(res.statusCode, status, code);
    assert.ok(!JSON.stringify(res.body).includes('Mariana'));
    if (status === 502) assert.match(res.body.diagnostico, /^[0-9a-f]{12}$/);
  }
});

test('WhatsApp inválido é recusado antes de gravar', async () => {
  const res = fakeRes();
  await handler(post(criarBody({ clienteWhatsapp: '123' })), res);
  assert.equal(res.statusCode, 400);
  assert.equal(fake.chamadas.length, 0);
});

test('novo link e cancelar link usam as RPCs com trava', async () => {
  let res = fakeRes();
  await handler(post({ action: 'novo_link', vendaId: V1 }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(fake.chamadas[0].rpc, 'compra_criar_convite');
  assert.equal(fake.chamadas[0].args[0].p_dias, 7);
  assert.match(res.body.codigo, /^[0-9]{8}$/);
  assert.equal(fake.chamadas[0].args[0].p_token_hash, hashConvite(new URL(res.body.link).hash.slice(1).split('.')[0], res.body.codigo));
  assert.ok(res.body.link.endsWith('.' + res.body.codigo));
  res = fakeRes();
  await handler(post({ action: 'cancelar_link', vendaId: V1 }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.cancelados, 1);
  assert.equal(fake.chamadas[1].rpc, 'compra_cancelar_convites');
  assert.equal(fake.chamadas.some((c) => c.tabela), false);
});

test('novo link para venda encerrada: 409', async () => {
  rpcErro = { code: '55000', message: 'venda encerrada' };
  const res = fakeRes();
  await handler(post({ action: 'novo_link', vendaId: V1 }), res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'venda_encerrada');
});

test('cancelar com campo de outra ação: 400', async () => {
  const res = fakeRes();
  await handler(post({ action: 'cancelar_link', vendaId: V1, validadeDias: 3 }), res);
  assert.equal(res.statusCode, 400);
});

test('só grava complementos na venda nova, sem substituir os dados existentes', async () => {
  const res = fakeRes();
  await handler(post(criarBody({ preencherFicha: true, email: 'ana@example.com', profissao: 'Advogada', nacionalidade: 'Brasileira' })), res);
  assert.equal(res.statusCode, 201);
  const atualizacao = fake.chamadas.find(c => c.op === 'update')!;
  assert.equal(atualizacao.tabela, 'compra_vendas');
  assert.equal(atualizacao.args[0].dados.inicio.email, 'ana@example.com');
  assert.ok(fake.chamadas.some(c => c.op === 'eq' && c.args[0] === 'dados' && c.args[1] === '{}'));
  fake.chamadas.length = 0;
  reaproveitada = true;
  await handler(post(criarBody({ preencherFicha: true, email: 'outra@example.com' })), fakeRes());
  assert.equal(fake.chamadas.length, 1);
});
