/** Empreendimento que tem a ficha própria (public/areias-do-sul.html). Usado no navegador e no servidor. */
export function ehAreias(nome: string) {
  return /^(residencial\s+)?areias do sul$/i.test(String(nome || '').trim());
}
