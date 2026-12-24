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
const { lerFicha, outraUnidade } = await import('../lib/server/ficha-equipe.js');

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
const completar = (f: any, por: any = 'robson', extra: any = {}) => chamar('completar_ficha', f, { confirmadoPor: por, versao: 't1', ...extra });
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
  assert.match(longo.body.pontos.join(), /^torre: o texto não cabe/);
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
    { ficha: { hora: 'Manhã|Tarde', meio: 'Celular|E-mail', data: '2026-12-22', local: 'Ilhéus' }, naoLidos: [] });
});

test('endereço e telefone dos campos "especificar" não voltam na resposta', async () => {
  const r = await conferir({ extradestino: 'Rua Sigilosa, 99', extrameio: '73 97777-1234' });
  assert.equal(r.statusCode, 200);
  assert.ok(!/Sigilosa|97777/.test(JSON.stringify(r.body)));
});

test('contato novo aparece mascarado e 2º proponente novo gera aviso', async () => {
  const seg = { 'conjuge.nome': 'Pedro Teste Lima', 'conjuge.nascimento': '05/06/1979', 'conjuge.rg': '98.765', 'conjuge.orgaoEmissor': 'SSP/BA', 'conjuge.cpf': '111.444.777-35',
    'conjuge.profissao': 'Contador', 'conjuge.whatsapp': '(73) 98888-0002', 'conjuge.email': 'pedro@exemplo.com' };
  const r = await conferir(seg), t = JSON.stringify(r.body);
  assert.match(r.body.avisos[0], /2º proponente, que também vai assinar/);
  for (const x of ['Pedro Teste Lima', 'final 35', 'final 0002', 'p…@exemplo.com']) assert.ok(t.includes(x), x);
  for (const x of ['111.444', '98888', 'pedro@', '98.765', 'Contador']) assert.ok(!t.includes(x), x);
  Object.assign(venda.dados.areias, seg, { 'conjuge.nascimento': '1979-06-05' });
  const fora = await completar(Object.fromEntries(['nome', 'cpf', 'rg', 'nascimento', 'whatsapp', 'email'].map(c => ['conjuge.' + c, ''])));
  assert.equal(fora.statusCode, 200);
  assert.ok(!Object.keys(gravou.dados.areias).some(k => k.startsWith('conjuge.')));
  assert.equal(gravou.dados.ajustes[0].antes['conjuge.profissao'], 'Contador');
});

test('a equipe corrige o que ela mesma preencheu na ficha do cliente', async () => {
  venda.dados.areias = { ...base, confirmacao: 'sim' };
  await completar({ hora: 'Manhã' });
  assert.deepEqual(gravou.dados.camposEquipe, ['hora']);
  venda.dados = gravou.dados;
  assert.equal((await completar({ hora: 'Tarde' })).statusCode, 200);
  assert.equal(gravou.dados.areias.hora, 'Tarde');
  assert.equal((await completar({ 'titular.rg': '1' })).body.code, 'declarado_pelo_cliente');
});

test('o sim só vale para a versão conferida, e venda cancelada não muda', async () => {
  const versao = (await conferir(PARTE3)).body.versao;
  assert.equal(versao, 't1');
  venda.atualizado_em = 't2';
  assert.equal((await completar(PARTE3, 'robson', { versao })).body.code, 'venda_mudou');
  assert.equal((await completar(PARTE3, 'robson', { versao: undefined })).body.code, 'venda_mudou');
  venda.atualizado_em = 't1'; venda.status = 'cancelada'; venda.dados.assinatura = { estado: 'falhou', falhouEm: 'enviando' };
  assert.equal((await completar(PARTE3)).body.code, 'nao_pode_completar');
  assert.equal(gravou, null);
});

test('print de ficha já gravada: usa só o que falta', async () => {
  const lido = { ...base, 'titular.rg': '00.000', ...PARTE3, meio: 'WhatsApp' } as any; delete lido.unidade;
  const r = await chamar('completar_ficha', lido, { confirmadoPor: 'robson', versao: 't1', soEmBranco: true });
  assert.equal(r.statusCode, 200);
  assert.deepEqual((gravou as any).dados.ajustes[0].campos, ['hora', 'destino']);
  assert.equal((gravou as any).dados.areias['titular.rg'], base['titular.rg']);
  assert.deepEqual((await chamar('conferir_complemento', lido, { soEmBranco: true })).body.naoLidos, ['melhor meio de contato']);
  assert.equal((await chamar('conferir_complemento', { ...lido, 'titular.nome': 'Maria Souza' }, { soEmBranco: true })).body.code, 'cliente_diferente');
});

test('no registro pelo print, opção mal lida não barra o resto e texto que não cabe é apontado', async () => {
  venda.status = 'aguardando_cliente'; venda.dados = {};
  const { unidade: _u, ...f } = base;
  const r = await chamar('conferir_ficha', { ...f, hora: 'Manhã e Tarde', meio: 'WhatsApp', data: '22/12/26' });
  assert.equal(r.body.pronta, true);
  assert.deepEqual(r.body.naoLidos, ['melhor meio de contato', 'data da proposta']);
  assert.equal(r.body.resumo.outras['melhor horário de contato'], 'Manhã, Tarde');
  const longo = await chamar('conferir_ficha', { ...f, extrahora: 'depois do expediente '.repeat(8) });
  assert.equal(longo.body.pronta, false);
  assert.match(longo.body.pontos.join(), /não cabe/);
});

