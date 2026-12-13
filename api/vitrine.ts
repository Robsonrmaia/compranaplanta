import { rota } from '../lib/server/http.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { montarVitrine } from '../lib/server/vitrine.js';

/** GET público: imagens dos empreendimentos publicados para o fundo da tela do cliente. */
async function handler(_req: any, res: any) {
  const supabaseUrl = String(process.env.SUPABASE_URL || '').trim();
  let supabase;
  try {
    supabase = getServerSupabase();
  } catch {
    return res.status(503).json({ success: false, error: 'Indisponível.' });
  }
  const { data, error } = await supabase
    .from('lancamentos')
    .select('slug, ficha')
    .eq('status', 'publicado')
    .order('atualizado_em', { ascending: false })
    .limit(60);
  if (error) return res.status(502).json({ success: false, error: 'Indisponível.' });
  return res.status(200).json({ success: true, slides: montarVitrine(data || [], supabaseUrl) });
}

export default rota(handler, { metodos: ['GET'] });
