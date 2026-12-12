import { requireAdmin } from '../lib/server/session.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { rota } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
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
    logErro('empreendimentos lancamentos', error);
    return res.status(502).json({ success: false, error: 'Não foi possível ler os empreendimentos.' });
  }

  const ids = (lancamentos || []).map((l: any) => l.id).filter(Boolean);
  const porLancamento = new Map<string, { disponivel: boolean | null }[]>();
  let unidadesOk = true;
  // Lê todas as unidades em páginas com ordem estável (sem teto silencioso).
  const PAGINA = 1000;
  for (let inicio = 0; ids.length; inicio += PAGINA) {
    const { data: unidades, error: erroUnidades } = await supabase
      .from('lancamento_unidades')
      .select('id, lancamento_id, disponivel')
      .in('lancamento_id', ids)
      .order('id', { ascending: true })
      .range(inicio, inicio + PAGINA - 1);
    if (erroUnidades) {
      logErro('empreendimentos unidades', erroUnidades);
      unidadesOk = false;
      break;
    }
    for (const u of unidades || []) {
      const lista = porLancamento.get(u.lancamento_id) || [];
      lista.push({ disponivel: u.disponivel });
      porLancamento.set(u.lancamento_id, lista);
    }
    if (!unidades || unidades.length < PAGINA) break;
  }

  const lista = ordenarEmpreendimentos((lancamentos || []).map((l: any) => normalizarEmpreendimento(l, unidadesOk ? (porLancamento.get(l.id) || []) : null)));
  return res.status(200).json({ success: true, empreendimentos: lista });
}

export default rota(handler, { metodos: ['GET'] });
