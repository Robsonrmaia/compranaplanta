// Envio da proposta do Areias do Sul para assinatura no ClickSign, depois da aprovação da Gisele.
//
// Fluxo: a Gisele aprova (painel ou Íris) → o app confere a ficha gravada, gera o PDF no servidor,
// reserva a venda (status em_analise + dados.assinatura) e chama o webhook privado do n8n
// (COMPRA_ASSINATURA_URL, cabeçalho X-Compra-Assinatura). O n8n confirma a reserva no retorno
// (/api/assinatura, etapa "iniciada") antes de criar o documento; assim um envio repetido ou atrasado
// não cria dois documentos. Depois avisa "documento", "enviada" ou "falhou". Assinam os proponentes
// (titular e, quando houver, o 2º proponente/cônjuge), com verificação pelo WhatsApp.
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { getServerSupabase } from './supabase.js';
import { logErro } from './log.js';
import { origemEsperada } from './session.js';
import { mascararCpf } from '../shared/cpf.js';
import { celularBr } from '../shared/celular.js';
import { pendenciasAreias, temSegundo } from './areias-obrigatorios.js';
import { conferenciaAreias } from './areias-conferencia.js';
import { pdfAreias } from './areias-pdf.js';
import { conferirPlano, fichaCompleta, montarPlano, resumoPlano, semValores, soValores, type EntradaValores } from './areias-valores.js';
import { geraisEmBranco, naoCabem, opcionaisEmBranco } from './areias-campos.js';

export type Etapa = 'enviando' | 'iniciada' | 'documento' | 'enviada' | 'falhou' | 'assinada';
export type Assinatura = {
  estado: Etapa; tentativa: string; aprovadaPor: string; aprovadaEm: string; atualizadaEm: string;
  documento?: string; erro?: string;
  /** Em que etapa estava quando falhou. Só falha antes de o n8n começar ("enviando") libera novo envio. */
  falhouEm?: Etapa;
  /** A Gisele conferiu no ClickSign e liberou um novo envio. */
  liberadaEm?: string;
  /** Último aviso do ClickSign que não é a assinatura de todos (recusa, prazo, cancelamento ou encerramento manual). */
  ocorrencia?: { tipo: Ocorrencia; em: string };
  /** Avisos do ClickSign já repassados à equipe: a repetição do mesmo não avisa de novo. */
  avisados?: string[];
  /** Documentos de envios anteriores, substituídos depois que a equipe liberou outro. */
  anteriores?: string[];
};
export type Ocorrencia = 'refusal' | 'deadline' | 'cancel' | 'close';
export type EventoClicksign = 'auto_close' | Ocorrencia;
export type Signatario = { nome: string; cpf: string; nascimento: string; celular: string; email: string; papel: 'titular' | 'segundo' };

/** Sem retorno do n8n depois deste prazo, a Gisele pode aprovar de novo (o retorno antigo é recusado). */
export const PRAZO_SEM_RETORNO_MS = 10 * 60 * 1000;
const APROVADORES = new Set(['gisele', 'robson', 'painel']);

const txt = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function signatariosAreias(f: Record<string, unknown>): Signatario[] {
  const pessoa = (pre: string, papel: Signatario['papel']): Signatario => ({
    nome: txt(f[pre + '.nome']).replace(/\s+/g, ' '), cpf: mascararCpf(txt(f[pre + '.cpf'])), nascimento: txt(f[pre + '.nascimento']),
    celular: celularBr(txt(f[pre + '.whatsapp'])), email: txt(f[pre + '.email']).toLowerCase(), papel,
  });
  return [pessoa('titular', 'titular'), ...(temSegundo(f) ? [pessoa('conjuge', 'segundo')] : [])];
}

/** Para mostrar antes de confirmar: nome, papel e só o final do celular e o domínio do e-mail. */
export const signatarioVisivel = (s: Signatario) => ({
  nome: s.nome, papel: s.papel === 'titular' ? '1º proponente' : '2º proponente', celular: 'Final ' + s.celular.slice(-4),
  email: s.email.replace(/^(.).*(@.*)$/, '$1…$2'),
});

/** O que impede o envio. Vazia = pode enviar. */
export function impedimentos(f: Record<string, unknown>, referencia: Date): string[] {
  const faltam = pendenciasAreias(f);
  if (faltam.length) return faltam.map(x => 'Falta ' + x);
  const pontos = conferenciaAreias(f, referencia).map(p => p.texto);
  if (pontos.length) return pontos;
  return naoCabem(f);
}

