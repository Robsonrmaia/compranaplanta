import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';

const V1 = '44444444-4444-4444-4444-444444444444';
const DOC = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const TOKEN = 'assinatura-' + 'z'.repeat(40);
const IRIS = 'iris-' + 'x'.repeat(40);
const ficha: Record<string, string> = {
  confirmacao: 'sim', unidade: '12', 'titular.nome': 'Paula Teste Lima', 'titular.estado': 'Casada', 'titular.regime': 'Comunhão parcial de bens',
  'titular.nacionalidade': 'Brasileira', 'titular.nascimento': '1985-03-05', 'titular.rg': '123', 'titular.orgaoEmissor': 'SSP/BA',
  'titular.cpf': '52998224725', 'titular.profissao': 'Médica', 'titular.renda': '10.000,00', 'titular.logradouro': 'Rua A', 'titular.numero': '1',
  'titular.bairro': 'Pontal', 'titular.cep': '45654-000', 'titular.cidade': 'Ilhéus/BA', 'titular.whatsapp': '5573988880001', 'titular.email': 'Paula@Example.com',
  'conjuge.nome': 'Carlos Teste', 'conjuge.nascimento': '1980-01-01', 'conjuge.rg': '456', 'conjuge.orgaoEmissor': 'SSP/BA', 'conjuge.cpf': '11144477735',
  'conjuge.profissao': 'Engenheiro', 'conjuge.whatsapp': '73988880002', 'conjuge.email': 'carlos@example.com',
  r0c1: '1', r0c2: '50.000,00', data: '2026-12-20',
};

// Banco falso com uma venda: o update só vale se todos os eq() baterem (como a reserva otimista).
let linha: any; let relogio = 0;
const novaLinha = (extra: any = {}) => ({ id: V1, status: 'enviada', atualizado_em: 't0', enviada_em: '2026-12-20T12:00:00Z', unidade_rotulo: '12',
  eliminacao_iniciada_em: null, dados_removidos_em: null, dados: { areias: { ...ficha } }, ...extra });
const fake = criarFake(({ tabela, ops }) => {
  if (tabela !== 'compra_vendas') return { data: null, error: { message: 'inesperado' } };
  const contem = (a: any, b: any): boolean => Array.isArray(b) ? Array.isArray(a) && b.every(x => a.includes(x))
    : b && typeof b === 'object' ? !!a && Object.entries(b).every(([k, x]) => contem(a[k], x)) : a === b;
  const bate = !!linha && ops.filter(o => o.op === 'eq').every(o => linha[o.args[0]] === o.args[1])
    && ops.filter(o => o.op === 'contains').every(o => contem(linha[o.args[0]], o.args[1]))
    && ops.filter(o => o.op === 'is').every(o => linha[o.args[0]] === o.args[1]);
  const upd = ops.find(o => o.op === 'update');
  if (upd) {
    if (!bate) return { data: null, error: null };
    Object.assign(linha, structuredClone(upd.args[0]), { atualizado_em: 't' + (++relogio) });
    return { data: { id: V1 }, error: null };
  }
  return { data: bate ? structuredClone(linha) : null, error: null };
}, () => ({ data: null, error: null }));
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const lib = await import('../lib/server/assinatura.js');
const { default: retorno } = await import('../api/assinatura.js');
const { default: iris } = await import('../api/iris.js');

let envios: any[] = []; let respostaN8n = { ok: true, status: 200 };
const fetchOriginal = globalThis.fetch;
beforeEach(() => {
  // Na Vercel os testes rodam com as variáveis reais: cada teste liga só o que usa.
  for (const k of ['COMPRA_AVISO_URL', 'COMPRA_AVISO_TOKEN', 'COMPRA_CLICKSIGN_HMAC']) delete process.env[k];
  linha = novaLinha(); envios = []; respostaN8n = { ok: true, status: 200 };
  process.env.COMPRA_ASSINATURA_URL = 'https://n8n.exemplo.test/webhook/compra-proposta-clicksign-v1';
  process.env.COMPRA_ASSINATURA_TOKEN = TOKEN; process.env.COMPRA_IRIS_TOKEN = IRIS;
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
  globalThis.fetch = (async (url: string, init: any) => { envios.push({ url, init, corpo: JSON.parse(init.body) }); return respostaN8n; }) as any;
});
afterEach(() => { globalThis.fetch = fetchOriginal; });
const req = () => fakeReq({ body: {} });
const voltar = async (body: any, chave = TOKEN) => {
  const res = fakeRes();
  await retorno(fakeReq({ body, headers: { 'x-compra-assinatura': chave } }), res);
  return res;
};

