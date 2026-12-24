import { rota } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
import { ehUuid } from '../lib/server/vendas.js';
import { lerVenda, registrarRetorno, retornoAutorizado } from '../lib/server/assinatura.js';
import { avisarAssinatura } from '../lib/server/aviso-ficha.js';

/**
 * Retorno do n8n durante o envio da proposta ao ClickSign (servidor para servidor, cabeçalho
 * X-Compra-Assinatura). Etapas: iniciada (o n8n só cria o documento se esta resposta vier ok),
 * documento, enviada, falhou e assinada. Só a tentativa atual e na ordem certa são aceitas.
 */
async function handler(req: any, res: any) {
  if (!retornoAutorizado(req)) return res.status(401).json({ success: false });
  const { vendaId, tentativa, etapa, documento, erro } = req.body;
  if (!ehUuid(vendaId) || !ehUuid(tentativa) || typeof etapa !== 'string' ||
      (documento !== undefined && (typeof documento !== 'string' || !/^[0-9a-f-]{36}$/i.test(documento))) ||
      (erro !== undefined && (typeof erro !== 'string' || !/^[\w .:-]{1,40}$/.test(erro)))) {
    return res.status(400).json({ success: false, error: 'Retorno inválido.' });
  }
  try {
    const r = await registrarRetorno(vendaId, tentativa, etapa, { documento, erro });
    if (!r.ok) return res.status(409).json({ success: false, seguir: false, motivo: r.motivo });
    if (etapa === 'falhou' && !r.repetido) {
      // A falha já está gravada: o aviso à equipe não pode desfazer nem repetir isso.
      try { const v = await lerVenda(vendaId); if (v) await avisarAssinatura('falhou', v, req); } catch (e) { logErro('assinatura aviso', e); }
    }
    return res.status(200).json({ success: true, seguir: true });
  } catch (e) {
    const diagnostico = logErro('assinatura retorno', e);
    return res.status(503).json({ success: false, seguir: false, diagnostico });
  }
}

export default rota(handler, { metodos: ['POST'], limiteBytes: 1024, campos: ['vendaId', 'tentativa', 'etapa', 'documento', 'erro'] });
