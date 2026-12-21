import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SEGREDO, fakeReq, fakeRes } from './helpers.js';
import { criarFake } from './fake-supabase.js';
import { COOKIE, createAdminSession, csrfDoCookie } from '../lib/server/session.js';
import { definirLimiteStoreParaTestes } from '../lib/server/limite.js';
import { cpfDaBusca, filtroBusca, lerInicio, limparExtras, resumoExtras } from '../lib/server/cadastros.js';
import { fichaInicial } from '../src/convite/tipos.js';

// Cadastro de temporada fictício (locador PF). CPFs de teste com dígitos verificadores válidos.
const temporada = {
  created_at: '2026-12-01T10:00:00Z', origem: 'LOCADOR', tipo: null, name: 'Paula Teste Lima', phone: '(73) 98888-0001',
  email: 'paula@example.com', profissao: 'Médica', nacionalidade: 'Brasileira', cpf: '52998224725', rg: '12.345.678-9',
  estado: 'Casado(a)', rua: 'Rua das Flores', numero: '100', complemento: 'Ap 2', bairro: 'Pontal', cidade: 'Ilhéus', uf: 'BA',
  cep: '45654000', conjNome: 'Carlos Teste Lima', conjCpf: '111.444.777-35', conjRg: '98.765.432-1', conjProfissao: 'Engenheiro',
  conjNacionalidade: 'Brasileira', conjTelefone: '73988880002', conjEmail: 'carlos@example.com', pixKey: 'nao-deve-passar',
};
const V1 = '44444444-4444-4444-4444-444444444444';
const L1 = '11111111-1111-1111-1111-111111111111';
const K1 = '55555555-5555-4555-8555-555555555555';
let atualizacoes: any[] = [];
let inicioGuardado: any = null;
const fake = criarFake(({ tabela, ops }) => {
  if (tabela === 'applications') {
    const busca = ops.find(o => o.op === 'ilike')!;
    return { data: [temporada].filter(() => !busca.args[0].endsWith('phone') || busca.args[1].includes('9%8%8')), error: null };
  }
  if (tabela === 'leads') return { data: [], error: null };
  if (tabela === 'compra_vendas' && ops.some(o => o.op === 'select' && String(o.args[0]).includes('inicio:dados->inicio'))) {
    return { data: { cliente_nome: 'Paula Teste Lima', cliente_whatsapp: '5573988880001', inicio: inicioGuardado }, error: null };
  }
  if (tabela === 'compra_vendas') {
    const up = ops.find(o => o.op === 'update');
    if (up) atualizacoes.push(up.args[0]);
    return { data: { id: V1 }, error: null };
  }
  return { data: null, error: { message: 'inesperado' } };
}, () => ({ data: [{ venda_id: V1, expira_em: '2026-12-27T12:00:00Z', reaproveitada: false }], error: null }));
const mod = await import('../lib/server/supabase.js');
(mod as any).__definirParaTestes(fake);
const { default: cadastros } = await import('../api/cadastros.js');
const { default: vendas } = await import('../api/vendas.js');

beforeEach(() => {
  process.env.COMPRA_SESSION_SECRET = SEGREDO; process.env.COMPRA_CONVITE_SECRET = SEGREDO;
  atualizacoes = []; fake.chamadas.length = 0;
  definirLimiteStoreParaTestes({ async consumir() { return { permitido: true, tentativas: 1, retryAfter: 0 }; }, async zerar() {} });
});
const post = (handler: any, body: any) => {
  const t = createAdminSession();
  const res = fakeRes();
  return handler(fakeReq({ body, headers: { cookie: COOKIE + '=' + encodeURIComponent(t), origin: 'https://compranaplanta.vercel.app', 'x-csrf-token': csrfDoCookie(t) } }), res).then(() => res);
};

