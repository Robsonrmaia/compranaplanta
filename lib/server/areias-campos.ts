// Campos da ficha do Areias do Sul: nomes para mostrar, o que ficou em branco e o que não cabe no formulário.
import { pdfAreias } from './areias-pdf.js';
import { temSegundo } from './areias-obrigatorios.js';

const PESSOA = ('nome escolaridade estado nacionalidade naturalidade nascimento regime rg orgaoEmissor cpf profissao renda empresa '
  + 'admissao banco ag conta logradouro numero complemento bairro cep cidade telefone whatsapp email').split(' ');
/** Dados gerais, fora das pessoas e dos valores. Aparecem no resumo, menos os "especificar" (podem ter endereço ou telefone). */
export const GERAIS: Record<string, string> = { torre: 'torre', gerente: 'gerente', corretor: 'corretor',
  hora: 'melhor horário de contato', meio: 'melhor meio de contato', destino: 'endereço de correspondência',
  extrahora: 'horário (especificar)', extrameio: 'meio de contato (especificar)', extradestino: 'correspondência (especificar)',
  local: 'local', data: 'data da proposta' };
export const CAMPOS = new Set(['unidade', ...Object.keys(GERAIS), ...['titular.', 'conjuge.'].flatMap(p => PESSOA.map(c => p + c))]);
/** Texto de um dado geral para mostrar: opções separadas por vírgula, data em DD/MM/AAAA e nada dos campos livres. */
export const visivel = (k: string, v: string) => (k.startsWith('extra') ? 'preenchido' : k === 'data' ? v.split('-').reverse().join('/') : v.replaceAll('|', ', '));
export const rotulo = (k: string) => GERAIS[k] ?? (k === 'unidade' ? k : k === 'obs' ? 'observações' : (k.startsWith('titular.') ? '1º proponente: ' : '2º proponente: ') + k.split('.')[1]);
/** O que impede montar o PDF, por campo e com o motivo. O texto do campo não volta na resposta. */
export function naoCabem(f: Record<string, unknown>): string[] {
  const falha = (x: Record<string, unknown>) => { const r = pdfAreias(x); return 'problemas' in r ? r.problemas : []; };
  if (!falha(f).length) return [];
  const motivo = (nome: string, p: string[]) => nome + (p.some(x => x.startsWith('Caractere'))
    ? ': tem um símbolo que o formulário não aceita (como emoji), tire' : ': o texto não cabe no formulário, abrevie');
  const ruins: string[] = [];
  for (const k of Object.keys(f)) {
    if (!CAMPOS.has(k) && k !== 'obs') continue;
    const p = falha({ [k]: f[k] });
    if (p.length) ruins.push(motivo(rotulo(k), p));
  }
  // Endereço e complemento dividem a mesma linha: podem caber sozinhos e não caber juntos.
  for (const p of ['titular.', 'conjuge.']) {
    const [l, c] = [p + 'logradouro', p + 'complemento'];
    if (f[l] && f[c] && !falha({ [l]: f[l] }).length && !falha({ [c]: f[c] }).length && falha({ [l]: f[l], [c]: f[c] }).length) {
      ruins.push(rotulo(l) + ' com complemento: o texto não cabe no formulário, abrevie');
    }
  }
  return ruins.length ? ruins : ['a ficha tem um valor que o formulário não aceita: confira parcelas e textos'];
}

const OPCIONAIS: Record<string, string> = { escolaridade: 'escolaridade', naturalidade: 'naturalidade', empresa: 'empresa', admissao: 'tempo de admissão',
  banco: 'banco', ag: 'agência', conta: 'conta', telefone: 'telefone residencial' };
const OPCIONAIS_2: Record<string, string> = { ...OPCIONAIS, estado: 'estado civil', nacionalidade: 'nacionalidade', renda: 'renda', logradouro: 'endereço',
  numero: 'número', bairro: 'bairro', cep: 'CEP', cidade: 'cidade' };
/** Dados opcionais das pessoas que ficaram em branco: não impedem nada, mas a equipe precisa ver antes de assinar. */
export function opcionaisEmBranco(f: Record<string, unknown>): string[] {
  const faltam = (pre: string, nome: string, lista: Record<string, string>) => {
    const x = Object.keys(lista).filter(c => !String(f[pre + c] ?? '').trim()).map(c => lista[c]);
    return x.length ? [nome + ': ' + x.join(', ')] : [];
  };
  return [...faltam('titular.', '1º proponente', OPCIONAIS), ...(temSegundo(f) ? faltam('conjuge.', '2º proponente', OPCIONAIS_2) : [])];
}

/** Dados gerais sem preencher, para a equipe não descobrir a falta só no PDF. */
export const geraisEmBranco = (f: Record<string, unknown>) =>
  Object.entries(GERAIS).filter(([k]) => !k.startsWith('extra') && !String(f[k] ?? '').trim() && !String(f['extra' + k] ?? '').trim()).map(([, r]) => r);
