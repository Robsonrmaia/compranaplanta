import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';
import { gerarToken, hashConvite } from '../lib/server/convites.js';

const TOKEN = gerarToken();
let permitir = true;
let consultasLimite = 0;
let rpcErro: any = null;
const fake = criarFake(
  ({ tabela, ops }) => {
    assert.equal(tabela, 'compra_vendas');
    assert.ok(ops.some(o => o.args[0] === 'compra_convites.token_hash' && o.args[1] === hashConvite(TOKEN, '01234567')));
    assert.ok(ops.some(o => o.args[0] === 'compra_convites.revogado_em' && o.op === 'is'));
    return { data: { id: '44444444-4444-4444-4444-444444444444', cliente_nome: 'Mariana Souza', cliente_whatsapp: '5573900000001',
      inicio: { versao: 1, email: 'm@example.com', cpf: 'privado', renda: 'privado' } }, error: null };
  },
  (_n, args) => (rpcErro ? { data: null, error: rpcErro } : {
    data: args.p_token_hash === hashConvite(TOKEN, '01234567')
      ? [{ cliente_nome: 'Mariana Souza', empreendimento: 'Areias do Sul', unidade: '302', expira_em: '2026-12-19T12:00:00Z', ja_enviado: false }]
      : [],
    error: null,
  }),
);
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/convite.js');

beforeEach(() => {
  process.env.COMPRA_CONVITE_SECRET = SEGREDO; process.env.COMPRA_SESSION_SECRET = SEGREDO; permitir = true; consultasLimite = 0; rpcErro = null; fake.chamadas.length = 0;
  definirLimiteStoreParaTestes({ async consumir() { consultasLimite++; return { permitido: permitir, tentativas: 1, retryAfter: 60 }; }, async zerar() {} });
});
const ORIGEM = 'https://compranaplanta.vercel.app';
const req = (token: unknown, origin = ORIGEM, headers: Record<string, string> = {}) => fakeReq({ body: { token, codigo: '01234567' }, headers: { origin, ...headers } });

test('token certo abre o convite e devolve só o resumo autorizado', async () => {
  const res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body.convite).sort(), ['clienteNome', 'empreendimento', 'expiraEm', 'inicio', 'jaEnviado', 'rascunho', 'unidade']);
  assert.match(res.body.convite.rascunho, /^[a-f0-9]{32}$/);
  assert.ok(!JSON.stringify(res.body).includes('44444444'));
  assert.equal(res.body.convite.clienteNome, 'Mariana');
  assert.equal(res.body.convite.empreendimento, 'Areias do Sul');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body.convite.inicio.nome, 'Mariana Souza');
  assert.equal(res.body.convite.inicio.email, 'm@example.com');
  assert.ok(!JSON.stringify(res.body).includes('privado'));
});

test('token inexistente, expirado, revogado ou de venda encerrada: mesmo 404', async () => {
  const res = fakeRes();
  await handler(req(gerarToken()), res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.code, 'convite_indisponivel');
});

test('token mal formado: 404 igual, sem consultar o limitador nem o banco', async () => {
  for (const t of ['x', 42, null, 'a'.repeat(43) + '!', TOKEN + 'A']) {
    const res = fakeRes();
    await handler(req(t), res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.code, 'convite_indisponivel');
  }
  assert.equal(consultasLimite, 0);
  assert.equal(fake.chamadas.length, 0);
});

test('método, origem, tipo e tamanho são barrados antes do banco', async () => {
  const casos: [any, number][] = [
    [{ ...req(TOKEN), method: 'GET' }, 405],
    [req(TOKEN, 'https://outro.site'), 403],
    [req(TOKEN, ORIGEM, { 'content-type': 'text/plain' }), 415],
    [req(TOKEN, ORIGEM, { 'content-length': '5000' }), 413],
    [fakeReq({ body: { token: TOKEN, extra: 1 }, headers: { origin: ORIGEM } }), 400],
    [fakeReq({ body: { token: 'a'.repeat(300) }, headers: { origin: ORIGEM } }), 413],
  ];
  for (const [r, status] of casos) {
    const res = fakeRes();
    await handler(r, res);
    assert.equal(res.statusCode, status);
  }
  assert.equal(consultasLimite, 0);
  assert.equal(fake.chamadas.length, 0);
});

test('limite estourado: 429; limitador fora do ar: 503', async () => {
  permitir = false;
  let res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 429);
  definirLimiteStoreParaTestes({ async consumir() { throw new Error('fora'); }, async zerar() {} });
  res = fakeRes();
  await handler(req(TOKEN), res);
  assert.equal(res.statusCode, 503);
  assert.equal(fake.chamadas.length, 0);
});

test('link sozinho, código errado e código de formato inválido não revelam o comprador', async () => {
  for (const codigo of [undefined, 12345678, null, 'abc', '1234567', '01234568']) {
    const res = fakeRes();
    await handler(fakeReq({ body: { token: TOKEN, codigo }, headers: { origin: ORIGEM } }), res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.convite, undefined);
    assert.equal(res.body.code, 'convite_indisponivel');
  }
  assert.equal(fake.chamadas.length, 1);
});

test('limite por convite é independente do IP e impede até a consulta à venda', async () => {
  const chaves: string[] = [];
  definirLimiteStoreParaTestes({
    async consumir(chave, limite) {
      chaves.push(chave);
      return { permitido: limite !== 5, tentativas: 6, retryAfter: 120 };
    }, async zerar() {},
  });
  for (const ip of ['192.0.2.1', '192.0.2.2']) {
    const res = fakeRes();
    await handler(req(TOKEN, ORIGEM, { 'x-real-ip': ip }), res);
    assert.equal(res.statusCode, 429);
    assert.equal(res.headers['retry-after'], '120');
  }
  assert.notEqual(chaves[0], chaves[2]);
  assert.equal(chaves[1], chaves[3]);
  assert.ok(!chaves.join('').includes(TOKEN));
  assert.equal(fake.chamadas.length, 0);
});

test('ambientes com chaves distintas não abrem o mesmo convite', async () => {
  const original = hashConvite(TOKEN, '01234567');
  process.env.COMPRA_CONVITE_SECRET = SEGREDO + 'preview';
  assert.notEqual(hashConvite(TOKEN, '01234567'), original);
  delete process.env.COMPRA_CONVITE_SECRET;
  assert.throws(() => hashConvite(TOKEN, '01234567'));
});
