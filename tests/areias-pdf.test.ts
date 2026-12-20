import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pdfAreias, totaisAreias } from '../lib/server/areias-pdf.js';
import { LARGURAS, MODELO_PDF } from '../lib/server/areias-modelo.js';

const pagina = fs.readFileSync(new URL('../public/areias-do-sul.html', import.meta.url), 'utf8');

test('o modelo e as larguras do servidor são os mesmos da página', () => {
  assert.equal(/const modelo='([A-Za-z0-9+/=]+)';/.exec(pagina)?.[1], MODELO_PDF);
  assert.deepEqual(JSON.parse(/const widths=(\[[0-9, ]+\]);/.exec(pagina)![1]), LARGURAS);
});

const hex = (s: string) => Array.from(s, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');

test('gera o PDF com a camada de texto da ficha', () => {
  const r = pdfAreias({ unidade: '12', 'titular.nome': 'Paula Teste Lima', 'titular.nascimento': '1985-03-05', 'titular.regime': 'Comunhão parcial de bens',
    r0c1: '1', r0c2: '1.000,00', r5c1: '24', r5c2: '2.500,00', dia: 'Dia 10', data: '2026-12-20', local: 'Ilhéus' });
  assert.ok('pdf' in r);
  const texto = r.pdf.toString('latin1');
  assert.ok(texto.startsWith('%PDF'));
  assert.ok(texto.trimEnd().endsWith('%%EOF'));
  for (const s of ['Paula Teste Lima', '05/03/1985', 'Residencial Areias do Sul', 'Sonho & Mar Imóveis', '61.000,00', 'dezembro']) {
    assert.ok(texto.includes('<' + hex(s) + '>'), s);
  }
});

test('campo que não cabe na linha devolve o problema, sem PDF', () => {
  const r = pdfAreias({ 'titular.cep': '45654-000 '.repeat(8) });
  assert.ok('problemas' in r);
  assert.match(r.problemas[0], /Abrevie este campo/);
});

test('totais como na página', () => {
  assert.equal(totaisAreias({ r5c1: '3', r5c2: '1.000,50' }).soma.replace(/\s/g, ' '), 'R$ 3.001,50');
  assert.equal(totaisAreias({ r5c2: '1.000,00' }).soma, 'Revisar parcelas');
  assert.equal(totaisAreias({}).soma, '—');
});
