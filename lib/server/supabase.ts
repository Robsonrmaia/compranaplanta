import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/** Cliente do servidor (service role). Nunca é enviado ao navegador. */
export const getServerSupabase = (): SupabaseClient => {
  if (client) return client;
  const url = String(process.env.SUPABASE_URL || '').trim();
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) throw new Error('Supabase do servidor não configurado.');
  client = createClient(url.replace(/\/+$/, ''), key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

/** Somente para testes automatizados. */
export const __definirParaTestes = (fake: unknown) => { client = fake as SupabaseClient; };
