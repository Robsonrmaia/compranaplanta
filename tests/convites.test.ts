import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerarToken, hashToken, linkConvite, situacaoConvite, tokenComFormatoValido, validadeDias } from '../lib/server/convites.js';

test('token tem 256 bits, formato fixo e hash SHA-256 em hex', () => {
  const t = gerarToken();
  assert.ok(tokenComFormatoValido(t));
  assert.notEqual(t, gerarToken());
  assert.match(hashToken(t), /^[0-9a-f]{64}$/);
  assert.equal(hashToken(t), hashToken(t));
  assert.equal(tokenComFormatoValido('curto'), false);
  assert.equal(tokenComFormatoValido(`${t.slice(0, 42)}/`), false);
  assert.equal(tokenComFormatoValido(123), false);
});

test('validade fica entre 1 e 30 dias, padrão 7', () => {
  assert.equal(validadeDias(15), 15);
  assert.equal(validadeDias('3'), 3);
  assert.equal(validadeDias(0), 7);
  assert.equal(validadeDias(31), 7);
  assert.equal(validadeDias(2.5), 7);
  assert.equal(validadeDias(undefined), 7);
});

test('token vai depois do #, fora do caminho enviado ao servidor', () => {
  const link = linkConvite('https://compranaplanta.vercel.app/', 'abc');
  assert.equal(link, 'https://compranaplanta.vercel.app/convite#abc');
  assert.equal(new URL(link).pathname, '/convite');
  // Com o código: vai junto no fragmento, que o navegador não envia ao servidor.
  const comCodigo = linkConvite('https://compranaplanta.vercel.app', 'abc', '01234567');
  assert.equal(comCodigo, 'https://compranaplanta.vercel.app/convite#abc.01234567');
  assert.equal(new URL(comCodigo).pathname + new URL(comCodigo).search, '/convite');
});

test('situação considera só o convite mais recente', () => {
  const agora = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(situacaoConvite([], agora).situacao, 'sem_link');
  const antigo = { criado_em: '2026-12-01T00:00:00Z', expira_em: '2026-12-08T00:00:00Z', revogado_em: '2026-12-02T00:00:00Z' };
  const novo = { criado_em: '2026-12-10T00:00:00Z', expira_em: '2026-12-17T00:00:00Z', revogado_em: null, acessos: 2 };
  assert.equal(situacaoConvite([antigo, novo], agora).situacao, 'aberto');
  assert.equal(situacaoConvite([antigo, novo], agora).acessos, 2);
  assert.equal(situacaoConvite([{ ...novo, expira_em: '2026-12-11T00:00:00Z' }], agora).situacao, 'expirado');
  assert.equal(situacaoConvite([{ ...novo, revogado_em: '2026-12-11T00:00:00Z' }], agora).situacao, 'cancelado');
});
