import { rota } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
import { chaveIp, obterLimiteStore } from '../lib/server/limite.js';
import { MODELO_PADRAO, REGRAS_AJUDA, limparResposta, montarMensagens, perguntaValida, rotuloCampo } from '../lib/server/ajuda.js';

const INDISPONIVEL = { success: false, error: 'O assistente está indisponível no momento. Fale com o seu corretor da Sonho & Mar.' };

/**
 * Rota pública do assistente da proposta Areias do Sul. Só orienta: não lê nem grava a ficha.
 * A chave da IA fica só no servidor. Limites por IP e geral por dia. Nenhum texto é registrado.
 */
async function handler(req: any, res: any) {
  const { pergunta, campo } = req.body;
  if (!perguntaValida(pergunta)) {
    return res.status(400).json({ success: false, error: 'Escreva sua dúvida em até 500 caracteres.' });
  }
  const chave = process.env.OPENROUTER_API_KEY?.trim();
  if (!chave) return res.status(503).json(INDISPONIVEL);

  try {
    const store = obterLimiteStore();
    const ip = REGRAS_AJUDA.porIp, geral = REGRAS_AJUDA.global;
    const porIp = await store.consumir(chaveIp('ajuda', req), ip.limite, ip.janelaSeg, ip.bloqueioSeg, ip.bloqueioMaxSeg);
    const total = porIp.permitido
      ? await store.consumir('cnp:ajuda:global', geral.limite, geral.janelaSeg, geral.bloqueioSeg, geral.bloqueioMaxSeg)
      : porIp;
    if (!total.permitido) {
      res.setHeader('Retry-After', String(Math.max(1, total.retryAfter)));
      return res.status(429).json({ success: false, error: 'Muitas perguntas seguidas. Aguarde alguns minutos ou fale com o seu corretor.' });
    }
  } catch (e) {
    const diagnostico = logErro('ajuda limitador', e);
    return res.status(503).json({ ...INDISPONIVEL, diagnostico });
  }

  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), 20_000);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: controle.signal,
      headers: { Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json', 'X-Title': 'Compra na Planta' },
      body: JSON.stringify({
        model: process.env.COMPRA_IA_MODELO?.trim() || MODELO_PADRAO,
        messages: montarMensagens(pergunta, rotuloCampo(campo)),
        max_tokens: 350,
        temperature: 0.3,
        // Só provedores que não guardam nem usam o conteúdo para treino.
        provider: { data_collection: 'deny' },
      }),
    });
    if (!r.ok) {
      const diagnostico = logErro('ajuda ia', { code: 'IA' + String(r.status).slice(0, 3) });
      return res.status(502).json({ ...INDISPONIVEL, diagnostico });
    }
    const dados = await r.json().catch(() => null);
    const resposta = limparResposta(dados?.choices?.[0]?.message?.content);
    if (!resposta) {
      const diagnostico = logErro('ajuda ia', { code: 'VAZIO' });
      return res.status(502).json({ ...INDISPONIVEL, diagnostico });
    }
    return res.status(200).json({ success: true, resposta });
  } catch (e: any) {
    const diagnostico = logErro('ajuda ia', { code: e?.name === 'AbortError' ? 'PRAZO' : 'FALHA' });
    return res.status(504).json({ ...INDISPONIVEL, diagnostico });
  } finally {
    clearTimeout(prazo);
  }
}

export default rota(handler, { metodos: ['POST'], exigirOrigin: true, limiteBytes: 2048, campos: ['pergunta', 'campo'] });