test('prévia: quem assina, sem CPF, e o que impede', async () => {
  const p: any = await lib.previaAssinatura(V1);
  assert.equal(p.podeEnviar, true);
  assert.deepEqual(p.signatarios.map((s: any) => [s.nome, s.papel, s.celular]), [['Paula Teste Lima', '1º proponente', 'Final 0001'], ['Carlos Teste', '2º proponente', 'Final 0002']]);
  assert.ok(!JSON.stringify(p).includes('52998224725') && !JSON.stringify(p).includes('529.982'));
  linha = novaLinha({ dados: { areias: { ...ficha, 'conjuge.email': '' } } });
  const q: any = await lib.previaAssinatura(V1);
  assert.equal(q.podeEnviar, false);
  assert.deepEqual(q.problemas, ['Falta 2º proponente: e-mail']);
});

test('sem configuração: não reserva nem envia', async () => {
  delete process.env.COMPRA_ASSINATURA_URL;
  const r = await lib.aprovarAssinatura(V1, 'painel', req());
  assert.equal(r.status, 503);
  assert.equal(linha.status, 'enviada');
  assert.equal(envios.length, 0);
});

test('aprovação: reserva, gera o PDF no servidor e chama o n8n uma vez só', async () => {
  const r = await lib.aprovarAssinatura(V1, 'gisele', req());
  assert.equal(r.status, 202);
  assert.equal(linha.status, 'em_analise');
  assert.equal(linha.dados.assinatura.estado, 'enviando');
  assert.equal(linha.dados.assinatura.aprovadaPor, 'gisele');
  assert.ok(linha.dados.areias, 'a ficha continua gravada');
  assert.equal(envios.length, 1);
  const e = envios[0];
  assert.equal(e.init.headers['X-Compra-Assinatura'], TOKEN);
  assert.equal(e.corpo.retorno, 'https://compranaplanta.vercel.app/api/assinatura');
  assert.equal(e.corpo.tentativa, linha.dados.assinatura.tentativa);
  assert.ok(Buffer.from(e.corpo.documento.base64, 'base64').toString('latin1').startsWith('%PDF'));
  assert.deepEqual(e.corpo.signatarios.map((s: any) => [s.cpf, s.celular, s.email]),
    [['529.982.247-25', '73988880001', 'paula@example.com'], ['111.444.777-35', '73988880002', 'carlos@example.com']]);
  const de_novo = await lib.aprovarAssinatura(V1, 'gisele', req());
  assert.equal(de_novo.status, 409);
  assert.equal(envios.length, 1);
});

test('n8n recusa: marca falha sem documento e deixa aprovar de novo, com nova tentativa', async () => {
  respostaN8n = { ok: false, status: 500 };
  const r = await lib.aprovarAssinatura(V1, 'painel', req());
  assert.equal(r.status, 502);
  assert.equal(linha.dados.assinatura.estado, 'falhou');
  const primeira = linha.dados.assinatura.tentativa;
  respostaN8n = { ok: true, status: 200 };
  assert.equal((await lib.aprovarAssinatura(V1, 'painel', req())).status, 202);
  assert.notEqual(linha.dados.assinatura.tentativa, primeira);
  // o retorno da tentativa antiga não vale mais
  assert.equal((await voltar({ vendaId: V1, tentativa: primeira, etapa: 'iniciada' })).statusCode, 409);
});

