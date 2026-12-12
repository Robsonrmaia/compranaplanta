import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imagemPermitida, montarVitrine } from '../lib/server/vitrine.js';
import { __definirParaTestes } from '../lib/server/supabase.js';
import handler from '../api/vitrine.js';
import { fakeReq, fakeRes } from './helpers.js';

const BASE = 'https://exemplo.supabase.co';
const img = (n: string) => `${BASE}/storage/v1/object/public/lancamentos/abc/${n}.jpg`;

test('aceita só imagens públicas do bucket lancamentos do próprio Supabase', () => {
  assert.equal(imagemPermitida(img('a') + '?x=1', BASE), img('a'));
  assert.equal(imagemPermitida('https://outro.com/storage/v1/object/public/lancamentos/a.jpg', BASE), null);
  assert.equal(imagemPermitida(`${BASE}/storage/v1/object/public/documentos/a.jpg`, BASE), null);
  assert.equal(imagemPermitida(`http://exemplo.supabase.co/storage/v1/object/public/lancamentos/a.jpg`, BASE), null);
  assert.equal(imagemPermitida('javascript:alert(1)', BASE), null);
});

test('intercala empreendimentos e ignora quem não tem imagem válida', () => {
  const slides = montarVitrine([
    { slug: 'a', ficha: { nome: 'A', cidade: 'Ilhéus', heroImagem: { url: img('a1') }, galeria: [{ url: img('a2') }, { url: img('a3') }] } },
    { slug: 'b', ficha: { nome: 'B', bairro: 'Pontal', galeria: [{ url: img('b1') }, { url: img('b1') }] } },
    { slug: 'c', ficha: { nome: 'C', galeria: [{ url: 'https://fora.com/x.jpg' }] } },
  ], BASE);
  assert.deepEqual(slides.map((s) => s.imagem), [img('a1'), img('b1'), img('a2')]);
  assert.equal(slides[0].local, 'Ilhéus');
  assert.equal(slides[1].local, 'Pontal');
});

test('rota pública lê só publicados e devolve os slides', async () => {
  process.env.SUPABASE_URL = BASE;
  const chamadas: any[] = [];
  const consulta: any = {
    select: (c: string) => { chamadas.push(['select', c]); return consulta; },
    eq: (c: string, v: string) => { chamadas.push(['eq', c, v]); return consulta; },
    order: () => consulta,
    limit: async () => ({ data: [{ slug: 'a', ficha: { nome: 'A', heroImagem: { url: img('a1') } } }], error: null }),
  };
  __definirParaTestes({ from: (t: string) => { chamadas.push(['from', t]); return consulta; } });
  const res = fakeRes();
  await handler(fakeReq({ method: 'GET' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.slides.length, 1);
  assert.deepEqual(chamadas.find((c) => c[0] === 'eq'), ['eq', 'status', 'publicado']);
  assert.deepEqual(chamadas.find((c) => c[0] === 'select'), ['select', 'slug, ficha']);
});
