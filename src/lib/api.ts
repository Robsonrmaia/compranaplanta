/** Chamadas ao backend do próprio app. O token CSRF fica só na memória da aba. */
let csrfToken: string | null = null;

export const definirCsrf = (token: string | null) => { csrfToken = token; };

export class ErroApi extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

export async function api<T = any>(caminho: string, opcoes: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<T> {
  const method = opcoes.method || 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  }
  const resposta = await fetch(caminho, {
    method,
    headers,
    credentials: 'same-origin',
    body: method === 'GET' ? undefined : JSON.stringify(opcoes.body ?? {}),
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok || dados?.success === false) {
    throw new ErroApi(dados?.error || `Falha na requisição (${resposta.status}).`, resposta.status, typeof dados?.code === 'string' ? dados.code : undefined);
  }
  return dados as T;
}
