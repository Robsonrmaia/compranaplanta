// PDF da proposta do Areias do Sul montado no servidor, igual ao que a ficha pública gera no
// navegador (public/areias-do-sul.html, funções layout() e generate()). Para assinatura, o PDF
// precisa sair daqui, a partir da ficha gravada: o cliente não consegue alterá-lo.
// Mude os dois juntos; tests/areias-pdf.test.ts compara o resultado com a página.
import { LARGURAS, MODELO_PDF } from './areias-modelo.js';
import { OPCOES } from './ajuda.js';

const LINHAS = ['Ato', '30 dias', '60 dias', '90 dias', '120 dias', 'Mensal 1', 'Mensal 2', 'Semestral', 'Anual', 'Única', 'Móvel', 'Financiamento'];
const MESES = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
const DATAS = new Set(['titular.nascimento', 'conjuge.nascimento', ...LINHAS.map((_, i) => 'r' + i + 'c4')]);
const FIXOS: Record<string, string> = { empreendimento: 'Residencial Areias do Sul', imob: 'Sonho & Mar Imóveis' };

type Entrada = { s: string; x: number; y: number; fs: number };
const dinheiro = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quantia = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const VALOR = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/;

/** Quantidade efetiva da linha: as linhas fixas (Ato a 120 dias, Única, Móvel, Financiamento) valem 1. */
const quantidade = (f: Record<string, string>, i: number) => {
  const fixa = i < 5 || i >= 9;
  return (f['r' + i + 'c1'] || '').trim() || (fixa ? '1' : '');
};

/** Totais como a página calcula: total de cada linha e soma geral, ou erro se alguma linha não fecha. */
export function totaisAreias(f: Record<string, string>) {
  let soma = 0, usado = false, erro = false;
  const linhas = LINHAS.map((_, i) => {
    const bruto = (f['r' + i + 'c2'] || '').trim(), q = quantidade(f, i);
    if (!bruto) return '—';
    const [inteiro, frac = ''] = bruto.replaceAll('.', '').split(',');
    const centavos = Number(inteiro + frac.padEnd(2, '0')) * Number(q);
    if (!VALOR.test(bruto) || !/^[1-9]\d{0,3}$/.test(q) || !Number.isSafeInteger(soma + centavos)) { erro = true; return 'Revisar'; }
    soma += centavos; usado = true;
    return dinheiro(centavos);
  });
  return { linhas, soma: erro ? 'Revisar parcelas' : usado ? dinheiro(soma) : '—' };
}

