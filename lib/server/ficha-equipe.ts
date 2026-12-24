// Ficha do Areias do Sul transcrita pela equipe (Íris), quando o cliente preencheu fora do link,
// por exemplo num PDF ou papel. Entra na venda que já existe, como se tivesse chegado pelo convite, mas fica
// marcada: dados.areias.confirmacao = 'equipe' e dados.origemFicha diz quem confirmou e quando. O cliente
// confere tudo ao assinar no ClickSign. A parte 04 (valores) continua em definir_valores.
// As respostas nunca trazem CPF, RG, renda ou endereço: só o que falta, o que corrigir e um resumo mascarado.
import { getServerSupabase } from './supabase.js';
import { pendenciasAreias, temSegundo } from './areias-obrigatorios.js';
import { conferenciaAreias, dataReal } from './areias-conferencia.js';
import { OPCOES } from './ajuda.js';
import { pdfAreias } from './areias-pdf.js';
import { semValores } from './areias-valores.js';
import { soDigitos } from '../shared/cpf.js';
import { lerVenda, type Resultado } from './assinatura.js';

export const REGIMES = ['Comunhão parcial de bens', 'Comunhão universal de bens', 'Separação total de bens', 'União estável'];
const PESSOA = ('nome escolaridade estado nacionalidade naturalidade nascimento regime rg orgaoEmissor cpf profissao renda empresa '
  + 'admissao banco ag conta logradouro numero complemento bairro cep cidade telefone whatsapp email').split(' ');
/** Dados gerais, fora das pessoas e dos valores. Aparecem no resumo, menos os "especificar" (podem ter endereço ou telefone). */
export const GERAIS: Record<string, string> = { torre: 'torre', gerente: 'gerente', corretor: 'corretor',
  hora: 'melhor horário de contato', meio: 'melhor meio de contato', destino: 'endereço de correspondência',
  extrahora: 'horário (especificar)', extrameio: 'meio de contato (especificar)', extradestino: 'correspondência (especificar)',
  local: 'local', data: 'data da proposta' };
const CAMPOS = new Set(['unidade', ...Object.keys(GERAIS), ...['titular.', 'conjuge.'].flatMap(p => PESSOA.map(c => p + c))]);
export const CONFIRMAM = new Set(['gisele', 'robson']);

const semAcento = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const palavras = (v: unknown) => semAcento(String(v ?? '')).split(/[^\p{L}]+/u).filter(p => p.length > 2);

/** DD/MM/AAAA vira AAAA-MM-DD, o formato da ficha. Outros textos passam e a conferência aponta. */
function dataIso(v: string) {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
}

export const ehFichaAreias = (nome: unknown) => ['residencial areias do sul', 'areias do sul'].includes(semAcento(String(nome ?? '')));
/** Texto de um dado geral para mostrar: opções separadas por vírgula, data em DD/MM/AAAA e nada dos campos livres. */
export const visivel = (k: string, v: string) => (k.startsWith('extra') ? 'preenchido' : k === 'data' ? v.split('-').reverse().join('/') : v.replaceAll('|', ', '));
export const rotulo = (k: string) => GERAIS[k] ?? (k === 'unidade' ? k : (k.startsWith('titular.') ? '1º proponente: ' : '2º proponente: ') + k.split('.')[1]);
/** Campos cujo texto não entra na linha do formulário original. Só os nomes: o texto não volta na resposta. */
export function naoCabem(f: Record<string, string>): string[] {
  if (!('problemas' in pdfAreias(f))) return [];
  const ruins = Object.keys(f).filter(k => CAMPOS.has(k) && 'problemas' in pdfAreias({ [k]: f[k] })).map(rotulo);
  // Endereço e complemento dividem a mesma linha: podem caber sozinhos e não caber juntos.
  for (const p of ['titular.', 'conjuge.']) {
    const [l, c] = [p + 'logradouro', p + 'complemento'];
    if (f[l] && f[c] && !ruins.includes(rotulo(l)) && !ruins.includes(rotulo(c)) && 'problemas' in pdfAreias({ [l]: f[l], [c]: f[c] })) ruins.push(rotulo(l) + ' com complemento');
  }
  return ruins.length ? ruins : ['ficha'];
}
/** Dados gerais sem preencher, para a equipe não descobrir a falta só no PDF. */
export const geraisEmBranco = (f: Record<string, unknown>) =>
  Object.entries(GERAIS).filter(([k]) => !k.startsWith('extra') && !String(f[k] ?? '').trim() && !String(f['extra' + k] ?? '').trim()).map(([, r]) => r);