type Venda = { id: string; status: string; atualizado_em: string; enviada_em: string | null; unidade_rotulo: string | null; empreendimento_nome?: string; cliente_nome?: string; dados: any };

export async function lerVenda(vendaId: string): Promise<Venda | null> {
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .select('id, status, atualizado_em, enviada_em, unidade_rotulo, empreendimento_nome, cliente_nome, dados').eq('id', vendaId)
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).maybeSingle();
  if (error) throw error;
  return (data as Venda) || null;
}

/** O documento não recebe mais assinaturas e nem todos assinaram: um novo envio pode ser liberado. Recusa não encerra. */
const encerrada = (a: Assinatura) => a.estado !== 'assinada' && ['cancel', 'deadline', 'close'].includes(a.ocorrencia?.tipo ?? '');

/** Situação para o painel e para a Íris, sem dados pessoais. */
export function situacaoAssinatura(a: Assinatura | null | undefined, agora = Date.now()) {
  if (!a || typeof a !== 'object') return null;
  const parada = (a.estado === 'enviando' || a.estado === 'iniciada' || a.estado === 'documento') && agora - Date.parse(a.atualizadaEm) > PRAZO_SEM_RETORNO_MS;
  const liberada = a.estado !== 'assinada' && !!a.liberadaEm || (a.estado === 'falhou' && a.falhouEm === 'enviando');
  // Precisa da conferência no ClickSign: começou lá e parou sem confirmar o resultado.
  const conferir = !liberada && (encerrada(a) || a.estado === 'falhou' || (a.estado === 'iniciada' && parada) || (a.estado === 'documento' && parada));
  return { estado: a.estado, aprovadaPor: a.aprovadaPor, aprovadaEm: a.aprovadaEm, atualizadaEm: a.atualizadaEm,
    comDocumento: !!a.documento, erro: a.erro || null, parada, liberada, conferir, ocorrencia: a.estado === 'assinada' ? null : a.ocorrencia?.tipo ?? null };
}

/** Pode (re)aprovar? Só sem documento criado: nunca arrisca dois documentos no ClickSign. */
export function podeAprovar(v: Venda, agora: number): string | null {
  if (!v.dados?.areias || typeof v.dados.areias !== 'object') return 'A ficha ainda não foi recebida.';
  const a: Assinatura | undefined = v.dados.assinatura;
  if (v.status === 'enviada' && !a) return null;
  if (!a) return 'A venda não está aguardando aprovação.';
  if (a.estado === 'assinada') return 'A proposta já foi assinada.';
  if (a.documento && !a.liberadaEm) return encerrada(a) ? 'O documento foi encerrado no ClickSign sem todas as assinaturas. Confira lá e libere um novo envio no painel.'
    : a.estado === 'enviada' ? 'A proposta já foi enviada para assinatura.'
    : a.estado === 'documento' && agora - Date.parse(a.atualizadaEm) <= PRAZO_SEM_RETORNO_MS ? 'O envio para assinatura está em andamento.'
    : 'O documento já existe no ClickSign, mas o envio parou. Confira no ClickSign antes de qualquer novo envio.';
  // Falha depois de o n8n começar pode ter criado o documento mesmo sem a chave ter voltado
  // (resposta perdida, prazo estourado). Só libera se falhou antes ou se a Gisele conferiu no ClickSign.
  if (a.estado === 'falhou') return a.falhouEm === 'enviando' || a.liberadaEm ? null
    : 'O envio parou depois de começar no ClickSign. Confira lá se o documento foi criado e, se não foi, libere um novo envio.';
  // Antes de o n8n confirmar o início, nada foi criado no ClickSign: sem retorno no prazo, libera.
  if (a.estado === 'enviando' && agora - Date.parse(a.atualizadaEm) > PRAZO_SEM_RETORNO_MS) return null;
  if (a.estado === 'iniciada' && agora - Date.parse(a.atualizadaEm) > PRAZO_SEM_RETORNO_MS) {
    return 'O envio começou e parou sem retorno. Confira no ClickSign antes de qualquer novo envio.';
  }
  return 'O envio para assinatura está em andamento.';
}

