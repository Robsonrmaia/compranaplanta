import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A página não roda aqui (sem navegador nos testes): confere que as travas do cliente continuam no arquivo.
const pagina = fs.readFileSync(new URL('../public/areias-do-sul.html', import.meta.url), 'utf8');

test('cliente começa com a ficha fechada e sem PDF', () => {
  assert.match(pagina, /if\(cliente\)\{\s*document\.body\.classList\.add\('sem-envio'\);\s*if\(clienteEnvia\)portao\(/);
  assert.match(pagina, /\.sem-envio #print,\.sem-envio #download\{display:none!important\}/);
  assert.match(pagina, /function valid\(\)\{\s*if\(document\.body\.classList\.contains\('sem-envio'\)\)return false;/);
  assert.match(pagina, /if\(access\)\{abrirPortao\(\);/);
});

test('o PDF só é liberado em um lugar: depois do envio confirmado', () => {
  const partes = pagina.split("classList.remove('sem-envio')");
  assert.equal(partes.length, 2);
  const envio = partes[0].lastIndexOf("fetch('/api/ficha-areias'"), recusa = partes[0].lastIndexOf('if(!r.ok||result.success!==true){');
  assert.ok(envio > 0 && recusa > envio);
});

test('cliente não preenche sobre a ficha original', () => {
  assert.match(pagina, /folha\.on=!!on&&!!folha\.pronta&&!cliente;/);
});
