import { createHmac, timingSafeEqual } from 'node:crypto';
import { logErro } from '../lib/server/log.js';
import { marcarAvisado, registrarClicksign, type EventoClicksign } from '../lib/server/assinatura.js';
import { avisarAssinatura } from '../lib/server/aviso-ficha.js';

/**
 * Avisos do ClickSign (webhook da conta), conferidos pelo cabeçalho Content-Hmac com COMPRA_CLICKSIGN_HMAC.
 * O webhook vale para a conta inteira: documento que não é do Compra na Planta recebe 200 e é ignorado.
 * Sem 2xx, o ClickSign repete por até um dia; por isso falha no banco ou no aviso à equipe responde 503.
 * Do corpo, só saem o nome do evento, a chave do documento e a quantidade de signatários; os dados dos signatários não são lidos nem registrados.
 */
export const config = { api: { bodyParser: false } };
const LIMITE = 1024 * 1024;
const EVENTOS = new Set(['auto_close', 'refusal', 'deadline', 'cancel', 'close']);

/** O HMAC é sobre os bytes recebidos: o corpo precisa vir do fluxo, antes de qualquer interpretação. */
async function corpoBruto(req: any): Promise<Buffer | null> {
  const partes: Buffer[] = []; let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > LIMITE) return null;
    partes.push(Buffer.from(parte));
  }
  return Buffer.concat(partes);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ success: false }); }
  const segredo = process.env.COMPRA_CLICKSIGN_HMAC?.trim();
  if (!segredo || segredo.length < 16) return res.status(503).json({ success: false });
  const recebido = /^sha256=([0-9a-f]{64})$/i.exec(String(req.headers?.['content-hmac'] || '').trim())?.[1];
  if (!recebido) return res.status(401).json({ success: false });
  try {
    const bruto = await corpoBruto(req);
    if (!bruto) return res.status(413).json({ success: false });
    if (!timingSafeEqual(createHmac('sha256', segredo).update(bruto).digest(), Buffer.from(recebido, 'hex'))) return res.status(401).json({ success: false });
    let corpo: any;
    try { corpo = JSON.parse(bruto.toString('utf8')); } catch { return res.status(400).json({ success: false }); }
    const evento = corpo?.event?.name, documento = corpo?.document?.key;
    if (!EVENTOS.has(evento) || typeof documento !== 'string' || !/^[0-9a-f-]{36}$/i.test(documento)) return res.status(200).json({ success: true, ignorado: true });
    const quando = Date.parse(corpo.event.occurred_at);
    const assinantes = Array.isArray(corpo.document.signers) ? corpo.document.signers.length : undefined;
    const r = await registrarClicksign(documento.toLowerCase(), evento as EventoClicksign, new Date(Number.isNaN(quando) ? Date.now() : quando).toISOString(), assinantes);
    if (!r) return res.status(200).json({ success: true, ignorado: true });
    // O ClickSign espera 5 segundos.
    if (!(await avisarAssinatura(r.aviso, r.venda, req, 3000))) return res.status(503).json({ success: false });
    await marcarAvisado(r.venda.id, r.marca);
    return res.status(200).json({ success: true });
  } catch (e) {
    const diagnostico = logErro('clicksign', e);
    return res.status(503).json({ success: false, diagnostico });
  }
}
