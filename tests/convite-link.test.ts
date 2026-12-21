import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirConvite, dadosDoConvite, lerLink, primeiroNome, tokenDoLink } from '../src/convite/link.js';

const TOKEN = 'a'.repeat(43);

test('tokenDoLink aceita só o token de 43 caracteres base64url depois do #', () => {
  assert.equal(tokenDoLink(`#${TOKEN}`), TOKEN);
  assert.equal(tokenDoLink(TOKEN), TOKEN);
  assert.equal(tokenDoLink('#Ab-_' + 'x'.repeat(39)), 'Ab-_' + 'x'.repeat(39));
  for (const ruim of ['', '#', `#${TOKEN}a`, `#${'a'.repeat(42)}`, `#${'a'.repeat(42)}=`, `#${'a'.repeat(42)}/`, '#abc&x=1']) {
    assert.equal(tokenDoLink(ruim), null, ruim);
  }
});

test('lerLink: token sozinho (links antigos) ou token com o código de 8 dígitos', () => {
  assert.deepEqual(lerLink(`#${TOKEN}`), { token: TOKEN, codigo: null });
  assert.deepEqual(lerLink(`#${TOKEN}.01234567`), { token: TOKEN, codigo: '01234567' });
  assert.equal(tokenDoLink(`#${TOKEN}.01234567`), TOKEN);
  for (const ruim of [`#${TOKEN}.`, `#${TOKEN}.1234567`, `#${TOKEN}.123456789`, `#${TOKEN}.abcdefgh`, `#${TOKEN}..01234567`, `#${TOKEN}.01234567x`]) {
    assert.equal(lerLink(ruim), null, ruim);
  }
});

test('primeiroNome e dadosDoConvite', () => {
  assert.equal(primeiroNome('  Maria   da Silva '), 'Maria');
  assert.equal(primeiroNome(''), 'cliente');
  assert.deepEqual(dadosDoConvite({ clienteNome: 'Ana Souza', empreendimento: 'Res. Mar', unidade: null, expiraEm: '2026-12-19T00:00:00Z', jaEnviado: false }),
    { primeiroNome: 'Ana', empreendimento: 'Res. Mar', unidade: undefined, expiraEm: '2026-12-19T00:00:00Z' });
});

const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

test('abrirConvite envia o token só no corpo do POST /api/convite', async () => {
  let chamada: { url: string; init: RequestInit } | null = null;
  const r = await abrirConvite(TOKEN, '01234567', (async (url: string, init: RequestInit) => {
    chamada = { url, init };
    return resposta(200, { success: true, convite: { clienteNome: 'Ana Souza', empreendimento: 'Res. Mar', unidade: 'Apto 101', expiraEm: '2026-12-19T00:00:00Z', jaEnviado: false } });
  }) as any);
  assert.equal(chamada!.url, '/api/convite');
  assert.equal(chamada!.init.method, 'POST');
  assert.deepEqual(JSON.parse(String(chamada!.init.body)), { token: TOKEN, codigo: '01234567' });
  assert.ok(!chamada!.url.includes(TOKEN));
  assert.deepEqual(r, { tipo: 'aberto', jaEnviado: false, convite: { primeiroNome: 'Ana', empreendimento: 'Res. Mar', unidade: 'Apto 101', expiraEm: '2026-12-19T00:00:00Z' } });
});

test('abrirConvite: 404 indisponível; 429, 5xx, rede e resposta estranha viram erro', async () => {
  const com = (f: () => Promise<Response>) => abrirConvite(TOKEN, '01234567', f as any);
  assert.deepEqual(await com(async () => resposta(404, { success: false })), { tipo: 'indisponivel' });
  assert.deepEqual(await com(async () => resposta(429, { success: false })), { tipo: 'erro' });
  assert.deepEqual(await com(async () => resposta(503, { success: false })), { tipo: 'erro' });
  assert.deepEqual(await com(async () => resposta(502, { success: false })), { tipo: 'erro' });
  assert.deepEqual(await com(async () => { throw new Error('offline'); }), { tipo: 'erro' });
  assert.deepEqual(await com(async () => resposta(200, { success: true, convite: { clienteNome: 1 } })), { tipo: 'erro' });
  assert.deepEqual(await com(async () => new Response('não é json', { status: 200 })), { tipo: 'erro' });
});

test('abrirConvite devolve jaEnviado quando a ficha já foi enviada', async () => {
  const r = await abrirConvite(TOKEN, '01234567', (async () => resposta(200, { success: true, convite: { clienteNome: 'Ana', empreendimento: 'E', unidade: null, expiraEm: 'x', jaEnviado: true } })) as any);
  assert.equal(r.tipo === 'aberto' && r.jaEnviado, true);
});