test('dado de pessoa mal lido no print não derruba a parte 03', async () => {
  const lido = { ...PARTE3, 'conjuge.nome': 'Paula Teste', 'titular.regime': 'ilegível' };
  const c = await chamar('conferir_complemento', lido, { soEmBranco: true });
  assert.equal(c.statusCode, 200);
  assert.equal(c.body.mudancas.length, 3);
  assert.deepEqual(c.body.naoLidos, ['1º proponente: regime', '2º proponente: nome']);
  await chamar('completar_ficha', lido, { confirmadoPor: 'robson', versao: 't1', soEmBranco: true });
  assert.deepEqual((gravou as any).dados.ajustes[0].campos, ['hora', 'meio', 'destino']);
  assert.equal((await conferir({ 'conjuge.nome': 'Paula Teste' })).body.code, 'mudanca_invalida');
});

test('endereço e complemento que só estouram juntos são apontados', async () => {
  const r = await completar({ 'titular.logradouro': 'Rua ' + 'abcdefgh '.repeat(7), 'titular.complemento': 'Bloco ' + 'abcdefgh '.repeat(7) });
  assert.equal(r.body.code, 'mudanca_invalida');
  assert.match(r.body.pontos.join(), /logradouro com complemento/);
  assert.equal(gravou, null);
});

test('2º proponente informado pelo cliente não é retirado', async () => {
  venda.dados.areias = { ...base, confirmacao: 'sim', 'conjuge.nome': 'Pedro Teste', 'conjuge.profissao': 'Contador' };
  venda.dados.camposEquipe = ['conjuge.nome'];
  assert.equal((await completar({ 'conjuge.nome': '' })).body.code, 'declarado_pelo_cliente');
  assert.equal(gravou, null);
});

test('dado declarado pelo cliente muda se ele pediu, e fica registrado', async () => {
  venda.dados.areias = { ...base, confirmacao: 'sim' };
  assert.match((await completar({ 'titular.email': 'nova@exemplo.com' })).body.error, /confirme com ele/);
  assert.equal((await completar({ 'titular.email': 'nova@exemplo.com' }, 'gisele', { clienteAutorizou: true })).statusCode, 200);
  assert.equal((gravou as any).dados.areias['titular.email'], 'nova@exemplo.com');
  assert.equal((gravou as any).dados.ajustes[0].clienteAutorizou, true);
  assert.equal((gravou as any).dados.ajustes[0].antes['titular.email'], 'paula@exemplo.com');
});

test('unidade só pode ser corrigida quando a venda não tem unidade', async () => {
  venda.unidade_rotulo = null;
  assert.equal((await completar({ unidade: '305' })).statusCode, 200);
  assert.equal((gravou as any).dados.areias.unidade, '305');
});

test('print de outra unidade: grava a da venda, mas avisa', async () => {
  venda.status = 'aguardando_cliente'; venda.dados = {};
  assert.match((await chamar('conferir_ficha', { ...base, unidade: 'Apto 999' })).body.avisos[0], /unidade Apto 999, mas a venda é da 304/);
  assert.deepEqual((await chamar('conferir_ficha', { ...base, unidade: 'Torre 2 ap 304' })).body.avisos, []);
});

test('qualquer dado do 2º proponente exige os dados completos dele', async () => {
  assert.match((await completar({ 'conjuge.profissao': 'Contador' })).body.faltam.join(), /2º proponente: nome completo/);
});

test('retira 2º proponente que só tem dado solto, e print de ficha gravada avisa outra unidade', async () => {
  venda.dados.areias = { ...base, confirmacao: 'equipe', 'conjuge.nacionalidade': 'Brasileira' };
  assert.equal((await completar({ 'conjuge.nome': '' })).statusCode, 200);
  assert.equal((gravou as any).dados.areias['conjuge.nacionalidade'], undefined);
  const r = await chamar('conferir_complemento', { ...PARTE3, unidade: 'Apto 999' }, { soEmBranco: true });
  assert.match(r.body.avisos[0], /unidade Apto 999/);
});

test('correção autorizada não vira dado da equipe: a próxima também precisa do cliente', async () => {
  venda.dados.areias = { ...base, confirmacao: 'sim' };
  await completar({ 'titular.rg': '1' }, 'robson', { clienteAutorizou: true });
  venda.dados = (gravou as any).dados;
  assert.equal((await completar({ 'titular.rg': '2' })).body.code, 'declarado_pelo_cliente');
});

test('aviso de outra unidade: bloco no rótulo não engana, e não some na segunda leitura nem sem novidade', async () => {
  assert.deepEqual(outraUnidade('304', 'Bloco 2 - 304 · 60 m²'), []);
  assert.deepEqual(outraUnidade('Torre 1 ap 304', '304 - Torre 2'), []);
  assert.equal(outraUnidade('Bloco 2 - 305', 'Bloco 2 - 304').length, 1);
  venda.dados.areias = { ...base, confirmacao: 'equipe' }; delete venda.dados.areias['titular.whatsapp'];
  const r = await chamar('conferir_complemento', { ...PARTE3, unidade: 'Apto 999', 'titular.whatsapp': '73 3333-1000' }, { soEmBranco: true });
  assert.equal(r.statusCode, 200);
  assert.match(r.body.avisos[0], /unidade Apto 999/);
  const n = await chamar('conferir_complemento', { corretor: base.corretor, unidade: 'Apto 999' }, { soEmBranco: true });
  assert.equal(n.body.code, 'nada_mudou');
  assert.match(n.body.avisos[0], /unidade Apto 999/);
});

test('titular casado: retirar o 2º proponente explica o motivo', async () => {
  venda.dados.areias = { ...base, confirmacao: 'equipe', 'titular.estado': 'Casada', 'titular.regime': 'Comunhão parcial', 'conjuge.nacionalidade': 'Brasileira' };
  const r = await completar({ 'conjuge.nome': '' });
  assert.equal(r.body.code, 'casal');
  assert.match(r.body.error, /precisa do 2º proponente/);
});
