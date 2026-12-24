import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';
import { gerarToken } from '../lib/server/convites.js';
import { pendenciasAreias } from '../lib/server/areias-obrigatorios.js';
import { resumoAviso } from '../lib/server/aviso-ficha.js';

const V1 = '44444444-4444-4444-4444-444444444444';
let rpcs: any[] = []; let recebe: any = true; let convite: any = null;
const fake = criarFake(() => ({ data: { id: V1 }, error: null }), (nome, args) => { rpcs.push({ nome, args }); return { data: nome === 'compra_abrir_convite' ? (convite ? [convite] : []) : recebe, error: null }; });
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: handler } = await import('../api/ficha-areias.js');

const TOKEN = gerarToken();
const completa: Record<string, string> = {
  token: TOKEN, codigo: '01234567', confirmacao: 'sim', unidade: '12', torre: 'B',
  'titular.nome': 'Paula Teste Lima', 'titular.estado': 'Solteira', 'titular.nacionalidade': 'Brasileira', 'titular.nascimento': '1985-03-05',
  'titular.rg': '12.345.678-9', 'titular.orgaoEmissor': 'SSP/BA', 'titular.cpf': '52998224725', 'titular.profissao': 'Médica',
  'titular.renda': '10.000,00', 'titular.logradouro': 'Rua A', 'titular.numero': '1', 'titular.bairro': 'Pontal', 'titular.cep': '45654-000',
  'titular.cidade': 'Ilhéus/BA', 'titular.whatsapp': '73988880001', 'titular.email': 'paula@example.com', r0c1: '1', r0c2: '50.000,00', r9c1: '1', r9c2: '550.000,00',
};
let avisos: any[] = [];
const fetchOriginal = globalThis.fetch;
beforeEach(() => {
  process.env.COMPRA_CONVITE_SECRET = SEGREDO; process.env.COMPRA_SESSION_SECRET = SEGREDO; process.env.COMPRA_LIMITE_IP_SECRET = SEGREDO;
  process.env.COMPRA_AVISO_URL = 'https://exemplo.test/webhook/ficha'; process.env.COMPRA_AVISO_TOKEN = 'segredo-aviso';
  rpcs = []; recebe = true; convite = null; avisos = []; fake.chamadas.length = 0;
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
  globalThis.fetch = (async (url: string, init: any) => { avisos.push({ url, init }); return { ok: true, status: 200 }; }) as any;
});
afterEach(() => { globalThis.fetch = fetchOriginal; });
const enviar = async (body: Record<string, string>) => {
  const res = fakeRes();
  await handler(fakeReq({ body, headers: { origin: 'https://compranaplanta.vercel.app' } }), res);
  return res;
};

test('falta dado principal: 400 com a lista, sem gravar e sem avisar', async () => {
  const { unidade: _u, 'titular.rg': _rg, ...semDois } = completa;
  const res = await enviar(semDois);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'dados_incompletos');
  assert.deepEqual(res.body.faltam, ['unidade', '1º proponente: RG']);
  assert.equal(rpcs.length, 0);
  assert.equal(avisos.length, 0);
});

test('casado(a) exige regime e dados do 2º proponente; sem pagamento também bloqueia', () => {
  const f = { ...completa, 'titular.estado': 'Casada' } as Record<string, string>;
  const faltam = pendenciasAreias(f);
  assert.ok(faltam.includes('1º proponente: regime de comunhão'));
  assert.ok(faltam.includes('2º proponente: CPF'));
  const { r0c2: _a, r9c2: _b, ...semPagamento } = completa;
  // Na assinatura os valores são obrigatórios; no envio do cliente, não (a equipe define pela Íris).
  assert.ok(pendenciasAreias(semPagamento).includes('condições de pagamento (a equipe define pela Íris)'));
  assert.deepEqual(pendenciasAreias(semPagamento, { semValores: true }), []);
  assert.ok(pendenciasAreias({ ...completa, 'titular.email': 'sem-arroba' }).includes('1º proponente: e-mail válido'));
  assert.deepEqual(pendenciasAreias(completa), []);
});

