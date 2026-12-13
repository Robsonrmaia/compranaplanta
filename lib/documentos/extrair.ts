import { cpfValido, mascararCpf, soDigitos } from '../shared/cpf.js';
import type { ChaveCampo, TipoDocumento } from '../../src/convite/tipos.js';

export type Sugestoes = Partial<Record<ChaveCampo, string>>;
const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const nome = (s: string) => /^[\p{L}][\p{L}' .-]{1,89}$/u.test(s);
const ufs = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

// Somente rótulos explícitos. Sem adivinhar por posição, somar rendimentos ou escolher entre valores divergentes.
export function extrair(tipo: TipoDocumento, texto: string, cpfEsperado = ''): Sugestoes {
  const destino = tipo.endsWith('_conjuge') ? 'conjuge' : 'titular';
  const saida: Sugestoes = {};
  const conflitos = new Set<ChaveCampo>();
  function incluir(c: ChaveCampo, valor: string) {
    if (conflitos.has(c)) return;
    if (saida[c] && normalizar(saida[c]!) !== normalizar(valor)) {
      delete saida[c];
      conflitos.add(c);
    } else saida[c] = valor;
  }
  const linhas = texto.split(/\r?\n/).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const cpfs = new Set<string>();
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i].replace(/^(CPF|RG|CEP)\s+(?=\d)/i, '$1: ');
    const m = /^([\p{L} /º.]{2,36}?)(?:\s*[:–-]\s*|$)(.*)$/u.exec(linha);
    if (!m) continue;
    const chave = normalizar(m[1].trim());
    const v = (m[2] || linhas[i + 1] || '').trim();
    if (!v || v.length > 110 || /[<>:\x00-\x1f]/.test(v)) continue;
    if (tipo !== 'casamento' && chave === 'CPF' && /^[0-9. -]+$/.test(v) && cpfValido(v)) {
      cpfs.add(soDigitos(v));
      if (tipo.startsWith('foto_')) incluir(`${destino}.cpf`, mascararCpf(v));
    }
    if (tipo === 'residencia') {
      if (chave === 'CEP' && /^\d{5}-?\d{3}$/.test(v)) incluir('endereco.cep', v.replace(/^(\d{5})(\d{3})$/, '$1-$2'));
      if (chave === 'UF' && ufs.includes(v.toUpperCase())) incluir('endereco.uf', v.toUpperCase());
      if (['CIDADE', 'MUNICIPIO'].includes(chave) && nome(v)) incluir('endereco.cidade', v);
      if (chave === 'BAIRRO' && nome(v)) incluir('endereco.bairro', v);
      if (['NUMERO','Nº'].includes(chave) && /^(?:\d{1,7}[A-Za-z]?|S\/N)$/i.test(v)) incluir('endereco.numero', v);
      if (chave === 'COMPLEMENTO') incluir('endereco.complemento', v);
      if (['LOGRADOURO', 'ENDERECO', 'ENDERECO DE ENTREGA'].includes(chave)) {
        const rua = /^([^,]+?)(?:,\s*(\d{1,7}[a-z]?))?$/i.exec(v);
        if (rua) incluir('endereco.logradouro', rua[1]);
        if (rua?.[2]) incluir('endereco.numero', rua[2]);
      }
      continue;
    }
    if (tipo === 'casamento') {
      if (chave === 'REGIME DE BENS' && nome(v)) incluir('regimeBens', v);
      continue;
    }
    if (tipo.startsWith('renda_')) {
      if (['PROFISSAO', 'CARGO'].includes(chave) && nome(v)) incluir(`${destino}.profissao`, v);
      if (['RENDA MENSAL', 'SALARIO BASE', 'SALARIO MENSAL'].includes(chave) && /^(?:R\$\s*)?(?:\d{1,8}|\d{1,3}(?:\.\d{3}){1,2}),\d{2}$/.test(v))
        incluir(`${destino}.renda`, v.replace(/^R\$\s*/, ''));
      continue;
    }
    if (['NOME', 'NOME COMPLETO', 'NOME E SOBRENOME'].includes(chave) && nome(v) && v.includes(' ')) incluir(`${destino}.nome`, v);
    if (['RG', 'REGISTRO GERAL'].includes(chave) && /^[\d. -]{5,16}[Xx]?$/.test(v) && soDigitos(v).length >= 5) incluir(`${destino}.rg`, v);
    if (['ORGAO EMISSOR', 'ORGAO EXPEDIDOR'].includes(chave) && /^[A-Z/-]{2,15}$/i.test(v)) incluir(`${destino}.orgaoEmissor`, v);
    if (chave === 'NACIONALIDADE' && nome(v)) incluir(`${destino}.nacionalidade`, v);
    if (['DATA DE NASCIMENTO', 'NASCIMENTO', 'DATA NASC.'].includes(chave) && /^\d{2}[/.-]\d{2}[/.-]\d{4}$/.test(v)) {
      const iso = v.split(/[/.-]/).reverse().join('-');
      const data = new Date(iso);
      if (iso >= '1900-01-01' && data.getTime() <= Date.now() && data.toISOString().startsWith(iso)) incluir(`${destino}.nascimento`, iso);
    }
  }
  if (cpfs.size > 1 || (cpfs.size && cpfEsperado && !cpfs.has(soDigitos(cpfEsperado))))
    throw new Error('Confira se todos os arquivos são da pessoa selecionada. Há CPFs diferentes.');
  return saida;
}
