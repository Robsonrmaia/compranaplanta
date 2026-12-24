// Completa ou corrige uma ficha do Areias do Sul já recebida, pela Íris, enquanto ela ainda pode ir para
// assinatura. Ficha registrada pela equipe: qualquer campo. Ficha enviada pelo cliente: só o que ele deixou em
// branco e os dados da imobiliária (torre, gerente, corretor), porque o que ele declarou é dele.
// O que a equipe preencheu numa ficha do cliente pode ser corrigido depois (dados.camposEquipe).
// Os valores (parte 04) seguem em definir_valores. As respostas não trazem dados pessoais completos.
import { getServerSupabase } from './supabase.js';
import { casalAreias, pendenciasAreias, temSegundo } from './areias-obrigatorios.js';
import { conferenciaAreias } from './areias-conferencia.js';
import { fichaCompleta } from './areias-valores.js';
import { lerVenda, podeAprovar, type Resultado } from './assinatura.js';
import { soDigitos } from '../shared/cpf.js';
import { GERAIS, geraisEmBranco, naoCabem, rotulo, visivel } from './areias-campos.js';
import { CONFIRMAM, ehFichaAreias, lerFicha, mesmaPessoa, outraUnidade } from './ficha-equipe.js';

const DA_IMOBILIARIA = new Set(['torre', 'gerente', 'corretor']);
const vazio = (v: unknown) => !String(v ?? '').trim();
/** O suficiente para a pessoa conferir antes do sim, sem o dado completo. */
function mostrar(k: string, v: unknown, novo = false) {
  if (vazio(v)) return 'em branco';
  const t = String(v).trim();
  if (k in GERAIS) return visivel(k, t);
  if (/\.(nome|estado|regime)$/.test(k)) return t;
  if (/\.(cpf|whatsapp|telefone)$/.test(k)) return 'final ' + soDigitos(t).slice(k.endsWith('cpf') ? -2 : -4);
  if (k.endsWith('.email')) return t.toLowerCase().replace(/^(.).*(@.*)$/, '$1…$2');
  return novo ? 'novo dado, confira no PDF depois de gravar' : 'preenchido';
}
const erro = (status: number, code: string, error: string, extra: Record<string, unknown> = {}): Resultado =>
  ({ status, corpo: { success: false, code, error, ...extra } });

export type Complemento = { ficha: unknown; soEmBranco?: unknown; versao?: unknown; clienteAutorizou?: unknown };

/**
 * conferir devolve a versão da venda; gravar exige a mesma, para o sim valer só para o que foi mostrado.
 * clienteAutorizou: o próprio cliente pediu a correção do que declarou; fica registrado, e ele confere ao assinar.
 * soEmBranco (print de uma ficha já gravada): usa só o que falta e ignora o que já está preenchido.
 */
