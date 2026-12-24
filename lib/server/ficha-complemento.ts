// Completa ou corrige uma ficha do Areias do Sul já recebida, pela Íris, enquanto ela ainda pode ir para
// assinatura. Ficha registrada pela equipe: qualquer campo. Ficha enviada pelo cliente: só o que ele deixou em
// branco e os dados da imobiliária (torre, gerente, corretor), porque o que ele declarou é dele.
// Os valores (parte 04) seguem em definir_valores. As respostas não trazem dados pessoais.
import { getServerSupabase } from './supabase.js';
import { pendenciasAreias } from './areias-obrigatorios.js';
import { conferenciaAreias } from './areias-conferencia.js';
import { pdfAreias } from './areias-pdf.js';
import { fichaCompleta } from './areias-valores.js';
import { lerVenda, podeAprovar, type Resultado } from './assinatura.js';
import { CONFIRMAM, GERAIS, ehFichaAreias, geraisEmBranco, lerFicha, mesmaPessoa, visivel } from './ficha-equipe.js';

const DA_IMOBILIARIA = new Set(['torre', 'gerente', 'corretor']);
const vazio = (v: unknown) => !String(v ?? '').trim();
const rotulo = (k: string) => GERAIS[k] ?? (k.startsWith('titular.') ? '1º proponente: ' : '2º proponente: ') + k.split('.')[1];
const erro = (status: number, code: string, error: string, extra: Record<string, unknown> = {}): Resultado =>
  ({ status, corpo: { success: false, code, error, ...extra } });

export async function completarFicha(vendaId: string, texto: unknown, por: string, apenasConferir: boolean): Promise<Resultado> {
  if (!apenasConferir && !CONFIRMAM.has(por)) return erro(400, 'sem_confirmacao', 'Informe quem confirmou a mudança.');
  const lida = lerFicha(texto, true);
  if ('erro' in lida) return erro(400, 'ficha_invalida', lida.erro);
  if ('unidade' in lida.ficha) return erro(400, 'unidade', 'A unidade vem da venda e não muda por aqui.');
  const v = await lerVenda(vendaId);
  if (!v) return erro(404, 'nao_encontrada', 'Venda não encontrada.');
  if (!ehFichaAreias(v.empreendimento_nome)) return erro(409, 'empreendimento', 'Este modelo de ficha é só do Residencial Areias do Sul.');
  const motivo = podeAprovar(v, Date.now());
  if (motivo) return erro(409, 'nao_pode_completar', motivo);

  const atual = v.dados.areias as Record<string, string>;
  const mudou = Object.keys(lida.ficha).filter(k => lida.ficha[k] !== String(atual[k] ?? '').trim());
  if (!mudou.length) return erro(409, 'nada_mudou', 'A ficha já está com esses dados.');
  if (atual.confirmacao !== 'equipe') {
    const doCliente = mudou.filter(k => !DA_IMOBILIARIA.has(k) && !vazio(atual[k])).map(rotulo);
    if (doCliente.length) return erro(409, 'declarado_pelo_cliente', 'Estes dados foram enviados pelo próprio cliente e não mudam por aqui: ' + doCliente.join(', ') + '.');
  }
  if (mudou.includes('titular.nome') && !mesmaPessoa(v.cliente_nome, lida.ficha['titular.nome'])) {
    return erro(409, 'cliente_diferente', 'O nome não é o do cliente desta venda. Confira se é a venda certa.');
  }
  const nova: Record<string, string> = { ...atual };
  for (const k of mudou) { if (lida.ficha[k]) nova[k] = lida.ficha[k]; else delete nova[k]; }

  // Só barra o que esta mudança piora: um problema antigo não impede corrigir outro campo.
  const referencia = v.enviada_em ? new Date(v.enviada_em) : new Date();
  const examinar = (f: Record<string, string>) => {
    const completa = fichaCompleta({ ...v.dados, areias: f }) as Record<string, string>;
    const pdf = pdfAreias(completa);
    return { faltam: pendenciasAreias(f, { semValores: true }), pontos: conferenciaAreias(completa, referencia).map(p => p.texto),
      pdf: 'problemas' in pdf ? pdf.problemas : [] };
  };
  const antes = examinar(atual), depois = examinar(nova);
  const faltam = depois.faltam.filter(x => !antes.faltam.includes(x));
  const pontos = depois.pontos.filter(x => !antes.pontos.includes(x));
  // Os problemas do PDF citam o texto do campo: não voltam na resposta.
  if (depois.pdf.some(x => !antes.pdf.includes(x))) pontos.push('um dos textos não cabe na linha do formulário ou tem um caractere que ele não aceita, abrevie');
  if (faltam.length || pontos.length) {
    return erro(400, 'mudanca_invalida', 'A mudança não pode ser gravada: ' + [...faltam.map(x => 'falta ' + x), ...pontos].slice(0, 3).join('; ') + '.', { faltam, pontos });
  }

  const mudancas = mudou.map(k => ({ campo: rotulo(k),
    antes: vazio(atual[k]) ? 'em branco' : k in GERAIS ? visivel(String(atual[k])) : 'preenchido',
    depois: !lida.ficha[k] ? 'em branco' : k in GERAIS ? visivel(lida.ficha[k]) : 'novo dado' }));
  const emBranco = geraisEmBranco(nova);
  if (apenasConferir) return { status: 200, corpo: { success: true, gravado: false, mudancas, emBranco } };
  const anteriores = Array.isArray(v.dados.ajustes) ? v.dados.ajustes : [];
  const ajustes = [...anteriores, { por, em: new Date().toISOString(), campos: mudou }].slice(-50);
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .update({ dados: { ...v.dados, areias: nova, ajustes } })
    .eq('id', v.id).eq('status', v.status).eq('atualizado_em', v.atualizado_em)
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).select('id').maybeSingle();
  if (error) throw error;
  if (!data) return erro(409, 'venda_mudou', 'A venda mudou agora há pouco. Consulte de novo e repita.');
  return { status: 200, corpo: { success: true, gravado: true, mudancas, emBranco } };
}
