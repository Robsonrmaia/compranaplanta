import { getServerSupabase } from './supabase.js';
import { logErro } from './log.js';
import { origemEsperada } from './session.js';

// Aviso de ficha recebida para a equipe (Telegram e WhatsApp da Gisele), por um webhook privado
// (n8n ou Íris). Só vai o resumo: primeiro nome, unidade, total e o link do painel. CPF, RG, renda,
// endereço e dados bancários ficam no app, atrás do login. Sem COMPRA_AVISO_URL, não faz nada.

const primeiroNome = (v: unknown) => String(v ?? '').trim().split(/\s+/)[0]?.slice(0, 40) || 'Cliente';
const curto = (v: unknown, n = 40) => String(v ?? '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, n);

export function totalProposta(f: Record<string, unknown>) {
  let centavos = 0;
  for (let i = 0; i < 12; i++) {
    const valor = curto(f['r' + i + 'c2'], 20);
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(valor)) continue;
    const [inteiro, fracao = ''] = valor.replaceAll('.', '').split(',');
    centavos += Number(inteiro + fracao.padEnd(2, '0')) * (Number(f['r' + i + 'c1']) || 1);
  }
  return centavos ? (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ') : '';
}

export function resumoAviso(f: Record<string, unknown>, vendaId: string | null, origem: string | null) {
  const unidade = [curto(f.torre) && 'torre ' + curto(f.torre), curto(f.unidade) && 'unidade ' + curto(f.unidade)].filter(Boolean).join(', ');
  const casal = curto(f['conjuge.nome']) ? 'com 2º proponente' : 'sem 2º proponente';
  const total = totalProposta(f);
  const painel = vendaId && origem ? origem + '/areias-do-sul.html#painel-' + vendaId : '';
  return {
    tipo: 'ficha_recebida', empreendimento: 'Residencial Areias do Sul', vendaId, cliente: primeiroNome(f['titular.nome']),
    unidade, total, painel,
    texto: ['📄 Ficha recebida: Areias do Sul', primeiroNome(f['titular.nome']) + (unidade ? ' · ' + unidade : '') + ' · ' + casal,
      total ? 'Total da proposta: ' + total : 'Valores: defina com a Íris antes de mandar para assinatura', painel && 'Conferir no painel: ' + painel].filter(Boolean).join('\n'),
  };
}

async function enviarAviso(corpo: Record<string, unknown>, prazoMs = 5000) {
  const url = process.env.COMPRA_AVISO_URL?.trim();
  const token = process.env.COMPRA_AVISO_TOKEN?.trim();
  if (!url || !token || !/^https:\/\//.test(url)) return false;
  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), prazoMs);
  try {
    const r = await fetch(url, { method: 'POST', signal: controle.signal,
      headers: { 'Content-Type': 'application/json', 'X-Compra-Aviso': token }, body: JSON.stringify(corpo) });
    if (!r.ok) { logErro('aviso ficha', { code: 'AV' + String(r.status).slice(0, 3) }); return false; }
    return true;
  } catch {
    logErro('aviso ficha', { code: 'FALHA' });
    return false;
  } finally { clearTimeout(prazo); }
}

const TEXTOS_ASSINATURA = {
  auto_close: ['✅ Proposta assinada por todos: Areias do Sul', 'O documento assinado está no ClickSign.'],
  refusal: ['⚠️ Assinatura recusada: Areias do Sul', 'Um dos proponentes recusou assinar. Veja o motivo no ClickSign e fale com o cliente. Para reenviar, cancele o documento lá.'],
  deadline: ['⚠️ Prazo de assinatura encerrado: Areias do Sul', 'Confira no ClickSign quem assinou: pode faltar alguém.'],
  cancel: ['⚠️ Documento cancelado no ClickSign: Areias do Sul', 'A proposta não será mais assinada por este documento.'],
  close: ['⚠️ Documento encerrado no ClickSign sem confirmar todas as assinaturas: Areias do Sul', 'Confira lá quem assinou: pode faltar alguém.'],
  antigo: ['⚠️ Um documento ANTERIOR desta proposta foi assinado: Areias do Sul', 'Já existe um envio mais novo. Confira os dois no ClickSign e cancele o que não vale.'],
  falhou: ['⚠️ O envio para assinatura parou no meio: Areias do Sul', 'Confira no ClickSign antes de tentar de novo: o documento pode já existir lá.'],
} as const;

/** Resultado da assinatura para a equipe: primeiro nome, unidade e o link do painel. */
export function avisarAssinatura(evento: keyof typeof TEXTOS_ASSINATURA, v: { id: string; cliente_nome?: string; unidade_rotulo: string | null; dados: any }, req: any, prazoMs?: number) {
  const origem = origemEsperada(req);
  const unidade = curto(v.unidade_rotulo || v.dados?.areias?.unidade, 60), painel = origem ? origem + '/areias-do-sul.html#painel-' + v.id : '';
  const cliente = primeiroNome(v.cliente_nome || v.dados?.areias?.['titular.nome']), [titulo, orientacao] = TEXTOS_ASSINATURA[evento];
  return enviarAviso({ tipo: 'assinatura', evento, vendaId: v.id, cliente, unidade, painel,
    texto: [titulo, cliente + (unidade ? ' · unidade ' + unidade : ''), orientacao, painel && 'Painel: ' + painel].filter(Boolean).join('\n') }, prazoMs);
}

export async function avisarFichaRecebida(hash: string, ficha: Record<string, unknown>, req: any) {
  if (!process.env.COMPRA_AVISO_URL?.trim() || !process.env.COMPRA_AVISO_TOKEN?.trim()) return false;
  try {
    const { data } = await getServerSupabase().from('compra_vendas').select('id,compra_convites!inner(id)')
      .eq('compra_convites.token_hash', hash).maybeSingle();
    return await enviarAviso(resumoAviso(ficha, data?.id ?? null, origemEsperada(req)));
  } catch {
    logErro('aviso ficha', { code: 'FALHA' });
    return false;
  }
}