function layout(f: Record<string, string>) {
  const valor = (k: string) => (FIXOS[k] ?? f[k] ?? '').trim();
  const entradas: Entrada[] = [], problemas: string[] = [];
  const text = (s: string, x: number, y: number, w: number, size = 13) => {
    s = s.replace(/\s+/gu, ' ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
    if (!s || s === '-') return;
    if (/[^\x20-\xff•]/.test(s)) { problemas.push('Caractere incompatível com a fonte do formulário em “' + s.slice(0, 34) + '”.'); return; }
    const comprimento = Array.from(s, c => (c === '•' ? 350 : LARGURAS[c.charCodeAt(0)])).reduce((a, b) => a + b, 0) / 1000;
    const fs = Math.min(size, w / comprimento);
    if (fs < 8.2) problemas.push('Abrevie este campo para caber na linha original: ' + s.slice(0, 34));
    entradas.push({ s, x, y, fs });
  };
  const put = (k: string, x: number, y: number, w: number, size?: number) => {
    let v = valor(k);
    if (DATAS.has(k)) v = v.split('-').reverse().join('/');
    text(v, x, y, w, size);
  };
  const marks = (k: string, opcoes: string[], coords: number[][]) => {
    const marcados = valor(k).split('|');
    opcoes.forEach((o, i) => { if (marcados.includes(o)) { const [x, y] = coords[i]; text('X', x - 3.5, y + 3.5, 8, 10.5); } });
  };
  put('empreendimento', 47, 163, 421); put('torre', 482, 163, 185); put('unidade', 682, 163, 258);
  put('imob', 47, 196, 294); put('gerente', 355, 196, 285); put('corretor', 654, 196, 286);
  for (const [prefixo, d] of [['titular.', 0], ['conjuge.', 247.7]] as [string, number][]) {
    const row = (y: number, itens: [string, number, number][]) => itens.forEach(([k, x, w]) => put(prefixo + k, x, y + d, w));
    row(258, [['nome', 47, 639], ['escolaridade', 700, 240]]);
    row(291, [['estado', 47, 185], ['nacionalidade', 247, 212], ['naturalidade', 473, 240], ['nascimento', 727, 213]]);
    marks(prefixo + 'regime', OPCOES.regime, [189, 354.5, 531, 685.5].map(x => [x, 307 + d]));
    row(344, [['rg', 47, 167], ['orgaoEmissor', 228, 122], ['cpf', 364, 186], ['profissao', 564, 212], ['renda', 790, 150]]);
    row(377, [['empresa', 47, 294], ['admissao', 355, 195], ['banco', 564, 131], ['ag', 709, 77], ['conta', 799, 141]]);
    text([valor(prefixo + 'logradouro'), valor(prefixo + 'complemento')].filter(Boolean).join(' · '), 47, 411 + d, 467);
    row(411, [['numero', 528, 76], ['bairro', 618, 158], ['cep', 790, 150]]);
    row(444, [['cidade', 47, 213], ['telefone', 273, 168], ['whatsapp', 455, 167], ['email', 636, 304]]);
  }
  marks('hora', OPCOES.hora, [[51.5, 751.5], [111.5, 751.5], [51.5, 768.5]]);
  marks('meio', OPCOES.meio, [[353.5, 751.5], [452.5, 751.5], [353.5, 768.5], [414.5, 768.5]]);
  marks('destino', OPCOES.destino, [[656.5, 751.5], [730.5, 751.5]]);
  put('extrahora', 114, 789, 220, 11); put('extrameio', 416, 789, 220, 11); put('extradestino', 719, 789, 219, 11);
  const totais = totaisAreias(f);
  LINHAS.forEach((titulo, i) => {
    const y = 856.6 + 17.45 * (i + (i >= 5 ? 1 : 0) + (i >= 9 ? 1 : 0)), k = 'r' + i + 'c';
    const fixa = i < 5 || i >= 9;
    if (fixa && quantidade(f, i) !== '1') problemas.push('A quantidade de ' + titulo + ' no modelo original é 1.');
    if (!fixa) put(k + 1, 266, y, 70, 11.5);
    if (valor(k + 2)) {
      text(quantia(Number(valor(k + 2).replaceAll('.', '').replace(',', '.'))), 347, y, 170, 11.5);
      text(totais.linhas[i].replace(/^R\$\s*/, ''), 529, y, 168, 11.5);
    }
    put(k + 4, 711, y, 232, 11.5);
  });
  if (totais.soma === 'Revisar parcelas') problemas.push('Revise as parcelas antes de imprimir.');
  if (totais.soma !== '—') text(totais.soma.replace(/^R\$\s*/, ''), 529, 1101, 169, 12);
  const obs = valor('obs').replace(/\s+/g, ' ');
  if (obs.length <= 130) text(obs, 43, 1139, 900, 12);
  else {
    let corte = obs.lastIndexOf(' ', Math.ceil(obs.length / 2) + 8);
    if (corte < 1) corte = Math.ceil(obs.length / 2);
    text(obs.slice(0, corte), 43, 1131, 900, 9); text(obs.slice(corte).trim(), 43, 1141, 900, 9);
  }
  marks('dia', OPCOES.dia, [230.5, 298.5, 366, 434, 501.5].map(x => [x, 1158.5]));
  put('local', 225, 1256, 164, 12);
  if (valor('data')) {
    const [a, m, d] = valor('data').split('-');
    text(d, 407, 1256, 28, 12); text(MESES[Number(m) - 1] ?? '', 464, 1256, 105, 12); text(a, 602, 1256, 41, 12);
  }
  return { entradas, problemas };
}

/** PDF da ficha gravada. Devolve os problemas de diagramação em vez do PDF quando algo não cabe. */
export function pdfAreias(ficha: Record<string, unknown>): { pdf: Buffer } | { problemas: string[] } {
  const f: Record<string, string> = {};
  for (const [k, v] of Object.entries(ficha || {})) if (typeof v === 'string') f[k] = v;
  const { entradas, problemas } = layout(f);
  if (problemas.length) return { problemas };
  const base = Buffer.from(MODELO_PDF, 'base64');
  const instrucoes = entradas.map(({ s, x, y, fs }) => {
    const hex = Array.from(s, c => (c === '•' ? 149 : c.charCodeAt(0)).toString(16).padStart(2, '0')).join('');
    return 'BT /F1 ' + (fs * 595.2756 / 990).toFixed(3) + ' Tf 1 0 0 1 ' + (x * 595.2756 / 990).toFixed(3) + ' ' + ((1400 - y) * 841.8898 / 1400).toFixed(3) + ' Tm <' + hex + '> Tj ET';
  }).join('\n');
  const tinta = 'q 0.04 0.10 0.16 rg\n' + instrucoes + '\nQ\n';
  const extra = '9 0 obj\n<</Length ' + tinta.length + '>>\nstream\n' + tinta + 'endstream\nendobj\n';
  const offsets = [16, 62, 114, 5812, 5851, 5948, 6050, 27301].concat(base.length);
  const xref = 'xref\n0 10\n0000000000 65535 f \n' + offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<</Size 10/Root 1 0 R>>\nstartxref\n' + (base.length + extra.length) + '\n%%EOF\n';
  return { pdf: Buffer.concat([base, Buffer.from(extra, 'utf8'), Buffer.from(xref, 'utf8')]) };
}
