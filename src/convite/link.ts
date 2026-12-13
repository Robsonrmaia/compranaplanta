import type { DadosConvite } from './tipos';

/**
 * Convite real: o link é /convite#<token>. O token fica depois do "#", então o navegador não o
 * envia ao servidor ao abrir a página; a tela lê o token daqui e o manda só no corpo do POST.
 */
export const tokenDoLink = (hash: string): string | null => {
  const token = String(hash || '').replace(/^#/, '');
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
};

/** O que POST /api/convite devolve quando o convite abre. */
export type RespostaConvite = {
  inicio?: DadosConvite['inicio'];
  clienteNome: string;
  empreendimento: string;
  unidade: string | null;
  expiraEm: string;
  jaEnviado: boolean;
};

export const primeiroNome = (nome: string) => String(nome || '').trim().split(/\s+/)[0] || 'cliente';

export const dadosDoConvite = (c: RespostaConvite): DadosConvite => ({
  ...(c.inicio && { inicio: c.inicio }),
  primeiroNome: primeiroNome(c.clienteNome),
  empreendimento: c.empreendimento,
  unidade: c.unidade || undefined,
  expiraEm: c.expiraEm,
});

export type ResultadoAbertura =
  | { tipo: 'aberto'; convite: DadosConvite; jaEnviado: boolean }
  | { tipo: 'indisponivel' }
  | { tipo: 'erro' };

const respostaValida = (c: any): c is RespostaConvite =>
  !!c && typeof c.clienteNome === 'string' && typeof c.empreendimento === 'string' && typeof c.expiraEm === 'string'
    && (c.unidade === null || typeof c.unidade === 'string') && typeof c.jaEnviado === 'boolean';

/**
 * Abre o convite no servidor. 404 = inexistente, expirado, cancelado ou venda encerrada (o servidor
 * não diz qual). Limite de tentativas, falha do servidor ou da rede = erro temporário.
 */
export async function abrirConvite(token: string, codigo: string, buscar: typeof fetch = fetch): Promise<ResultadoAbertura> {
  try {
    const r = await buscar('/api/convite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ token, codigo }),
    });
    if (r.status === 404) return { tipo: 'indisponivel' };
    if (r.status !== 200) return { tipo: 'erro' };
    const dados = await r.json().catch(() => null);
    if (dados?.success !== true || !respostaValida(dados.convite)) return { tipo: 'erro' };
    return { tipo: 'aberto', convite: dadosDoConvite(dados.convite), jaEnviado: dados.convite.jaEnviado === true };
  } catch {
    return { tipo: 'erro' };
  }
}

/** Enquanto a rota de upload não existir, nada sai do aparelho do cliente. */
export const MENSAGEM_DOCUMENTOS_BLOQUEADOS =
  'O envio de documentos será liberado em breve. Seu arquivo não saiu do seu aparelho.';
export const MENSAGEM_ENVIO_BLOQUEADO =
  'O envio da ficha será liberado em breve. Nada foi enviado. A Sonho & Mar avisa você quando estiver pronto.';