test('ficha completa: grava e avisa a equipe só com resumo, sem CPF, RG, renda ou endereço', async () => {
  const res = await enviar(completa);
  assert.equal(res.statusCode, 200);
  assert.equal(rpcs[0].nome, 'compra_receber_areias');
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].url, 'https://exemplo.test/webhook/ficha');
  assert.equal(avisos[0].init.headers['X-Compra-Aviso'], 'segredo-aviso');
  const corpo = JSON.parse(avisos[0].init.body);
  assert.equal(corpo.cliente, 'Paula');
  // Valores mandados pelo cliente são descartados: a parte 04 é da equipe.
  assert.equal(corpo.total, '');
  assert.match(corpo.texto, /Valores: defina com a Íris/);
  const gravada = rpcs[0].args.p_ficha;
  for (const k of ['r0c1', 'r0c2', 'r9c1', 'r9c2']) assert.equal(gravada[k], undefined, k);
  assert.equal(gravada['titular.nome'], 'Paula Teste Lima');
  assert.equal(corpo.painel, 'https://compranaplanta.vercel.app/areias-do-sul.html#painel-' + V1);
  const texto = JSON.stringify(corpo);
  for (const segredo of ['52998224725', '12.345.678', '10.000,00', 'Rua A', '45654', 'paula@example.com', '73988880001', 'Lima']) assert.ok(!texto.includes(segredo), segredo);
});

test('aviso fora do ar ou sem configuração não impede o recebimento', async () => {
  globalThis.fetch = (async () => { throw new Error('rede'); }) as any;
  assert.equal((await enviar(completa)).statusCode, 200);
  delete process.env.COMPRA_AVISO_URL;
  let chamou = false;
  globalThis.fetch = (async () => { chamou = true; return { ok: true }; }) as any;
  assert.equal((await enviar(completa)).statusCode, 200);
  assert.equal(chamou, false);
});

test('texto do aviso: unidade, 2º proponente e link do painel', () => {
  const r = resumoAviso({ ...completa, 'conjuge.nome': 'Carlos' }, V1, 'https://compranaplanta.vercel.app');
  assert.match(r.texto, /Paula · torre B, unidade 12 · com 2º proponente/);
  assert.match(r.texto, /Total da proposta: R\$ 600\.000,00/);
});

test('dado incoerente: 400 com os pontos, sem gravar e sem avisar', async () => {
  const res = await enviar({ ...completa, 'titular.cpf': '52998224700', 'titular.regime': 'Comunhão parcial de bens' });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'dados_incoerentes');
  assert.deepEqual(res.body.pontos.map((p: any) => p.campo), ['titular.cpf', 'titular.regime']);
  assert.equal(rpcs.length, 0);
  assert.equal(avisos.length, 0);
});

test('recusa do banco: diz se a ficha já chegou, se o link não vale ou se é outro motivo', async () => {
  recebe = false; convite = { expira_em: '2026-12-30T00:00:00Z', ja_enviado: true };
  assert.equal((await enviar(completa)).body.code, 'ja_recebida');
  convite = { expira_em: '2026-12-30T00:00:00Z', ja_enviado: false };
  assert.equal((await enviar(completa)).body.code, 'nao_recebida');
  convite = null;
  assert.equal((await enviar(completa)).body.code, 'convite_indisponivel');
  assert.equal(avisos.length, 0);
});

test('corrigir um campo e tentar de novo não gasta as tentativas do convite', async () => {
  const chaves: string[] = [];
  definirLimiteStoreParaTestes({ async consumir(c: string) { chaves.push(c); return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
  await enviar({ ...completa, 'titular.cpf': '11122233344' });
  await enviar({ ...completa, 'titular.whatsapp': '+55 (073) 3333-0001' });
  assert.ok(!chaves.some(c => c.startsWith('cnp:codigo:')));
  assert.equal((await enviar({ ...completa, 'titular.whatsapp': '+55 (073) 98888-0001' })).statusCode, 200);
  assert.equal(chaves.filter(c => c.startsWith('cnp:codigo:')).length, 1);
});