test('retornos do n8n: chave, ordem e documento', async () => {
  await lib.aprovarAssinatura(V1, 'painel', req());
  const t = linha.dados.assinatura.tentativa;
  assert.equal((await voltar({ vendaId: V1, tentativa: t, etapa: 'iniciada' }, 'errada-' + 'y'.repeat(40))).statusCode, 401);
  assert.equal((await voltar({ vendaId: V1, tentativa: t, etapa: 'enviada' })).statusCode, 409, 'fora de ordem');
  assert.equal((await voltar({ vendaId: V1, tentativa: t, etapa: 'iniciada' })).body.seguir, true);
  const repetida = await voltar({ vendaId: V1, tentativa: t, etapa: 'iniciada' });
  assert.deepEqual([repetida.statusCode, repetida.body.seguir], [409, false], 'a segunda confirmação de início nunca autoriza outro documento');
  assert.equal((await voltar({ vendaId: V1, tentativa: t, etapa: 'documento', documento: DOC })).statusCode, 200);
  assert.equal(linha.dados.assinatura.documento, DOC);
  assert.equal((await voltar({ vendaId: V1, tentativa: t, etapa: 'enviada' })).statusCode, 200);
  assert.equal(linha.dados.assinatura.estado, 'enviada');
  const r = await lib.aprovarAssinatura(V1, 'painel', req());
  assert.equal(r.status, 409);
  assert.match(String(r.corpo.error), /já foi enviada/);
});

test('falha depois de criar o documento: não libera novo envio', async () => {
  await lib.aprovarAssinatura(V1, 'painel', req());
  const t = linha.dados.assinatura.tentativa;
  await voltar({ vendaId: V1, tentativa: t, etapa: 'iniciada' });
  await voltar({ vendaId: V1, tentativa: t, etapa: 'falhou', erro: 'CLICKSIGN', documento: DOC });
  assert.equal(linha.dados.assinatura.documento, DOC);
  const r = await lib.aprovarAssinatura(V1, 'painel', req());
  assert.equal(r.status, 409);
  assert.match(String(r.corpo.error), /Confira no ClickSign/);
});

test('sem retorno em 10 minutos: o início atrasado é recusado e a Gisele pode aprovar de novo', async () => {
  await lib.aprovarAssinatura(V1, 'painel', req());
  const t = linha.dados.assinatura.tentativa;
  linha.dados.assinatura.atualizadaEm = new Date(Date.now() - 11 * 60 * 1000).toISOString();
  assert.equal(lib.situacaoAssinatura(linha.dados.assinatura)?.parada, true);
  assert.equal((await voltar({ vendaId: V1, tentativa: t, etapa: 'iniciada' })).body.motivo, 'expirada');
  assert.equal((await lib.aprovarAssinatura(V1, 'painel', req())).status, 202);
});