export async function previaAssinatura(vendaId: string) {
  const v = await lerVenda(vendaId);
  if (!v) return { encontrada: false as const };
  const motivo = podeAprovar(v, Date.now());
  const ficha = fichaCompleta(v.dados) || {};
  const referencia = v.enviada_em ? new Date(v.enviada_em) : new Date();
  const problemas = v.dados?.areias ? impedimentos(ficha, referencia) : [];
  const signatarios = v.dados?.areias ? signatariosAreias(ficha) : [];
  // Nada disto impede o envio, mas quem aprova precisa ver: depois da assinatura não dá para mudar.
  const avisos: string[] = [];
  if (signatarios.length === 2) {
    if (signatarios[0].celular && signatarios[0].celular === signatarios[1].celular) avisos.push('Os dois proponentes estão com o mesmo celular: os dois pedidos de assinatura vão para a mesma pessoa.');
    if (signatarios[0].email && signatarios[0].email === signatarios[1].email) avisos.push('Os dois proponentes estão com o mesmo e-mail.');
  }
  const valores = soValores(ficha as Record<string, string>);
  return {
    versao: v.atualizado_em, avisos, emBranco: v.dados?.areias ? geraisEmBranco(ficha) : [], opcionaisEmBranco: v.dados?.areias ? opcionaisEmBranco(ficha) : [],
    valores: Object.keys(valores).length ? resumoPlano(valores) : null,
    encontrada: true as const, podeEnviar: !motivo && !problemas.length, motivo, problemas,
    unidade: v.unidade_rotulo || txt(ficha.unidade) || null,
    signatarios: signatarios.map(signatarioVisivel),
    assinatura: situacaoAssinatura(v.dados?.assinatura),
  };
}

export function configAssinatura() {
  const url = process.env.COMPRA_ASSINATURA_URL?.trim(), token = process.env.COMPRA_ASSINATURA_TOKEN?.trim();
  if (!url || !token || token.length < 32) return null;
  try { if (new URL(url).protocol !== 'https:') return null; } catch { return null; }
  return { url, token };
}

/** Grava dados.assinatura só se a venda não mudou desde a leitura. */
async function gravar(v: Venda, assinatura: Assinatura, status?: string) {
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .update({ dados: { ...v.dados, assinatura }, ...(status ? { status } : {}) })
    .eq('id', v.id).eq('status', v.status).eq('atualizado_em', v.atualizado_em)
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).select('id').maybeSingle();
  if (error) throw error;
  return !!data;
}

export type Resultado = { status: number; corpo: Record<string, unknown> };

