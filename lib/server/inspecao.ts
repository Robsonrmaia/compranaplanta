import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { conferirAnexos } from '../documentos/triagem.js';

export type Laudo = 'limpo' | 'recusado' | 'indisponivel';

// URL e chave são exclusivamente do servidor. Nenhum redirecionamento de documentos.
export async function inspecionarDocumento(arquivo: Blob): Promise<Laudo> {
  try {
    const segredo = process.env.COMPRA_INSPECAO_SECRET?.trim();
    const origem = process.env.COMPRA_INSPECAO_ORIGIN?.trim();
    if (!segredo || Buffer.byteLength(segredo) < 32 || !origem) return 'indisponivel';
    const url = new URL(origem);
    if (url.protocol !== 'https:' || url.origin !== origem) return 'indisponivel';
    if (arquivo.type === 'image/heic' || await conferirAnexos([arquivo])) return 'recusado';
    const hora = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(16).toString('hex');
    const sha = createHash('sha256').update(new Uint8Array(await arquivo.arrayBuffer())).digest('hex');
    const base = ['v1', hora, nonce, arquivo.type, arquivo.size, sha].join('|');
    const assinar = (m: string) => createHmac('sha256', segredo).update(m).digest('hex');
    const r = await fetch(origem + '/v1/inspecao', {
      method: 'POST', body: arquivo, redirect: 'error', cache: 'no-store', credentials: 'omit',
      signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': arquivo.type, 'X-Instante': hora, 'X-Nonce': nonce,
        'X-Resumo': sha, 'X-Assinatura': assinar(base) },
    });
    const assinatura = r.headers.get('x-laudo') ?? '';
    if (r.status !== 200 || !/^[0-9a-f]{64}$/.test(assinatura) ||
        !['5', '8'].includes(r.headers.get('content-length') ?? '') || r.headers.has('content-encoding')) {
      await r.body?.cancel();
      return 'indisponivel';
    }
    const laudo = await r.text();
    if (laudo !== 'limpo' && laudo !== 'recusado') return 'indisponivel';
    return timingSafeEqual(Buffer.from(assinatura), Buffer.from(assinar(base + '|' + laudo))) ? laudo : 'indisponivel';
  } catch { return 'indisponivel'; }
}