test('Íris: prévia livre, aprovação só com a confirmação da Gisele ou do Robson', async () => {
  const chamar = async (body: any) => { const res = fakeRes(); await iris(fakeReq({ body, headers: { authorization: 'Bearer ' + IRIS } }), res); return res; };
  const p = await chamar({ action: 'previa_assinatura', vendaId: V1 });
  assert.equal(p.statusCode, 200);
  assert.equal(p.body.podeEnviar, true);
  assert.match(p.body.painel, /#painel-/);
  assert.equal((await chamar({ action: 'aprovar_assinatura', vendaId: V1 })).statusCode, 400);
  assert.equal(envios.length, 0);
  // Sem a versão da prévia, ou com a de uma prévia antiga, não envia.
  assert.equal((await chamar({ action: 'aprovar_assinatura', vendaId: V1, confirmadoPor: 'gisele' })).body.code, 'sem_previa');
  assert.equal((await chamar({ action: 'aprovar_assinatura', vendaId: V1, versao: 'antiga', confirmadoPor: 'gisele' })).body.code, 'venda_mudou');
  assert.equal(envios.length, 0);
  const ok = await chamar({ action: 'aprovar_assinatura', vendaId: V1, versao: p.body.versao, confirmadoPor: 'gisele' });
  assert.equal(ok.statusCode, 202);
  assert.equal(linha.dados.assinatura.aprovadaPor, 'gisele');
  assert.equal(envios[0].corpo.retorno, 'https://compranaplanta.vercel.app/api/assinatura');
});

test('falha sem a chave do documento depois de começar: só libera com a conferência no ClickSign', async () => {
  await lib.aprovarAssinatura(V1, 'painel', req());
  const t = linha.dados.assinatura.tentativa;
  await voltar({ vendaId: V1, tentativa: t, etapa: 'iniciada' });
  await voltar({ vendaId: V1, tentativa: t, etapa: 'falhou', erro: 'CLICKSIGN' });
  assert.equal(linha.dados.assinatura.falhouEm, 'iniciada');
  assert.equal(lib.situacaoAssinatura(linha.dados.assinatura)?.conferir, true);
  const r = await lib.aprovarAssinatura(V1, 'painel', req());
  assert.equal(r.status, 409);
  assert.equal(envios.length, 1);
  assert.equal((await lib.liberarAssinatura(V1)).status, 200);
  assert.equal(lib.situacaoAssinatura(linha.dados.assinatura)?.liberada, true);
  assert.equal((await lib.aprovarAssinatura(V1, 'painel', req())).status, 202);
  assert.equal(envios.length, 2);
  assert.equal(linha.dados.assinatura.liberadaEm, undefined, 'a nova tentativa começa limpa');
  // enviada não se libera
  const t2 = linha.dados.assinatura.tentativa;
  await voltar({ vendaId: V1, tentativa: t2, etapa: 'iniciada' });
  await voltar({ vendaId: V1, tentativa: t2, etapa: 'enviada' });
  assert.equal((await lib.liberarAssinatura(V1)).status, 409);
});

// ---------------------------------------------------------------- valores definidos pela equipe (Íris)
const chamarIris = async (body: any) => { const res = fakeRes(); await iris(fakeReq({ body, headers: { authorization: 'Bearer ' + IRIS } }), res); return res; };
const PLANO = JSON.stringify([[0, 1, '20.000,00', '2027-01-10'], [5, 24, '2.500,00', '2027-02-10']]);

test('ficha sem valores: prévia aponta as condições de pagamento e não deixa enviar', async () => {
  const { r0c1: _a, r0c2: _b, ...semValores } = ficha;
  linha = novaLinha({ dados: { areias: semValores } });
  const p = await lib.previaAssinatura(V1);
  assert.equal(p.podeEnviar, false);
  assert.ok(p.problemas.some((x: string) => /condições de pagamento/.test(x)));
});

test('conferir valores: devolve o resumo com o total e não grava nada', async () => {
  const { r0c1: _a, r0c2: _b, ...semValores } = ficha;
  linha = novaLinha({ dados: { areias: semValores } });
  const res = await chamarIris({ action: 'conferir_valores', vendaId: V1, plano: PLANO, dia: 'Dia 10', obs: 'Sujeita à aprovação.' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.gravado, false);
  assert.equal(res.body.total.replace(/\s/g, ' '), 'R$ 80.000,00');
  assert.deepEqual(res.body.linhas.map((l: any) => l.parcela), ['Ato', 'Mensal 1']);
  assert.equal(linha.dados.valores, undefined);
  assert.equal(linha.atualizado_em, 't0');
});

test('definir valores exige quem confirmou; grava em dados.valores sem mexer na ficha do cliente; prévia passa a usar', async () => {
  const { r0c1: _a, r0c2: _b, ...semValores } = ficha;
  linha = novaLinha({ dados: { areias: semValores } });
  const sem = await chamarIris({ action: 'definir_valores', vendaId: V1, plano: PLANO });
  assert.equal(sem.statusCode, 400);
  assert.equal(linha.dados.valores, undefined);
  const com = await chamarIris({ action: 'definir_valores', vendaId: V1, plano: PLANO, dia: 'Dia 10', versao: linha.atualizado_em, confirmadoPor: 'gisele' });
  assert.equal(com.statusCode, 200);
  assert.equal(com.body.gravado, true);
  assert.deepEqual(linha.dados.areias, semValores);
  assert.equal(linha.dados.valores.definidosPor, 'gisele');
  assert.equal(linha.dados.valores.campos.r5c1, '24');
  assert.equal(linha.dados.valores.campos.dia, 'Dia 10');
  const p = await lib.previaAssinatura(V1);
  assert.deepEqual(p.problemas, []);
  assert.equal(p.podeEnviar, true);
  // A ficha resumida para a Íris mostra o total e que os valores foram definidos.
  const f = await chamarIris({ action: 'previa_assinatura', vendaId: V1 });
  assert.equal(f.body.podeEnviar, true);
});

test('valores inválidos ou incoerentes: 400 com o motivo, sem gravar', async () => {
  const casos: [string, RegExp][] = [
    ['[]', /de 1 a 12/],
    ['[[0,2,"1.000,00","2027-01-10"]]', /Quantidade inválida em Ato/],
    ['[[5,24,"2500","2027-02-10"],[5,1,"1,00","2027-03-10"]]', /repetido/],
    ['[[5,24,"abc","2027-02-10"]]', /Valor inválido em Mensal 1/],
    ['[[5,24,"2.500,00","10/02/2027"]]', /vencimento inválido/],
    ['[[0,1,"20.000,00","2026-12-01"]]', /anterior à data da proposta/],
  ];
  for (const [plano, erro] of casos) {
    const res = await chamarIris({ action: 'conferir_valores', vendaId: V1, plano });
    assert.equal(res.statusCode, 400, plano);
    assert.match(res.body.error, erro, plano);
  }
  const dia = await chamarIris({ action: 'conferir_valores', vendaId: V1, plano: PLANO, dia: 'Dia 07' });
  assert.equal(dia.statusCode, 400);
  assert.equal(linha.dados.valores, undefined);
});

test('com a assinatura em andamento, os valores não mudam', async () => {
  linha = novaLinha({ status: 'em_analise', dados: { areias: { ...ficha }, assinatura: { estado: 'enviada', tentativa: 'x', documento: DOC, aprovadaPor: 'gisele', aprovadaEm: '2026-12-20T13:00:00Z', atualizadaEm: '2026-12-20T13:05:00Z' } } });
  const res = await chamarIris({ action: 'definir_valores', vendaId: V1, plano: PLANO, confirmadoPor: 'robson' });
  assert.equal(res.statusCode, 409);
  assert.equal(linha.dados.valores, undefined);
});

const valores = (body: any) => chamarIris({ action: 'conferir_valores', vendaId: V1, ...body });
const gravarValores = (body: any) => chamarIris({ action: 'definir_valores', vendaId: V1, versao: linha.atualizado_em, confirmadoPor: 'robson', ...body });

test('mudar uma parcela mantém as outras; trocar tudo mostra o que sai', async () => {
  await gravarValores({ plano: '[[0,1,"20.000,00","2027-01-10"],[5,24,"2.500,00","2027-02-10"]]', dia: 'Dia 10', obs: 'Combinado' });
  const antes = structuredClone(linha.dados.valores.campos);
  const c = await valores({ plano: '[[0,1,"25.000,00","2027-01-15"]]', manter: true });
  assert.deepEqual(c.body.mudancas, [{ item: 'Ato', antes: '1 x R$ 20.000,00, 1º vencimento 10/01/2027', depois: '1 x R$ 25.000,00, 1º vencimento 15/01/2027' }]);
  assert.equal(c.body.linhas.length, 2);
  await gravarValores({ plano: '[[0,1,"25.000,00","2027-01-15"]]', manter: true });
  assert.deepEqual(linha.dados.valores.campos, { ...antes, r0c2: '25.000,00', r0c4: '2027-01-15' });
  const troca = await valores({ plano: '[[0,1,"25.000,00","2027-01-15"]]' });
  assert.deepEqual(troca.body.mudancas.map((m: any) => [m.item, m.depois]), [['Mensal 1', 'REMOVIDO'], ['Dia de vencimento', 'REMOVIDO'], ['Observações', 'REMOVIDO']]);
  await gravarValores({ manter: true, remover: '[5]', obs: '' });
  assert.deepEqual(linha.dados.valores.campos, { r0c1: '1', r0c2: '25.000,00', r0c4: '2027-01-15', dia: 'Dia 10' });
  assert.equal((await valores({ manter: true, remover: '[0]' })).statusCode, 400);
  assert.equal((await valores({ manter: true, remover: '[99]' })).statusCode, 400);
});

test('financiamento sem data: aceito e mostrado como sem data definida; mensal sem data não', async () => {
  const r = await valores({ plano: '[[0,1,"20.000,00","2027-01-10"],[11,1,"413.000,00",""]]' });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.linhas[1].vencimento, 'sem data definida');
  assert.equal(r.body.total, 'R$\u00a0433.000,00');
  await gravarValores({ plano: '[[0,1,"20.000,00","2027-01-10"],[11,1,"413.000,00",null]]' });
  assert.equal(linha.dados.valores.campos.r11c4, undefined);
  assert.equal(((await lib.previaAssinatura(V1)) as any).podeEnviar, true);
  assert.match((await valores({ plano: '[[5,24,"2.500,00",""]]' })).body.error, /vencimento inválido em Mensal 1/);
});

test('observação que não cabe ou com símbolo é recusada antes de gravar, com o motivo', async () => {
  const plano = '[[0,1,"20.000,00","2027-01-10"]]';
  assert.match((await valores({ plano, obs: 'palavra '.repeat(120) })).body.error, /observações: o texto não cabe/);
  assert.match((await gravarValores({ plano, obs: 'Tudo certo ✅' })).body.error, /observações: tem um símbolo/);
  assert.equal(linha.dados.valores, undefined);
});

test('gravar valores só com a versão conferida', async () => {
  const plano = '[[0,1,"20.000,00","2027-01-10"]]';
  assert.equal((await gravarValores({ plano, versao: 'velha' })).body.code, 'venda_mudou');
  assert.equal((await gravarValores({ plano, versao: undefined })).body.code, 'venda_mudou');
  assert.equal(linha.dados.valores, undefined);
});

test('prévia mostra valores, o que está em branco e contatos repetidos; celular com zero no DDD segue certo', async () => {
  linha.dados.areias = { ...ficha, 'titular.whatsapp': '(073) 98888-0001', 'conjuge.whatsapp': '73 98888-0001' };
  const p: any = await lib.previaAssinatura(V1);
  assert.equal(p.valores.total, 'R$\u00a050.000,00');
  assert.deepEqual(p.emBranco.slice(0, 3), ['torre', 'gerente', 'corretor']);
  assert.match(p.opcionaisEmBranco[0], /1º proponente: escolaridade/);
  assert.match(p.avisos[0], /mesmo celular/);
  assert.equal(p.versao, linha.atualizado_em);
  await lib.aprovarAssinatura(V1, 'painel', req(), p.versao);
  assert.equal(envios[0].corpo.signatarios[0].celular, '73988880001');
});

test('celular fixo, nome sem sobrenome e ano errado da proposta impedem o envio', async () => {
  for (const [k, v, erro] of [['titular.whatsapp', '7333310000', /9 na frente/], ['titular.nome', 'Paula', /sobrenome/], ['data', '0026-12-20', /confira o ano/]] as const) {
    linha = novaLinha({ dados: { areias: { ...ficha, [k]: v } } });
    const p: any = await lib.previaAssinatura(V1);
    assert.equal(p.podeEnviar, false, k);
    assert.match(p.problemas.join(), erro);
  }
});

// ---- aviso direto do ClickSign
const { default: clicksign } = await import('../api/clicksign.js');
const { createHmac } = await import('node:crypto');
const HMAC = 'segredo-hmac-de-teste-123456';
const avisar = async (evento: string, { doc = DOC, segredo = HMAC, corpo = undefined as string | undefined, adulterar = '', assinantes = 2 } = {}) => {
  process.env.COMPRA_CLICKSIGN_HMAC ??= HMAC;
  process.env.COMPRA_AVISO_URL = 'https://n8n.exemplo.test/webhook/aviso'; process.env.COMPRA_AVISO_TOKEN = 'aviso-' + 'a'.repeat(40);
  const texto = corpo ?? JSON.stringify({ event: { name: evento, occurred_at: '2026-12-24T09:00:00-03:00' }, document: { key: doc, signers: Array.from({ length: assinantes }, () => ({ name: 'Paula Teste Lima' })) } }, null, 1);
  const fluxo: any = (async function* () { yield Buffer.from(texto.slice(0, 20)); yield Buffer.from(texto.slice(20) + adulterar); })();
  fluxo.method = 'POST'; fluxo.headers = { host: 'compranaplanta.vercel.app', 'x-forwarded-proto': 'https', 'content-hmac': 'sha256=' + createHmac('sha256', segredo).update(texto).digest('hex') };
  const res = fakeRes(); await clicksign(fluxo, res); return res;
};
const enviada = (extra: any = {}) => novaLinha({ status: 'em_analise', cliente_nome: 'Paula Lima', dados: { areias: { ...ficha }, assinatura:
  { estado: 'enviada', tentativa: V1, aprovadaPor: 'gisele', aprovadaEm: '2026-12-20T12:00:00Z', atualizadaEm: '2026-12-20T12:00:00Z', documento: DOC, ...extra } } });

test('ClickSign: última assinatura marca assinada, avisa uma vez e não expõe dados', async () => {
  linha = enviada();
  assert.equal((await avisar('auto_close')).statusCode, 200);
  assert.equal(linha.dados.assinatura.estado, 'assinada');
  assert.equal(envios.length, 1);
  assert.equal(envios[0].corpo.tipo, 'assinatura');
  assert.match(envios[0].corpo.texto, /assinada por todos[^]*Paula · unidade 12/);
  assert.ok(!/Teste Lima|529|98888/.test(JSON.stringify(envios[0].corpo)));
  assert.equal((await avisar('auto_close')).statusCode, 200);
  await avisar('close');
  assert.equal(envios.length, 1, 'repetição e eventos depois da assinatura não avisam');
  assert.equal(linha.dados.assinatura.estado, 'assinada');
});

test('ClickSign: HMAC errado, corpo adulterado ou sem segredo não mudam nada', async () => {
  linha = enviada();
  assert.equal((await avisar('auto_close', { segredo: 'outro-segredo-qualquer-1' })).statusCode, 401);
  assert.equal((await avisar('auto_close', { adulterar: ' ' })).statusCode, 401);
  process.env.COMPRA_CLICKSIGN_HMAC = '';
  assert.equal((await avisar('auto_close')).statusCode, 503);
  delete process.env.COMPRA_CLICKSIGN_HMAC;
  assert.equal(linha.dados.assinatura.estado, 'enviada');
  assert.equal(envios.length, 0);
});

test('ClickSign: documento de outro sistema, evento sem uso e corpo estranho são ignorados', async () => {
  linha = enviada();
  for (const r of [await avisar('auto_close', { doc: 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee' }), await avisar('add_signer'), await avisar('x', { corpo: '[]' })]) assert.deepEqual([r.statusCode, r.body.ignorado], [200, true]);
  assert.equal((await avisar('x', { corpo: '{' })).statusCode, 400);
  assert.equal(linha.dados.assinatura.estado, 'enviada');
  assert.equal(envios.length, 0);
});

test('ClickSign: prazo vencido não vira assinada; dá para liberar novo envio', async () => {
  linha = enviada();
  assert.equal((await avisar('deadline')).statusCode, 200);
  assert.equal(linha.dados.assinatura.estado, 'enviada');
  const s: any = lib.situacaoAssinatura(linha.dados.assinatura);
  assert.deepEqual([s.ocorrencia, s.conferir], ['deadline', true]);
  assert.match(envios[0].corpo.texto, /pode faltar alguém/);
  assert.equal((await lib.aprovarAssinatura(V1, 'painel', req())).status, 409);
  assert.equal((await lib.liberarAssinatura(V1)).status, 200);
  assert.equal((await lib.aprovarAssinatura(V1, 'painel', req())).status, 202);
});

test('ClickSign: recusa avisa, mas não libera novo envio enquanto o documento existe', async () => {
  linha = enviada();
  await avisar('refusal');
  assert.match(envios[0].corpo.texto, /recusou/);
  assert.equal((await lib.liberarAssinatura(V1)).status, 409);
  await avisar('cancel');
  assert.equal(envios.length, 2);
  assert.equal((await lib.liberarAssinatura(V1)).status, 200);
});

test('ClickSign: se o aviso à equipe falhar, pede para repetir e avisa na próxima', async () => {
  linha = enviada(); respostaN8n = { ok: false, status: 500 };
  assert.equal((await avisar('auto_close')).statusCode, 503);
  assert.equal(linha.dados.assinatura.estado, 'assinada');
  respostaN8n = { ok: true, status: 200 };
  assert.equal((await avisar('auto_close')).statusCode, 200);
  assert.equal(envios.length, 2);
  assert.equal((await avisar('auto_close')).body.ignorado, true);
});

test('ClickSign antes do último retorno do n8n: continua assinada', async () => {
  linha = enviada({ estado: 'documento' });
  await avisar('auto_close');
  assert.equal((await voltar({ vendaId: V1, tentativa: V1, etapa: 'enviada' })).statusCode, 200);
  assert.equal(linha.dados.assinatura.estado, 'assinada');
});

test('falha no meio do envio avisa a equipe uma vez; aviso com defeito não muda a resposta ao n8n', async () => {
  linha = enviada({ estado: 'documento' });
  process.env.COMPRA_AVISO_URL = 'https://n8n.exemplo.test/webhook/aviso'; process.env.COMPRA_AVISO_TOKEN = 'aviso-' + 'a'.repeat(40);
  respostaN8n = { ok: false, status: 500 };
  assert.equal((await voltar({ vendaId: V1, tentativa: V1, etapa: 'falhou', erro: 'CLICKSIGN' })).statusCode, 200);
  assert.equal(linha.dados.assinatura.estado, 'falhou');
  assert.match(envios[0].corpo.texto, /parou no meio/);
  await voltar({ vendaId: V1, tentativa: V1, etapa: 'falhou', erro: 'CLICKSIGN' });
  assert.equal(envios.length, 1);
});

test('ClickSign: recusa repetida depois do cancelamento não prende a venda', async () => {
  linha = enviada(); respostaN8n = { ok: false, status: 500 };
  assert.equal((await avisar('refusal')).statusCode, 503);
  respostaN8n = { ok: true, status: 200 };
  await avisar('cancel');
  assert.equal((await avisar('refusal')).statusCode, 200);
  assert.equal(linha.dados.assinatura.ocorrencia.tipo, 'cancel');
  assert.match(String((await lib.aprovarAssinatura(V1, 'painel', req())).corpo.error), /encerrado no ClickSign/);
  assert.equal((await lib.liberarAssinatura(V1)).status, 200);
});

test('ClickSign: documento antigo assinado depois de um novo envio avisa uma vez e não muda o atual', async () => {
  linha = enviada(); await avisar('deadline'); await lib.liberarAssinatura(V1); await lib.aprovarAssinatura(V1, 'painel', req());
  assert.deepEqual(linha.dados.assinatura.anteriores, [DOC]);
  envios = [];
  assert.equal((await avisar('auto_close')).statusCode, 200);
  assert.equal(linha.dados.assinatura.estado, 'enviando');
  assert.match(envios[0].corpo.texto, /ANTERIOR/);
  assert.equal((await avisar('auto_close')).body.ignorado, true);
  assert.equal(envios.length, 1);
});

test('ClickSign: documento com signatário faltando não vira assinada', async () => {
  linha = enviada({ estado: 'falhou', falhouEm: 'documento' });
  await avisar('auto_close', { assinantes: 1 });
  assert.equal(linha.dados.assinatura.estado, 'falhou');
  assert.match(envios[0].corpo.texto, /pode faltar alguém/);
});

test('assinada depois de liberar: sem botão de novo envio e com a mensagem certa', async () => {
  linha = enviada({ liberadaEm: '2026-12-21T12:00:00Z', estado: 'falhou', falhouEm: 'documento' });
  await avisar('auto_close');
  assert.equal((lib.situacaoAssinatura(linha.dados.assinatura) as any).liberada, false);
  assert.match(String((await lib.aprovarAssinatura(V1, 'painel', req())).corpo.error), /já foi assinada/);
});

test('ClickSign: lista de signatários vazia não impede marcar assinada', async () => {
  linha = enviada();
  await avisar('auto_close', { assinantes: 0 });
  assert.equal(linha.dados.assinatura.estado, 'assinada');
});

test('ClickSign: a marca de aviso de um envio não silencia o documento seguinte', async () => {
  const DOC2 = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  linha = enviada({ documento: DOC2, anteriores: [DOC], avisados: ['cancel:' + DOC] });
  assert.equal((await avisar('cancel', { doc: DOC2 })).body.ignorado, undefined);
  assert.equal(linha.dados.assinatura.ocorrencia.tipo, 'cancel');
  assert.equal(envios.length, 1);
  assert.equal((await lib.liberarAssinatura(V1)).status, 200);
});