/** versao: a da prévia mostrada a quem aprovou. Se a venda mudou depois, a aprovação não vale. As rotas sempre exigem. */
export async function aprovarAssinatura(vendaId: string, aprovadaPor: string, req: any, versao?: string): Promise<Resultado> {
  if (!APROVADORES.has(aprovadaPor)) return { status: 400, corpo: { success: false, error: 'Informe quem aprovou.' } };
  const cfg = configAssinatura();
  if (!cfg) return { status: 503, corpo: { success: false, code: 'assinatura_nao_configurada', error: 'O envio para assinatura ainda não foi configurado.' } };
  const origem = origemEsperada(req);
  if (!origem) return { status: 400, corpo: { success: false, error: 'Origem do app desconhecida.' } };
  const v = await lerVenda(vendaId);
  if (!v) return { status: 404, corpo: { success: false, error: 'Venda não encontrada.' } };
  if (versao !== undefined && versao !== v.atualizado_em) return { status: 409, corpo: { success: false, code: 'venda_mudou', error: 'A ficha mudou depois da prévia. Veja a prévia de novo antes de enviar.' } };
  const agora = Date.now();
  const motivo = ['enviada', 'em_analise'].includes(v.status) || !v.dados?.assinatura ? podeAprovar(v, agora) : 'Esta venda não aceita mais envio para assinatura.';
  if (motivo) return { status: 409, corpo: { success: false, code: 'nao_pode_enviar', error: motivo } };
  const ficha = fichaCompleta(v.dados) as Record<string, string>;
  const problemas = impedimentos(ficha, v.enviada_em ? new Date(v.enviada_em) : new Date(agora));
  if (problemas.length) return { status: 400, corpo: { success: false, code: 'ficha_com_pendencias', problemas, error: 'A ficha precisa de ajustes antes da assinatura: ' + problemas.slice(0, 3).join('; ') + '.' } };
  const pdf = pdfAreias(ficha);
  if (!('pdf' in pdf)) return { status: 400, corpo: { success: false, error: 'Não foi possível montar o PDF.' } };

  const quando = new Date(agora).toISOString();
  const passada: Assinatura | undefined = v.dados.assinatura;
  const anteriores = [...new Set([...(passada?.anteriores ?? []), ...(passada?.documento ? [passada.documento] : [])])];
  const assinatura: Assinatura = { estado: 'enviando', tentativa: randomUUID(), aprovadaPor, aprovadaEm: quando, atualizadaEm: quando, ...(anteriores.length ? { anteriores } : {}) };
  if (!(await gravar(v, assinatura, 'em_analise'))) {
    return { status: 409, corpo: { success: false, code: 'venda_mudou', error: 'A venda mudou agora há pouco. Atualize e confira antes de aprovar.' } };
  }
  const signatarios = signatariosAreias(ficha);
  const unidade = v.unidade_rotulo || txt(ficha.unidade);
  const corpo = {
    tipo: 'proposta_areias', vendaId: v.id, tentativa: assinatura.tentativa, retorno: origem + '/api/assinatura',
    documento: {
      caminho: '/compra-na-planta/areias-do-sul-' + unidade.replace(/[^\w-]+/g, '-').slice(0, 30) + '-' + v.id.slice(0, 8) + '.pdf',
      base64: pdf.pdf.toString('base64'), prazoDias: 7,
    },
    mensagem: 'Proposta de compra do Residencial Areias do Sul, unidade ' + unidade + '. Assinatura pela Sonho & Mar Imóveis.',
    signatarios,
  };
  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), 8_000);
  try {
    const r = await fetch(cfg.url, { method: 'POST', signal: controle.signal,
      headers: { 'Content-Type': 'application/json', 'X-Compra-Assinatura': cfg.token }, body: JSON.stringify(corpo) });
    if (!r.ok) {
      // O webhook responde ao receber: sem 2xx, o fluxo não começou e pode ser aprovado de novo.
      const codigo = 'AS' + String(r.status).slice(0, 3);
      logErro('assinatura envio', { code: codigo });
      await registrarRetorno(v.id, assinatura.tentativa, 'falhou', { erro: codigo });
      return { status: 502, corpo: { success: false, error: 'O serviço de assinatura recusou o envio. Nada foi enviado ao cliente.', diagnostico: codigo } };
    }
    return { status: 202, corpo: { success: true, estado: 'enviando', signatarios: signatarios.map(signatarioVisivel) } };
  } catch (e: any) {
    // Sem resposta: talvez o n8n tenha recebido. A reserva continua; sem retorno em 10 minutos, libera nova aprovação.
    const diagnostico = logErro('assinatura envio', { code: e?.name === 'AbortError' ? 'PRAZO' : 'FALHA' });
    return { status: 202, corpo: { success: true, estado: 'enviando', incerto: true, diagnostico,
      aviso: 'O serviço de assinatura demorou a responder. Confira em alguns minutos se o envio foi feito.' } };
  } finally {
    clearTimeout(prazo);
  }
}

/**
 * Valores da proposta (parte 04), definidos pela equipe depois que o cliente envia a ficha.
 * Só enquanto a proposta pode ser aprovada para assinatura (antes do envio, ou depois de um envio liberado).
 * apenasConferir: valida e devolve o resumo sem gravar, para a Íris mostrar antes da confirmação.
 */
