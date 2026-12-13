import assert from 'node:assert/strict';
import test from 'node:test';
import { conferirAnexos, MAX_ARQUIVO } from '../lib/documentos/triagem.js';

const exemplo = (prefixo: string, type: string) => new Blob([
  Uint8Array.from(prefixo, c => c.charCodeAt(0)), new Uint8Array(32),
], { type });
const pdf = exemplo('%PDF-1.7', 'application/pdf');

test('triagem reconhece os cinco cabeçalhos previstos', async () => {
  assert.equal(await conferirAnexos([pdf, exemplo('\xff\xd8\xff', 'image/jpeg'),
    exemplo('\x89PNG\r\n\x1a\n0000IHDR', 'image/png'), exemplo('RIFF0000WEBPVP8L', 'image/webp'),
    exemplo('0000ftypheic', 'image/heic')]), null);
});
test('recusa lote inteiro com formato divergente, vazio ou truncado', async () => {
  for (const arquivo of [exemplo('texto', 'application/pdf'), exemplo('%PDF-1.7', 'image/png'),
    exemplo('texto', 'text/plain'), new Blob([]), new Blob(['%PDF-1.7'], { type: 'application/pdf' })]) {
    assert.ok(await conferirAnexos([pdf, arquivo]));
  }
});
test('aplica quantidade e tamanho antes da leitura', async () => {
  assert.ok(await conferirAnexos([]));
  assert.equal(await conferirAnexos(Array(6).fill(pdf)), null);
  assert.ok(await conferirAnexos(Array(7).fill(pdf)));
  const limite = new Blob([pdf, new Uint8Array(MAX_ARQUIVO - pdf.size)], { type: pdf.type });
  assert.equal(await conferirAnexos([limite]), null);
  assert.ok(await conferirAnexos([new Blob([limite, 'x'], { type: pdf.type })]));
});

test('convite real mostra a lista sem seletor de arquivo, simulação permite escolher', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { Documentos } = await import('../src/convite/etapas/Documentos.js');
  const { documentosNecessarios } = await import('../src/convite/rotulos.js');
  const tela = (demonstracao: boolean) => renderToStaticMarkup(createElement(Documentos, {
    demonstracao, definicoes: documentosNecessarios('solteiro', ''), nomeConjuge: '',
    documentos: {}, aoEnviar() {}, voltar() {}, avancar() {},
  }));
  const real = tela(false);
  assert.match(real, /Comprovante de residência/);
  assert.doesNotMatch(real, /type="file"|Anexar ou tirar foto/);
  assert.match(tela(true), /type="file"/);
});
