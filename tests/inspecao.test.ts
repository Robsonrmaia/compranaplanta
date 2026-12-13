import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createHash } from 'node:crypto';
import { inspecionarDocumento } from '../lib/server/inspecao.js';

const arquivo = new Blob(['%PDF-1.7\n' + '0'.repeat(60)], { type:'application/pdf' });
const origem = 'https://inspecao.invalid';
const chave = 'chave-ficticia-para-testes-de-inspecao';
const assinar = (valor:string) => createHmac('sha256',chave).update(valor).digest('hex');

test('inspeção exige configuração HTTPS exclusiva e impede redirecionamento',async t=>{
  const requisicao = t.mock.method(globalThis, 'fetch', async () => { throw Error(); });
  delete process.env.COMPRA_INSPECAO_SECRET;
  process.env.COMPRA_INSPECAO_ORIGIN=origem;
  assert.equal(await inspecionarDocumento(arquivo),'indisponivel');
  process.env.COMPRA_INSPECAO_SECRET=chave;
  for (const url of ['http://teste.invalid',origem+'/rota',origem+'?teste', 'https://a:b@teste.invalid']) {
    process.env.COMPRA_INSPECAO_ORIGIN=url;
    assert.equal(await inspecionarDocumento(arquivo),'indisponivel');
  }
  assert.equal(requisicao.mock.callCount(),0);
});

test('somente o laudo assinado para esta requisição pode liberar o arquivo',async t=>{
  process.env.COMPRA_INSPECAO_ORIGIN=origem;
  process.env.COMPRA_INSPECAO_SECRET=chave;
  let anterior = '';
  let modo = 'limpo';
  const requisicao = t.mock.method(globalThis,'fetch',async (url:string,op:RequestInit)=>{
    assert.equal(url,origem+'/v1/inspecao');
    assert.equal(op.redirect,'error');
    assert.equal(op.body,arquivo);
    assert.ok(op.signal);
    const h = new Headers(op.headers);
    const sha = createHash('sha256').update(new Uint8Array(await arquivo.arrayBuffer())).digest('hex');
    const base = ['v1',h.get('x-instante'),h.get('x-nonce'),arquivo.type,arquivo.size,sha].join('|');
    assert.equal(h.get('x-assinatura'),assinar(base));
    if (modo === 'timeout') throw new Error();
    const texto = modo === 'recusado' ? 'recusado' : 'limpo';
    const assinatura = modo === 'repetido' ? anterior : assinar(base+'|'+texto);
    anterior = assinatura;
    return new Response(texto, {status:modo==='erro'?503:200,headers:{
      'content-length':String(texto.length),'x-laudo':modo==='ausente'?'':assinatura,
    }});
  });
  for (modo of ['limpo','repetido','recusado','erro','ausente','timeout']) {
    assert.equal(await inspecionarDocumento(arquivo), ['limpo','recusado'].includes(modo) ? modo : 'indisponivel');
  }
  assert.equal(requisicao.mock.callCount(),6);
});