export async function definirValores(vendaId: string, entrada: EntradaValores, definidosPor: string, apenasConferir: boolean): Promise<Resultado> {
  if (!apenasConferir && !APROVADORES.has(definidosPor)) return { status: 400, corpo: { success: false, error: 'Informe quem confirmou os valores.' } };
  const v = await lerVenda(vendaId);
  if (!v) return { status: 404, corpo: { success: false, error: 'Venda não encontrada.' } };
  const motivo = podeAprovar(v, Date.now());
  if (motivo) return { status: 409, corpo: { success: false, code: 'nao_pode_definir', error: motivo } };
  if (!apenasConferir && entrada.versao !== v.atualizado_em) {
    return { status: 409, corpo: { success: false, code: 'venda_mudou', error: 'A venda mudou depois da conferência. Confira os valores de novo antes de gravar.' } };
  }
  const plano = montarPlano(entrada, soValores(fichaCompleta(v.dados)));
  if ('erro' in plano) return { status: 400, corpo: { success: false, code: 'plano_invalido', error: plano.erro } };
  const completa = { ...(fichaCompleta({ ...v.dados, valores: { campos: plano.campos } }) as Record<string, string>) };
  // O PDF é testado já aqui: gravar um texto que não cabe só apareceria na hora de assinar.
  const jaHavia = naoCabem(semValores(v.dados.areias));
  const pontos = [...conferirPlano(completa, v.enviada_em ? new Date(v.enviada_em) : new Date()), ...naoCabem(completa).filter(x => !jaHavia.includes(x))];
  if (pontos.length) return { status: 400, corpo: { success: false, code: 'plano_incoerente', pontos, error: 'Revise: ' + pontos.slice(0, 3).join('; ') + '.' } };
  const resumo = { ...resumoPlano(plano.campos), mudancas: plano.mudancas };
  if (apenasConferir) return { status: 200, corpo: { success: true, gravado: false, ...resumo, versao: v.atualizado_em } };
  const valores = { campos: plano.campos, definidosPor, definidosEm: new Date().toISOString() };
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .update({ dados: { ...v.dados, valores } })
    .eq('id', v.id).eq('status', v.status).eq('atualizado_em', v.atualizado_em)
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).select('id').maybeSingle();
  if (error) throw error;
  if (!data) return { status: 409, corpo: { success: false, code: 'venda_mudou', error: 'A venda mudou agora há pouco. Consulte de novo e repita.' } };
  return { status: 200, corpo: { success: true, gravado: true, ...resumo } };
}

const TRANSICOES: Record<string, Etapa[]> = {
  iniciada: ['enviando'], documento: ['iniciada'], enviada: ['iniciada', 'documento'], falhou: ['enviando', 'iniciada', 'documento'], assinada: ['enviada'],
};

/** Aplica um retorno do n8n. Só a tentativa atual e na ordem certa; a resposta diz se o n8n pode seguir. */
export async function registrarRetorno(vendaId: string, tentativa: string, etapa: string, extra: { documento?: string; erro?: string } = {}) {
  if (!TRANSICOES[etapa]) return { ok: false, motivo: 'etapa' };
  for (let i = 0; i < 2; i++) {
    const v = await lerVenda(vendaId);
    const a: Assinatura | undefined = v?.dados?.assinatura;
    if (!v || !a || a.tentativa !== tentativa) return { ok: false, motivo: 'tentativa' };
    // Repetir "iniciada" nunca autoriza: o n8n só cria o documento com a primeira confirmação.
    if (a.estado === etapa) return etapa === 'iniciada' ? { ok: false, motivo: 'repetido' } : { ok: true, repetido: true };
    // O ClickSign pode avisar a assinatura antes de o n8n terminar os retornos dele.
    if (etapa === 'enviada' && a.estado === 'assinada') return { ok: true, repetido: true };
    if (!TRANSICOES[etapa].includes(a.estado)) return { ok: false, motivo: 'ordem' };
    if (etapa === 'assinada' && extra.documento && a.documento !== extra.documento) return { ok: false, motivo: 'documento' };
    if (a.estado === 'enviando' && etapa === 'iniciada' && Date.now() - Date.parse(a.atualizadaEm) > PRAZO_SEM_RETORNO_MS) return { ok: false, motivo: 'expirada' };
    const nova: Assinatura = { ...a, estado: etapa as Etapa, atualizadaEm: new Date().toISOString(),
      ...(extra.documento && (etapa === 'documento' || etapa === 'falhou') && !a.documento ? { documento: extra.documento } : {}),
      ...(etapa === 'falhou' ? { erro: (extra.erro || 'FALHA').slice(0, 40), falhouEm: a.estado } : {}) };
    if (await gravar(v, nova)) return { ok: true };
  }
  return { ok: false, motivo: 'concorrencia' };
}

/**
 * Aviso vindo direto do ClickSign, pela chave do documento. Só "auto_close" (última assinatura feita) vira
 * "assinada": no fim do prazo o ClickSign também finaliza documento em que só um dos proponentes assinou.
 * assinantes: quantos o documento tem lá. Se o envio parou antes de vincular todos, a última assinatura não é de todos.
 * Devolve o que avisar à equipe, ou null quando não é nosso documento ou já foi avisado.
 */
