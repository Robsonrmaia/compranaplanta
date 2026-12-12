/**
 * Limite atômico de tentativas, reaproveitando as funções SQL do CRM no mesmo projeto Supabase
 * (public.crm_limite_consumir / crm_limite_zerar). As chaves deste app começam com "cnp:" para não
 * misturar com os contadores do CRM. IPs são pseudonimizados com HMAC, nunca guardados em claro.
 */
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { getServerSupabase } from './supabase.js';

export type Consumo = { permitido: boolean; tentativas: number; retryAfter: number };
export interface LimiteStore {
  consumir(chave: string, limite: number, janelaSeg: number, bloqueioSeg: number, bloqueioMaxSeg: number): Promise<Consumo>;
  zerar(chave: string): Promise<void>;
}

export const REGRAS_LOGIN = {
  porIp: { limite: 8, janelaSeg: 15 * 60, bloqueioSeg: 15 * 60, bloqueioMaxSeg: 4 * 60 * 60 },
  global: { limite: 40, janelaSeg: 15 * 60, bloqueioSeg: 5 * 60, bloqueioMaxSeg: 15 * 60 },
};

/** Abertura de convite pelo cliente: generoso para uso normal, curto para quem tenta adivinhar links. */
export const REGRAS_CONVITE = {
  porIp: { limite: 30, janelaSeg: 15 * 60, bloqueioSeg: 15 * 60, bloqueioMaxSeg: 4 * 60 * 60 },
};

export function normalizarIp(valor: string): string {
  let ip = String(valor || '').trim().replace(/^\[|\]$/g, '');
  const zona = ip.indexOf('%');
  if (zona >= 0) ip = ip.slice(0, zona);
  const versao = isIP(ip);
  if (versao === 4) return ip;
  if (versao !== 6) return '';
  const mapeado = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapeado && isIP(mapeado[1]) === 4) return mapeado[1];
  try { return new URL(`http://[${ip}]/`).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return ''; }
}

/** Na Vercel, x-real-ip e x-forwarded-for são definidos pela plataforma. */
export function ipConfiavel(req: any): string {
  const h = req?.headers || {};
  const primeiro = (v: unknown) => String(Array.isArray(v) ? v[0] : v || '').split(',')[0].trim();
  return normalizarIp(primeiro(h['x-real-ip'])) || normalizarIp(primeiro(h['x-forwarded-for'])) || 'sem-ip';
}

const segredoIp = () => {
  const s = String(process.env.COMPRA_LIMITE_IP_SECRET || process.env.COMPRA_SESSION_SECRET || '').trim();
  if (s.length < 32) throw new Error('segredo para pseudonimizar IP ausente');
  return s;
};

export const chaveIp = (prefixo: string, req: any) =>
  `cnp:${prefixo}:ip:${createHmac('sha256', segredoIp()).update(`cnp-limite-ip|${ipConfiavel(req)}`).digest('hex').slice(0, 32)}`;

export function criarLimiteSupabase(client: any): LimiteStore {
  return {
    async consumir(chave, limite, janelaSeg, bloqueioSeg, bloqueioMaxSeg) {
      const { data, error } = await client.rpc('crm_limite_consumir', {
        p_chave: chave, p_limite: limite, p_janela_segundos: janelaSeg,
        p_bloqueio_segundos: bloqueioSeg, p_bloqueio_max_segundos: bloqueioMaxSeg,
      });
      if (error) throw error;
      const linha = Array.isArray(data) ? data[0] : data;
      if (!linha || typeof linha.permitido !== 'boolean') throw new Error('resposta inválida do limitador');
      return { permitido: linha.permitido, tentativas: Number(linha.tentativas) || 0, retryAfter: Number(linha.retry_after) || 0 };
    },
    async zerar(chave) {
      const { error } = await client.rpc('crm_limite_zerar', { p_chave: chave });
      if (error) throw error;
    },
  };
}

let storeTeste: LimiteStore | null = null;
/** Somente para testes automatizados. */
export const definirLimiteStoreParaTestes = (s: LimiteStore | null) => { storeTeste = s; };
export const obterLimiteStore = (): LimiteStore => storeTeste || criarLimiteSupabase(getServerSupabase());