// Como as pessoas escrevem as opções da parte 03, além do texto exato do formulário.
const APELIDOS: Record<string, Record<string, string>> = {
  hora: { comercial: 'Horário comercial' },
  meio: { 'telefone comercial': 'Fone comercial', 'telefone residencial': 'Fone residencial', email: 'E-mail' },
  destino: { 'endereco residencial': 'Residencial', 'endereco comercial': 'Comercial' },
};
/** Marcações da parte 03: uma ou mais opções do formulário, separadas por | , ; ou /. */
function lerOpcoes(campo: string, v: string): string | null {
  const achadas = v.split(/[|,;/]|\s+e\s+/i).map(x => x.trim()).filter(Boolean)
    .map(x => OPCOES[campo].find(o => semAcento(o) === semAcento(x)) ?? APELIDOS[campo][semAcento(x)]);
  return achadas.length && achadas.every(Boolean) ? OPCOES[campo].filter(o => achadas.includes(o)).join('|') : null;
}

/** Lê o texto JSON da ficha. Só os campos conhecidos passam; o resto é recusado. Com vazios, "" fica (serve para limpar).
 * Com tolerante (leitura de print), um dado geral que não deu para entender sai da ficha e volta em naoLidos, sem barrar o resto. */
export function lerFicha(texto: unknown, { vazios = false, tolerante = false } = {}): { ficha: Record<string, string>; naoLidos: string[] } | { erro: string } {
  const naoLidos: string[] = [];
  let bruto: unknown;
  try { bruto = JSON.parse(String(texto ?? '')); } catch { return { erro: 'Ficha em formato inválido.' }; }
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { erro: 'Ficha em formato inválido.' };
  const ficha: Record<string, string> = {};
  for (const [k, v] of Object.entries(bruto)) {
    if (!CAMPOS.has(k)) return { erro: 'A ficha tem um campo desconhecido.' };
    if (typeof v !== 'string' || v.length > 200 || /[<>\x00-\x1f\x7f]/.test(v)) return { erro: 'A ficha tem um texto inválido ou grande demais.' };
    const t = v.replace(/\s+/g, ' ').trim();
    if (!t) { if (vazios) ficha[k] = ''; continue; }
    if (k.endsWith('.nascimento')) ficha[k] = dataIso(t);
    else if (k.endsWith('.regime')) {
      const r = REGIMES.find(x => semAcento(x) === semAcento(t) || semAcento(x).startsWith(semAcento(t)));
      if (!r && tolerante) { naoLidos.push(rotulo(k)); continue; }
      if (!r) return { erro: 'Regime de comunhão desconhecido. Use: ' + REGIMES.join(', ') + '.' };
      ficha[k] = r;
    } else if (k in APELIDOS) {
      const o = lerOpcoes(k, t);
      if (!o && tolerante) { naoLidos.push(GERAIS[k]); continue; }
      if (!o) return { erro: `Opção desconhecida em ${GERAIS[k]}. Use: ${OPCOES[k].join(', ')}.` };
      ficha[k] = o;
    } else if (k === 'data') {
      if (!dataReal(dataIso(t)) && tolerante) { naoLidos.push(GERAIS[k]); continue; }
      if (!dataReal(dataIso(t))) return { erro: 'Data da proposta inválida. Use DD/MM/AAAA.' };
      ficha[k] = dataIso(t);
    } else ficha[k] = t;
  }
  return { ficha, naoLidos };
}

/** O nome da ficha é o da venda? Todas as palavras do nome mais curto precisam estar no outro. */
export function mesmaPessoa(venda: unknown, ficha: unknown) {
  const [a, b] = [palavras(venda), palavras(ficha)].sort((x, y) => x.length - y.length);
  return a.length > 0 && a[0] === b[0] && a.every(p => b.includes(p));
}