export async function completarFicha(vendaId: string, entrada: Complemento, por: string, apenasConferir: boolean): Promise<Resultado> {
  if (!apenasConferir && !CONFIRMAM.has(por)) return erro(400, 'sem_confirmacao', 'Informe quem confirmou a mudança.');
  const lida = lerFicha(entrada.ficha, entrada.soEmBranco === true ? { tolerante: true } : { vazios: true });
  if ('erro' in lida) return erro(400, 'ficha_invalida', lida.erro);
  const v = await lerVenda(vendaId);
  if (!v) return erro(404, 'nao_encontrada', 'Venda não encontrada.');
  // No print, a unidade serve só para conferir se é a ficha certa.
  const avisosPrint = entrada.soEmBranco === true ? outraUnidade(lida.ficha.unidade, v.unidade_rotulo) : [];
  if (entrada.soEmBranco === true && v.unidade_rotulo?.trim()) delete lida.ficha.unidade;
  if ('unidade' in lida.ficha && v.unidade_rotulo?.trim()) return erro(400, 'unidade', 'A unidade vem da venda e não muda por aqui.');
  if (!ehFichaAreias(v.empreendimento_nome)) return erro(409, 'empreendimento', 'Este modelo de ficha é só do Residencial Areias do Sul.');
  const motivo = ['enviada', 'em_analise'].includes(v.status) ? podeAprovar(v, Date.now()) : 'Esta venda não aceita mais mudanças na ficha.';
  if (motivo) return erro(409, 'nao_pode_completar', motivo);

  if (!apenasConferir && entrada.versao !== v.atualizado_em) return erro(409, 'venda_mudou', 'A venda mudou depois da conferência. Confira de novo antes de gravar.');
  if (lida.ficha['titular.nome'] && !mesmaPessoa(v.cliente_nome, lida.ficha['titular.nome'])) {
    return erro(409, 'cliente_diferente', 'O nome não é o do cliente desta venda. Confira se é a venda certa.');
  }

  const atual = v.dados.areias as Record<string, string>;
  // Nome do 2º proponente vazio é o pedido para retirá-lo, mesmo que só haja dados soltos dele.
  const retirar = lida.ficha['conjuge.nome'] === '' && temSegundo(atual) && !casalAreias(lida.ficha['titular.estado'] ?? atual['titular.estado']);
  const mudou = Object.keys(lida.ficha).filter(k => lida.ficha[k] !== String(atual[k] ?? '').trim() && (entrada.soEmBranco !== true || vazio(atual[k])));
  if (lida.ficha['conjuge.nome'] === '' && temSegundo(atual) && !retirar) {
    return erro(409, 'casal', 'Titular casado(a) ou em união estável precisa do 2º proponente na ficha. Se o estado civil estiver errado, corrija-o junto.');
  }
  if (!mudou.length && !retirar) return erro(409, 'nada_mudou', 'A ficha já está com esses dados.', { naoLidos: lida.naoLidos, avisos: avisosPrint });
  const daEquipe = new Set<string>(Array.isArray(v.dados.camposEquipe) ? v.dados.camposEquipe : []);
  const autorizado = entrada.clienteAutorizou === true;
  if (atual.confirmacao !== 'equipe' && !autorizado) {
    const doCliente = mudou.filter(k => !DA_IMOBILIARIA.has(k) && !daEquipe.has(k) && !vazio(atual[k])).map(rotulo);
    if (doCliente.length) return erro(409, 'declarado_pelo_cliente', 'Estes dados foram enviados pelo próprio cliente: ' + doCliente.join(', ') + '. Só mudam se ele mesmo pediu a correção: confirme com ele e repita informando que o cliente autorizou.');
  }
  const nova: Record<string, string> = { ...atual };
  for (const k of mudou) { if (lida.ficha[k]) nova[k] = lida.ficha[k]; else delete nova[k]; }
  const avisos: string[] = [...avisosPrint];
  if (!temSegundo(atual) && temSegundo(nova)) avisos.push('A proposta passa a ter um 2º proponente, que também vai assinar.');
  if (retirar) {
    const doCliente = atual.confirmacao === 'equipe' || autorizado ? [] : Object.keys(atual).filter(k => k.startsWith('conjuge.') && !vazio(atual[k]) && !daEquipe.has(k));
    if (doCliente.length) return erro(409, 'declarado_pelo_cliente', 'O cliente informou dados do 2º proponente: ele só sai se o próprio cliente pediu: confirme com ele e repita informando que o cliente autorizou.');
    // Sem 2º proponente, o que sobrou dele sairia impresso sem assinatura.
    for (const k of Object.keys(nova)) if (k.startsWith('conjuge.')) { delete nova[k]; if (!mudou.includes(k)) mudou.push(k); }
    avisos.push('A proposta deixa de ter 2º proponente: todos os dados dele saem da ficha.');
  }

  // Só barra o que esta mudança piora: um problema antigo não impede corrigir outro campo.
  const referencia = v.enviada_em ? new Date(v.enviada_em) : new Date();
  const examinar = (f: Record<string, string>) => {
    const completa = fichaCompleta({ ...v.dados, areias: f }) as Record<string, string>;
    return { faltam: pendenciasAreias(f, { semValores: true }),
      pontos: [...conferenciaAreias(completa, referencia).map(p => p.texto), ...naoCabem(f)] };
  };
  const antes = examinar(atual), depois = examinar(nova);
  const faltam = depois.faltam.filter(x => !antes.faltam.includes(x));
  const pontos = depois.pontos.filter(x => !antes.pontos.includes(x));
  if (faltam.length || pontos.length) {
    // Print de ficha já gravada: um dado de pessoa mal lido não derruba a parte 03 e os outros dados gerais.
    const gerais = Object.fromEntries(Object.entries(lida.ficha).filter(([k]) => k in GERAIS));
    if (entrada.soEmBranco === true && mudou.some(k => !(k in GERAIS)) && mudou.some(k => k in GERAIS)) {
      const r = await completarFicha(vendaId, { ...entrada, ficha: JSON.stringify(gerais) }, por, apenasConferir);
      // A segunda leitura não leva a unidade: o aviso dela vem daqui.
      if (avisosPrint.length) r.corpo.avisos = [...avisosPrint, ...((r.corpo.avisos as string[] | undefined) ?? [])];
      if (r.status === 200) r.corpo.naoLidos = [...new Set([...lida.naoLidos, ...mudou.filter(k => !(k in GERAIS)).map(rotulo)])];
      return r;
    }
    return erro(400, 'mudanca_invalida', 'A mudança não pode ser gravada: ' + [...faltam.map(x => 'falta ' + x), ...pontos].slice(0, 3).join('; ') + '.', { faltam, pontos });
  }

  const mudancas = mudou.map(k => ({ campo: rotulo(k), antes: mostrar(k, atual[k]), depois: mostrar(k, nova[k], true) }));
  const emBranco = geraisEmBranco(nova);
  if (apenasConferir) return { status: 200, corpo: { success: true, gravado: false, mudancas, avisos, emBranco, naoLidos: lida.naoLidos, versao: v.atualizado_em } };
  const anteriores = Array.isArray(v.dados.ajustes) ? v.dados.ajustes : [];
  const ajustes = [...anteriores, { por, em: new Date().toISOString(), campos: mudou, ...(autorizado ? { clienteAutorizou: true } : {}),
    // O valor antigo fica só no banco, para desfazer um engano; sai junto com os dados na eliminação.
    antes: Object.fromEntries(mudou.filter(k => !vazio(atual[k])).map(k => [k, atual[k]])) }].slice(-50);
  const camposEquipe = [...new Set([...daEquipe, ...(atual.confirmacao === 'equipe' ? [] : mudou.filter(k => !DA_IMOBILIARIA.has(k) && vazio(atual[k])))])];
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .update({ dados: { ...v.dados, areias: nova, ajustes, ...(camposEquipe.length ? { camposEquipe } : {}) } })
    .eq('id', v.id).eq('status', v.status).eq('atualizado_em', v.atualizado_em)
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).select('id').maybeSingle();
  if (error) throw error;
  if (!data) return erro(409, 'venda_mudou', 'A venda mudou agora há pouco. Consulte de novo e repita.');
  return { status: 200, corpo: { success: true, gravado: true, mudancas, avisos, emBranco } };
}
