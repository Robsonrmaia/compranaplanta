import { ErroApi } from './api';

/**
 * Envio pendente: só a CHAVE do envio (um UUID aleatório) e o horário, no sessionStorage da aba.
 * Sobrevive a recarregar a página e a fechar o painel, some ao fechar a aba. Nada de nome,
 * telefone, link ou token no navegador. Serve para descobrir, depois de uma resposta incerta
 * (rede caiu, erro do servidor), se o envio chegou a criar a venda, sem criar outra.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALIDADE_PENDENTE_MS = 24 * 60 * 60 * 1000;
const chavePendente = (lancamentoId: string) => `cnp:envio-pendente:${lancamentoId}`;
export const envioPendente = {
  ler(lancamentoId: string): string | null {
    try {
      const v = JSON.parse(sessionStorage.getItem(chavePendente(lancamentoId)) || 'null');
      if (v && typeof v.chave === 'string' && UUID.test(v.chave) && typeof v.em === 'number' && Date.now() - v.em < VALIDADE_PENDENTE_MS) return v.chave;
    } catch { /* valor estranho: descarta */ }
    envioPendente.limpar(lancamentoId);
    return null;
  },
  gravar(lancamentoId: string, chave: string) {
    try { sessionStorage.setItem(chavePendente(lancamentoId), JSON.stringify({ chave, em: Date.now() })); } catch { /* sem armazenamento: segue só na memória */ }
  },
  limpar(lancamentoId: string) { try { sessionStorage.removeItem(chavePendente(lancamentoId)); } catch { /* nada */ } },
};
/** Resposta definitiva do servidor (o envio com certeza não criou nada novo, ou já foi tratado). */
export const respostaDefinitiva = (e: unknown) => e instanceof ErroApi && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
