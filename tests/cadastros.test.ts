import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { criarFake } from './fake-supabase.js';
import { fakeReq, fakeRes, SEGREDO } from './helpers.js';
import { COOKIE, createAdminSession, csrfDoCookie } from '../lib/server/session.js';
import { __definirParaTestes } from '../lib/server/supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';
import { filtroBusca, complementos } from '../lib/server/cadastros.js';
import { fichaInicial } from '../src/convite/tipos.js';
import handler from '../api/cadastros.js';

const contato = { name: 'Ana Teste', phone: '(73) 90000-0001', email: 'ana@example.com', cpf: 'privado', files: ['privado'] };
const fake = criarFake(({ tabela }) => ({ data: tabela === 'leads' ? [contato] : [
  { ...contato, origem: 'LOCATARIO', tipo: 'PF', profissao: 'Arquiteta' },
  { ...contato, origem: 'LOCADOR', tipo: 'PJ' }, { ...contato, origem: 'VENDEDOR' },
  { ...contato, origem: 'COMPRADOR', phone: '73900000002' },
], error: null }), () => ({ data: null, error: null }));
beforeEach(() => {
  process.env.COMPRA_SESSION_SECRET = SEGREDO;
  __definirParaTestes(fake);
  fake.chamadas.length = 0;
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
});
const post = (termo: string, admin = true, csrf = true) => {
  const t = createAdminSession();
  return fakeReq({ body: { termo }, headers: { cookie: admin ? COOKIE + '=' + t : '', origin: 'https://compranaplanta.vercel.app',
    'x-csrf-token': csrf ? csrfDoCookie(t) : '' } });
};
test('busca exige sessão, CSRF e termo sem curingas antes de consultar', async () => {
  for (const [req, status] of [[post('Ana', false), 401], [post('Ana', true, false), 403], [post('An%'), 400]] as const) {
    const res = fakeRes(); await handler(req, res); assert.equal(res.statusCode, status);
  }
  assert.equal(fake.chamadas.length, 0);
  for (const invalido of ['12','...','___','Ana*','ana,cpf','Ana%','Ana_']) assert.equal(filtroBusca(invalido), null);
  assert.ok(filtroBusca('João'));
});
test('homônimos ficam separados e telefone completo exclui outro contato e PJ', async () => {
  const r = fakeRes(); await handler(post('Ana'), r);
  assert.equal(r.body.resultados.length, 3);
  assert.ok(!JSON.stringify(r.body).includes('privado'));
  assert.equal(r.headers['cache-control'], 'no-store');
  const s = fakeRes(); await handler(post('+55 73 90000-0001'), s);
  assert.deepEqual(s.body.resultados.map((x:any) => x.origem), ['LOCATARIO', 'CRM']);
  assert.equal(s.body.resultados[0].profissao, undefined);
  assert.equal(s.body.resultados[0].whatsapp, 'Final 0001');
  assert.ok(!JSON.stringify(s.body).includes(contato.email));
  const req = post('Ana');
  req.body.referencia = s.body.resultados[0].referencia;
  const selecionada = fakeRes();
  await handler(req, selecionada);
  assert.equal(selecionada.body.cadastro.profissao, 'Arquiteta');
  req.body.referencia = 'outra';
  const alterada = fakeRes();
  await handler(req, alterada);
  assert.equal(alterada.statusCode, 409);
});
test('dados complementares só inicializam os cinco campos permitidos', () => {
  const inicio = { nome: 'Ana', whatsapp: '5573900000001', cpf: 'privado', renda: 'privado', ...complementos({ ...contato, nacionalidade: 'Brasileira' }) };
  const f = fichaInicial(inicio);
  assert.equal(f.titular.email, contato.email);
  assert.equal(f.titular.nacionalidade, 'Brasileira');
  assert.equal(f.titular.cpf, '');
  assert.equal(f.conjuge.nome, '');
  f.titular.nome = 'Ana corrigido';
  assert.equal(inicio.nome, 'Ana');
});
test('bloqueio do limitador não consulta cadastros', async () => {
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: false, tentativas: 32, retryAfter: 60 }; }, async zerar() {} });
  const r = fakeRes(); await handler(post('Ana'), r);
  assert.equal(r.statusCode, 429);
  assert.equal(fake.chamadas.length, 0);
});
