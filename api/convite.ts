import { getServerSupabase } from '../lib/server/supabase.js';
import { rota } from '../lib/server/http.js';
import { chaveIp, obterLimiteStore, REGRAS_CONVITE } from '../lib/server/limite.js';
import { hashToken, tokenComFormatoValido } from '../lib/server/convites.js';
import { tabelasPendentes } from '../lib/server/vendas.js';

const INDISPONIVEL = { success: false, code: 'convite_indisponivel', error: 'Este convite não está mais disponível. Peça um novo link à Sonho & Mar.' };

/**
 * Rota pública: o cliente abre o link e a página envia o token (que estava depois do "#").
 * Resposta igual para token inexistente, expirado ou cancelado, para não revelar qual é o caso.
 */
async function handler(req: any, res: any) {
  try {
    const store = obterLimiteStore();
    const r = REGRAS_CONVITE.porIp;
    const consumo = await store.consumir(chaveIp('convite', req), r.limite, r.janelaSeg, r.bloqueioSeg, r.bloqueioMaxSeg);
    if (!consumo.permitido) {
      res.setHeader('Retry-After', String(Math.max(1, consumo.retryAfter)));
      return res.status(429).json({ success: false, error: 'Muitas tentativas. Aguarde alguns minutos.' });
    }
  } catch {
    console.error('[convite] limitador de tentativas indisponível');
    return res.status(503).json({ success: false, error: 'Convite indisponível no momento. Tente novamente em instantes.' });
  }

  const token = req.body?.token;
  if (!tokenComFormatoValido(token)) return res.status(404).json(INDISPONIVEL);

  const supabase = getServerSupabase();
  const { data, error } = await supabase.rpc('compra_abrir_convite', { p_token_hash: hashToken(token) });
  if (error) {
    if (tabelasPendentes(error)) return res.status(503).json({ success: false, error: 'Convite indisponível no momento.' });
    console.error('[convite] abrir', error.message);
    return res.status(502).json({ success: false, error: 'Não foi possível abrir o convite.' });
  }
  const convite = Array.isArray(data) ? data[0] : data;
  if (!convite?.venda_id) return res.status(404).json(INDISPONIVEL);

  const { data: venda, error: erroVenda } = await supabase
    .from('compra_vendas').select('cliente_nome, empreendimento_nome, unidade_rotulo, status').eq('id', convite.venda_id).maybeSingle();
  if (erroVenda) {
    console.error('[convite] venda', erroVenda.message);
    return res.status(502).json({ success: false, error: 'Não foi possível abrir o convite.' });
  }
  if (!venda || venda.status === 'cancelada') return res.status(404).json(INDISPONIVEL);

  return res.status(200).json({
    success: true,
    convite: {
      clienteNome: venda.cliente_nome,
      empreendimento: venda.empreendimento_nome,
      unidade: venda.unidade_rotulo,
      expiraEm: convite.expira_em,
      jaEnviado: venda.status !== 'aguardando_cliente',
    },
  });
}

export default rota(handler, { metodos: ['POST'], exigirOrigin: true, limiteBytes: 1024 });