/** Resumo sem documentos, para quem pediu conferir se é a pessoa certa. */
export function resumoFicha(f: Record<string, string>) {
  const pessoa = (p: string) => ({
    nome: f[p + '.nome'] || null, estadoCivil: f[p + '.estado'] || null,
    cpf: f[p + '.cpf'] ? 'Final ' + soDigitos(f[p + '.cpf']).slice(-2) : null,
    celular: f[p + '.whatsapp'] ? 'Final ' + soDigitos(f[p + '.whatsapp']).slice(-4) : null,
  });
  return { unidade: f.unidade || null, corretor: f.corretor || null, gerente: f.gerente || null, titular: pessoa('titular'), segundo: temSegundo(f) ? pessoa('conjuge') : null,
    outras: Object.fromEntries(Object.entries(GERAIS).filter(([k]) => f[k] && k !== 'corretor' && k !== 'gerente').map(([k, r]) => [r, visivel(k, f[k])])),
    emBranco: geraisEmBranco(f) };
}

/** Confere (sem gravar) ou grava a ficha transcrita pela equipe. Só grava completa, coerente e confirmada. */
export async function fichaPelaEquipe(vendaId: string, texto: unknown, por: string, apenasConferir: boolean): Promise<Resultado> {
  if (!apenasConferir && !CONFIRMAM.has(por)) return { status: 400, corpo: { success: false, error: 'Informe quem confirmou a ficha.' } };
  const lida = lerFicha(texto, { tolerante: true });
  if ('erro' in lida) return { status: 400, corpo: { success: false, code: 'ficha_invalida', error: lida.erro } };
  const v = await lerVenda(vendaId);
  if (!v) return { status: 404, corpo: { success: false, error: 'Venda não encontrada.' } };
  if (!ehFichaAreias(v.empreendimento_nome)) {
    return { status: 409, corpo: { success: false, code: 'empreendimento', error: 'Este modelo de ficha é só do Residencial Areias do Sul.' } };
  }
  if (v.status !== 'aguardando_cliente' || v.dados?.areias) {
    return { status: 409, corpo: { success: false, code: 'ja_recebida', error: 'Esta venda já tem ficha recebida ou não aceita mais ficha.' } };
  }
  const ficha = semValores(lida.ficha) as Record<string, string>;
  if (v.unidade_rotulo?.trim()) ficha.unidade = v.unidade_rotulo;
  if (ficha['titular.nome'] && !mesmaPessoa(v.cliente_nome, ficha['titular.nome'])) {
    return { status: 409, corpo: { success: false, code: 'cliente_diferente', error: 'O nome da ficha não é o do cliente desta venda. Confira se é a venda certa.' } };
  }
  const faltam = pendenciasAreias(ficha, { semValores: true });
  const pontos = [...conferenciaAreias(ficha).map(p => p.texto), ...naoCabem(ficha).map(x => x + ': o texto não cabe no formulário, abrevie')];
  const pronta = !faltam.length && !pontos.length;
  const resumo = resumoFicha(ficha);
  if (apenasConferir) return { status: 200, corpo: { success: true, gravado: false, pronta, faltam, pontos, naoLidos: lida.naoLidos, resumo } };
  if (!pronta) return { status: 400, corpo: { success: false, code: 'ficha_incompleta', faltam, pontos, error: 'A ficha ainda não pode ser gravada: complete ou corrija os pontos.' } };
  const agora = new Date().toISOString();
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .update({ dados: { ...v.dados, areias: { ...ficha, confirmacao: 'equipe' }, origemFicha: { meio: 'equipe', confirmadoPor: por, em: agora } },
      status: 'enviada', enviada_em: agora })
    .eq('id', v.id).eq('status', 'aguardando_cliente').eq('atualizado_em', v.atualizado_em)
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).select('id').maybeSingle();
  if (error) throw error;
  if (!data) return { status: 409, corpo: { success: false, code: 'venda_mudou', error: 'A venda mudou agora há pouco. Consulte de novo e repita.' } };
  return { status: 200, corpo: { success: true, gravado: true, resumo } };
}
