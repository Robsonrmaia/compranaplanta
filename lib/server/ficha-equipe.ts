// Ficha do Areias do Sul transcrita pela equipe (Íris), quando o cliente preencheu fora do link,
// por exemplo num PDF ou papel. Entra na venda que já existe, como se tivesse chegado pelo convite, mas fica
// marcada: dados.areias.confirmacao = 'equipe' e dados.origemFicha diz quem confirmou e quando. O cliente
// confere tudo ao assinar no ClickSign. A parte 04 (valores) continua em definir_valores.
// As respostas nunca trazem CPF, RG, renda ou endereço: só o que falta, o que corrigir e um resumo mascarado.
import { getServerSupabase } from './supabase.js';
import { pendenciasAreias, temSegundo } from './areias-obrigatorios.js';
import { conferenciaAreias } from './areias-conferencia.js';
import { semValores } from './areias-valores.js';
import { soDigitos } from '../shared/cpf.js';
import { lerVenda, type Resultado } from './assinatura.js';

export const REGIMES = ['Comunhão parcial de bens', 'Comunhão universal de bens', 'Separação total de bens', 'União estável'];
const PESSOA = ('nome escolaridade estado nacionalidade naturalidade nascimento regime rg orgaoEmissor cpf profissao renda empresa '
  + 'admissao banco ag conta logradouro numero complemento bairro cep cidade telefone whatsapp email').split(' ');
const CAMPOS = new Set(['unidade', 'torre', 'gerente', 'corretor', ...['titular.', 'conjuge.'].flatMap(p => PESSOA.map(c => p + c))]);
const CONFIRMAM = new Set(['gisele', 'robson']);

const semAcento = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const palavras = (v: unknown) => semAcento(String(v ?? '')).split(/[^\p{L}]+/u).filter(p => p.length > 2);

/** DD/MM/AAAA vira AAAA-MM-DD, o formato da ficha. Outros textos passam e a conferência aponta. */
function dataIso(v: string) {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
}

/** Lê o texto JSON da ficha. Só os campos pessoais conhecidos passam; o resto é recusado. */
export function lerFicha(texto: unknown): { ficha: Record<string, string> } | { erro: string } {
  let bruto: unknown;
  try { bruto = JSON.parse(String(texto ?? '')); } catch { return { erro: 'Ficha em formato inválido.' }; }
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { erro: 'Ficha em formato inválido.' };
  const ficha: Record<string, string> = {};
  for (const [k, v] of Object.entries(bruto)) {
    if (!CAMPOS.has(k)) return { erro: 'A ficha tem um campo desconhecido.' };
    if (typeof v !== 'string' || v.length > 200 || /[<>\x00-\x1f\x7f]/.test(v)) return { erro: 'A ficha tem um texto inválido ou grande demais.' };
    const t = v.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (k.endsWith('.nascimento')) ficha[k] = dataIso(t);
    else if (k.endsWith('.regime')) {
      const r = REGIMES.find(x => semAcento(x) === semAcento(t) || semAcento(x).startsWith(semAcento(t)));
      if (!r) return { erro: 'Regime de comunhão desconhecido. Use: ' + REGIMES.join(', ') + '.' };
      ficha[k] = r;
    } else ficha[k] = t;
  }
  return { ficha };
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
  return { unidade: f.unidade || null, corretor: f.corretor || null, gerente: f.gerente || null, titular: pessoa('titular'), segundo: temSegundo(f) ? pessoa('conjuge') : null };
}

/** Confere (sem gravar) ou grava a ficha transcrita pela equipe. Só grava completa, coerente e confirmada. */
export async function fichaPelaEquipe(vendaId: string, texto: unknown, por: string, apenasConferir: boolean): Promise<Resultado> {
  if (!apenasConferir && !CONFIRMAM.has(por)) return { status: 400, corpo: { success: false, error: 'Informe quem confirmou a ficha.' } };
  const lida = lerFicha(texto);
  if ('erro' in lida) return { status: 400, corpo: { success: false, code: 'ficha_invalida', error: lida.erro } };
  const v = await lerVenda(vendaId);
  if (!v) return { status: 404, corpo: { success: false, error: 'Venda não encontrada.' } };
  if (!['residencial areias do sul', 'areias do sul'].includes(semAcento(String(v.empreendimento_nome ?? '')))) {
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
  const pontos = conferenciaAreias(ficha).map(p => p.texto);
  const pronta = !faltam.length && !pontos.length;
  const resumo = resumoFicha(ficha);
  if (apenasConferir) return { status: 200, corpo: { success: true, gravado: false, pronta, faltam, pontos, resumo } };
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