test('CPF formatado, com prefixo ou fora do formato de celular vira busca por CPF; celular continua telefone', () => {
  assert.equal(cpfDaBusca('529.982.247-25'), '52998224725');
  assert.equal(cpfDaBusca('CPF 52998224725'), '52998224725');
  assert.equal(cpfDaBusca('52998224725'), null); // parece celular (DDD + 9): digite formatado
  assert.equal(cpfDaBusca('11144477735'), '11144477735');
  assert.equal(cpfDaBusca('529.982.247-26'), null);
  assert.equal(filtroBusca('(73) 98888-0001')?.cpf, null);
  assert.ok(filtroBusca('(73) 98888-0001')?.numero);
});

test('busca por CPF acha o cadastro de temporada e não manda CPF, RG nem endereço ao navegador', async () => {
  const lista = await post(cadastros, { termo: '529.982.247-25' });
  assert.equal(lista.statusCode, 200);
  assert.equal(lista.body.resultados.length, 1);
  assert.ok(fake.chamadas.every(c => c.tabela !== 'leads'));
  const texto = JSON.stringify(lista.body);
  for (const segredo of ['52998224725', '12.345.678', 'Rua das Flores', '45654', 'Carlos', 'nao-deve-passar']) assert.ok(!texto.includes(segredo), segredo);

  const escolha = await post(cadastros, { termo: '529.982.247-25', referencia: lista.body.resultados[0].referencia });
  assert.equal(escolha.statusCode, 200);
  assert.deepEqual(escolha.body.cadastro.traz, ['CPF final 25', 'RG', 'estado civil', 'endereço', 'cônjuge']);
  assert.equal(escolha.body.cadastro.extras, undefined);
  const textoEscolha = JSON.stringify(escolha.body);
  for (const segredo of ['52998224725', '12.345.678', 'Rua das Flores', 'Carlos']) assert.ok(!textoEscolha.includes(segredo), segredo);
});

async function criarVenda(extra: Record<string, unknown>) {
  const lista = await post(cadastros, { termo: '529.982.247-25' });
  return post(vendas, {
    action: 'criar', chaveIdempotencia: K1, lancamentoId: L1, clienteNome: 'Paula Teste Lima', clienteWhatsapp: '73988880001',
    preencherFicha: true, email: 'paula@example.com', profissao: 'Médica', nacionalidade: 'Brasileira',
    cadastroTermo: '529.982.247-25', cadastroReferencia: lista.body.resultados[0].referencia, ...extra,
  });
}

test('com a autorização, a venda guarda os dados do cadastro anterior (versão 2), sem a chave Pix', async () => {
  const res = await criarVenda({ cadastroAutorizado: true });
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.aviso, undefined);
  const inicio = atualizacoes.at(-1).dados.inicio;
  assert.equal(inicio.versao, 2);
  assert.equal(inicio.cadastro.cpf, '52998224725');
  assert.equal(inicio.cadastro.estadoCivil, 'casado');
  assert.equal(inicio.cadastro.endereco.cep, '45654-000');
  assert.equal(inicio.cadastro.conjuge.cpf, '11144477735');
  assert.equal(inicio.cadastro.origem, 'LOCADOR');
  assert.ok(inicio.cadastro.autorizadoEm);
  assert.ok(!JSON.stringify(inicio).includes('nao-deve-passar'));
});

test('sem a autorização marcada, a venda fica só com os dados básicos', async () => {
  const res = await criarVenda({ cadastroAutorizado: false });
  assert.equal(res.statusCode, 201);
  const inicio = atualizacoes.at(-1).dados.inicio;
  assert.equal(inicio.versao, 1);
  assert.equal(inicio.cadastro, undefined);
});

