import { lerInicio } from '../lib/server/cadastros.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { rota } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
import { chaveIp, obterLimiteStore, REGRAS_CONVITE } from '../lib/server/limite.js';
import { codigoValido, hashConvite, hashToken, tokenComFormatoValido } from '../lib/server/convites.js';
import { tabelasPendentes } from '../lib/server/vendas.js';

const INDISPONIVEL = { success: false, code: 'convite_indisponivel', error: 'Este convite não está mais disponível. Peça um novo link à Sonho & Mar.' };

/**
 * Rota pública: o cliente abre o link e a página envia o token (que estava depois do "#").
 * Ordem: método, Origin, tamanho, JSON e formato do token são conferidos sem tocar no banco
 * (em rota() e logo abaixo). Só token bem formado consome o limitador do CRM e chega à RPC.
 * Resposta igual para token inexistente, mal formado, expirado, cancelado ou de venda encerrada.
 */
async function handler(req: any, res: any) {
  const { token, codigo } = req.body;
  if (!tokenComFormatoValido(token) || !codigoValido(codigo)) return res.status(404).json(INDISPONIVEL);

  try {
    const store = obterLimiteStore();
    const r = REGRAS_CONVITE.porIp;
    const consumo = await store.consumir(chaveIp('convite', req), r.limite, r.janelaSeg, r.bloqueioSeg, r.bloqueioMaxSeg);
    // O teto por convite permanece mesmo se o endereço de origem mudar.
    const limite = consumo.permitido
      ? await store.consumir('cnp:codigo:' + hashToken(token), 5, 900, 900, 14400)
      : consumo;
    if (!limite.permitido) {
      res.setHeader('Retry-After', String(Math.max(1, limite.retryAfter)));
      return res.status(429).json({ success: false, error: `Muitas tentativas. Tente de novo em ${Math.max(1, Math.ceil(limite.retryAfter / 60))} minutos.` });
    }
  } catch (e) {
    const diagnostico = logErro('convite limitador', e);
    return res.status(503).json({ success: false, error: 'Convite indisponível no momento. Tente novamente em instantes.', diagnostico });
  }

  const hash = hashConvite(token, codigo);
  const { data, error } = await getServerSupabase().rpc('compra_abrir_convite', { p_token_hash: hash });
  if (error) {
    if (tabelasPendentes(error)) return res.status(503).json({ success: false, error: 'Convite indisponível no momento.' });
    const diagnostico = logErro('convite abrir', error);
    return res.status(502).json({ success: false, error: 'Não foi possível abrir o convite.', diagnostico });
  }
  const c = Array.isArray(data) ? data[0] : data;
  if (!c?.expira_em) return res.status(404).json(INDISPONIVEL);
  // Abriu com o código certo: não conta como tentativa, para quem recarrega a página não ficar bloqueado.
  try { await obterLimiteStore().zerar('cnp:codigo:' + hashToken(token)); } catch { /* o limite segue valendo */ }

  return res.status(200).json({
    success: true,
    convite: {
      ...(!c.ja_enviado && { inicio: await lerInicio(hash) }),
      clienteNome: String(c.cliente_nome || '').trim().split(/\s+/)[0],
      empreendimento: c.empreendimento,
      unidade: c.unidade,
      expiraEm: c.expira_em,
      jaEnviado: c.ja_enviado === true,
    },
  });
}

export default rota(handler, { metodos: ['POST'], exigirOrigin: true, limiteBytes: 256, campos: ['token', 'codigo'] });
