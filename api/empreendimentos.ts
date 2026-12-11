import { requireAdmin } from '../lib/server/session.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { rota } from '../lib/server/http.js';
import { normalizarEmpreendimento, ordenarEmpreendimentos } from '../lib/server/empreendimentos.js';

async function handler(req: any, res: any) {
  if (!requireAdmin(req, res)) return;
  const supabase = getServerSupabase();

  const { data: lancamentos, error } = await supabase
    .from('lancamentos')
    .select('id, slug, status, ficha')
    .order('atualizado_em', { ascending: false })
    .limit(300);
  if (error) {
    console.error('[empreendimentos] lancamentos', error.message);
    return res.status(502).json({ success: false, error: 'Não foi possível ler os empreendimentos.' });
  }

  const ids = (lancamentos || []).map((l: any) => l.id).filter(Boolean);
  const porLancamento = new Map<string, { disponivel: boolean | null }[]>();
  if (ids.length) {
    const { data: unidades, error: erroUnidades } = await supabase
      .from('lancamento_unidades')
      .select('lancamento_id, disponivel')
      .in('lancamento_id', ids)
      .limit(10000);
    if (erroUnidades) console.warn('[empreendimentos] unidades', erroUnidades.message);
    for (const u of unidades || []) {
      const lista = porLancamento.get(u.lancamento_id) || [];
      lista.push({ disponivel: u.disponivel });
      porLancamento.set(u.lancamento_id, lista);
    }
  }

  const lista = ordenarEmpreendimentos((lancamentos || []).map((l: any) => normalizarEmpreendimento(l, porLancamento.get(l.id))));
  return res.status(200).json({ success: true, empreendimentos: lista });
}

export default rota(handler, { metodos: ['GET'] });