test('nome da venda diferente do cadastro: não usa o cadastro e avisa', async () => {
  const lista = await post(cadastros, { termo: '529.982.247-25' });
  const res = await post(vendas, {
    action: 'criar', chaveIdempotencia: K1, lancamentoId: L1, clienteNome: 'Outra Pessoa', preencherFicha: true,
    cadastroTermo: '529.982.247-25', cadastroReferencia: lista.body.resultados[0].referencia, cadastroAutorizado: true,
  });
  assert.equal(res.statusCode, 201);
  assert.match(res.body.aviso, /nome da venda é diferente/);
  assert.equal(atualizacoes.at(-1).dados.inicio.versao, 1);
});

test('referência adulterada não traz o cadastro', async () => {
  const res = await criarVenda({ cadastroAutorizado: true, cadastroReferencia: 'a'.repeat(64) });
  assert.equal(res.statusCode, 201);
  assert.match(res.body.aviso, /mudou ou não foi encontrado/);
  assert.equal(atualizacoes.at(-1).dados.inicio.versao, 1);
});

test('a ficha do convite abre com os dados do cadastro anterior e o cônjuge só se for casado', () => {
  const x = limparExtras({ cpf: '52998224725', rg: '12.345.678-9', estadoCivil: 'Casado(a)',
    endereco: { cep: '45654000', logradouro: 'Rua das Flores', numero: '100', cidade: 'Ilhéus', uf: 'ba' },
    conjuge: { nome: 'Carlos Teste Lima', cpf: '11144477735', whatsapp: '73988880002' } });
  assert.deepEqual(resumoExtras(x), ['CPF final 25', 'RG', 'estado civil', 'endereço', 'cônjuge']);
  const f = fichaInicial({ nome: 'Paula', whatsapp: '5573988880001', email: '', profissao: '', nacionalidade: '', cadastroAnterior: true, ...x });
  assert.equal(f.titular.cpf, '529.982.247-25');
  assert.equal(f.estadoCivil, 'casado');
  assert.equal(f.endereco.uf, 'BA');
  assert.equal(f.conjuge.cpf, '111.444.777-35');
  const solteira = fichaInicial({ nome: 'Paula', whatsapp: '', email: '', profissao: '', nacionalidade: '', cadastroAnterior: true, ...x, estadoCivil: 'solteiro' });
  assert.equal(solteira.conjuge.nome, '');
  // Sem a marca do servidor, nada além dos cinco campos básicos entra.
  const semMarca = fichaInicial({ nome: 'Paula', whatsapp: '', email: '', profissao: '', nacionalidade: '', ...x });
  assert.equal(semMarca.titular.cpf, '');
});

test('CPF do cônjuge igual ao do titular é descartado, e valores inválidos não passam', () => {
  const x = limparExtras({ cpf: '52998224725', rg: '<script>', estadoCivil: 'separado', endereco: { cep: '123', uf: 'Bahia' },
    conjuge: { nome: 'C', cpf: '52998224725', email: 'x' } });
  assert.equal(x.conjuge.cpf, '');
  assert.equal(x.rg, '');
  assert.equal(x.estadoCivil, '');
  assert.equal(x.endereco.cep, '');
  assert.equal(x.endereco.uf, '');
  assert.equal(x.conjuge.email, '');
});

test('o convite lê a versão 2 com a marca de cadastro anterior; versão 1 continua só com os cinco campos', async () => {
  await criarVenda({ cadastroAutorizado: true });
  inicioGuardado = atualizacoes.at(-1).dados.inicio;
  const v2: any = await lerInicio('hash');
  assert.equal(v2.cadastroAnterior, true);
  assert.equal(v2.cpf, '52998224725');
  assert.equal(v2.conjuge.nome, 'Carlos Teste Lima');
  assert.equal(v2.origem, undefined);
  assert.equal(v2.autorizadoEm, undefined);
  inicioGuardado = { versao: 1, email: 'paula@example.com', cadastro: inicioGuardado.cadastro };
  const v1: any = await lerInicio('hash');
  assert.equal(v1.cadastroAnterior, undefined);
  assert.equal(v1.cpf, undefined);
});