export async function registrarClicksign(documento: string, evento: EventoClicksign, em: string, assinantes?: number): Promise<{ venda: Venda; aviso: EventoClicksign | 'antigo'; marca: string } | null> {
  const achar = async (assinatura: Record<string, unknown>) => {
    const { data, error } = await getServerSupabase().from('compra_vendas').select('id').contains('dados', { assinatura }).limit(1).maybeSingle();
    if (error) throw error;
    return data ? lerVenda((data as { id: string }).id) : null;
  };
  for (let i = 0; i < 3; i++) {
    const v = await achar({ documento });
    const a: Assinatura | undefined = v?.dados?.assinatura;
    if (!v || !a || a.documento !== documento) {
      // Documento de um envio anterior, já substituído: se foi assinado mesmo assim, a equipe precisa saber.
      const antiga = evento === 'auto_close' ? await achar({ anteriores: [documento] }) : null, marca = 'antigo:' + documento;
      return antiga && !antiga.dados.assinatura.avisados?.includes(marca) ? { venda: antiga, aviso: 'antigo', marca } : null;
    }
    const total = signatariosAreias(v.dados.areias ?? {}).length;
    // Em "enviada" o n8n já conferiu a quantidade antes de pedir as assinaturas; lista vazia não diz nada.
    const incompleto = evento === 'auto_close' && !['enviada', 'assinada'].includes(a.estado) && !!assinantes && assinantes < total;
    const efetivo: EventoClicksign = incompleto ? 'close' : evento;
    // A marca leva a chave do documento: a de um envio não silencia o seguinte.
    const marca = efetivo + ':' + documento;
    if (a.avisados?.includes(marca) || (a.estado === 'assinada' && efetivo !== 'auto_close')) return null;
    const saida = { venda: v, aviso: efetivo, marca };
    // Uma recusa repetida ou atrasada não reabre um documento que já foi encerrado.
    if (efetivo === 'auto_close' ? a.estado === 'assinada' : a.ocorrencia?.tipo === efetivo || (efetivo === 'refusal' && encerrada(a))) return saida;
    const nova: Assinatura = { ...a, atualizadaEm: new Date().toISOString(),
      ...(efetivo === 'auto_close' ? { estado: 'assinada' as const } : { ocorrencia: { tipo: efetivo, em } }) };
    if (await gravar(v, nova)) return saida;
  }
  throw new Error('concorrencia');
}

/** Depois que a equipe foi avisada. Se isto falhar, o pior caso é um aviso repetido. */
export async function marcarAvisado(vendaId: string, marca: string) {
  const v = await lerVenda(vendaId);
  const a: Assinatura | undefined = v?.dados?.assinatura;
  if (v && a) await gravar(v, { ...a, avisados: [...new Set([...(a.avisados ?? []), marca])].slice(-20) });
}

const sha = (v: string) => createHash('sha256').update(v).digest();
/** Confere o cabeçalho X-Compra-Assinatura do retorno do n8n. */
export function retornoAutorizado(req: any) {
  const cfg = configAssinatura();
  const recebido = String(req?.headers?.['x-compra-assinatura'] || '');
  return !!cfg && recebido.length >= 32 && recebido.length <= 256 && timingSafeEqual(sha(recebido), sha(cfg.token));
}

const LIBERAVEIS: Etapa[] = ['iniciada', 'documento', 'falhou'];
/**
 * A Gisele conferiu no ClickSign (e cancelou lá o documento, se havia) e libera um novo envio.
 * Não vale para proposta assinada, nem para a enviada que o ClickSign não informou como encerrada.
 */
export async function liberarAssinatura(vendaId: string): Promise<Resultado> {
  const v = await lerVenda(vendaId);
  const a: Assinatura | undefined = v?.dados?.assinatura;
  if (!v || !a) return { status: 404, corpo: { success: false, error: 'Não há envio para liberar.' } };
  if (!LIBERAVEIS.includes(a.estado) && !encerrada(a)) return { status: 409, corpo: { success: false, error: 'Este envio não precisa ser liberado.' } };
  const agora = new Date().toISOString();
  const nova: Assinatura = { ...a, estado: 'falhou', falhouEm: a.falhouEm ?? a.estado, erro: a.erro || 'LIBERADA', liberadaEm: agora, atualizadaEm: agora };
  if (!(await gravar(v, nova))) return { status: 409, corpo: { success: false, error: 'A venda mudou agora há pouco. Atualize e tente de novo.' } };
  return { status: 200, corpo: { success: true } };
}
