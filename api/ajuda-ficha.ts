import { rota } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
import { chaveIp, obterLimiteStore } from '../lib/server/limite.js';
import {
  MODELO_PADRAO, REGRAS_AJUDA, REGRAS_CONVERSA, historicoValido, lerConferencia, lerRespostaConversa, limparResposta,
  montarConferencia, montarConversa, montarMensagens, perguntaValida, resumoValido, rotuloCampo,
} from '../lib/server/ajuda.js';

const INDISPONIVEL = { success: false, error: 'O assistente está indisponível no momento. Fale com o seu corretor da Sonho & Mar.' };

/**
 * Rota pública do assistente da proposta Areias do Sul. Dois modos:
 * - dúvida: vai à IA só a pergunta (com números longos e e-mails mascarados) e o nome do campo;
 * - conversa: só com aceite explícito do cliente; a IA conduz o preenchimento e devolve campos
 *   que o servidor valida. A IA nunca envia a ficha. Nada é salvo no banco nem em log.
 * A chave da IA fica só no servidor. Limites por IP e geral por dia.
 */
async function handler(req: any, res: any) {
  const conferir = req.body.modo === 'conferir';
  // A conferência usa o mesmo aceite e os mesmos limites do modo conversa.
  const conversa = req.body.modo === 'conversa' || conferir;
  let mensagens: any[];
  if (conferir) {
    if (req.body.consentimento !== 'sim') {
      return res.status(400).json({ success: false, error: 'A conferência pelo assistente precisa do seu aceite.' });
    }
    if (!resumoValido(req.body.resumo)) return res.status(400).json({ success: false, error: 'Resumo inválido.' });
    mensagens = montarConferencia(req.body.resumo);
  } else if (conversa) {
    if (req.body.consentimento !== 'sim') {
      return res.status(400).json({ success: false, error: 'Para preencher conversando, confirme o aviso de uso dos dados.' });
    }
    // O corpo só aceita valores simples: o histórico vem como texto JSON e os campos preenchidos, separados por |.
    let bruto: unknown = null;
    try { bruto = typeof req.body.historico === 'string' ? JSON.parse(req.body.historico) : null; } catch { bruto = null; }
    const historico = historicoValido(bruto);
    const preenchidos = typeof req.body.preenchidos === 'string' && req.body.preenchidos ? req.body.preenchidos.split('|') : [];
    if (!historico || preenchidos.length > 150) {
      return res.status(400).json({ success: false, error: 'A conversa ficou longa demais. Revise a ficha e continue preenchendo à mão, ou recomece a conversa.' });
    }
    mensagens = montarConversa(historico, preenchidos);
  } else {
    const { pergunta, campo } = req.body;
    if (!perguntaValida(pergunta)) {
      return res.status(400).json({ success: false, error: 'Escreva sua dúvida em até 500 caracteres.' });
    }
    mensagens = montarMensagens(pergunta, rotuloCampo(campo));
  }

  const chave = process.env.OPENROUTER_API_KEY?.trim();
  if (!chave) return res.status(503).json(INDISPONIVEL);

  try {
    const store = obterLimiteStore();
    const regras = conversa ? REGRAS_CONVERSA : REGRAS_AJUDA;
    const prefixo = conversa ? 'ajuda-conversa' : 'ajuda';
    const porIp = await store.consumir(chaveIp(prefixo, req), regras.porIp.limite, regras.porIp.janelaSeg, regras.porIp.bloqueioSeg, regras.porIp.bloqueioMaxSeg);
    const total = porIp.permitido
      ? await store.consumir('cnp:' + prefixo + ':global', regras.global.limite, regras.global.janelaSeg, regras.global.bloqueioSeg, regras.global.bloqueioMaxSeg)
      : porIp;
    if (!total.permitido) {
      res.setHeader('Retry-After', String(Math.max(1, total.retryAfter)));
      return res.status(429).json({ success: false, error: 'Muitas mensagens seguidas. Aguarde alguns minutos ou continue preenchendo à mão.' });
    }
  } catch (e) {
    const diagnostico = logErro('ajuda limitador', e);
    return res.status(503).json({ ...INDISPONIVEL, diagnostico });
  }

  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), conversa ? 30_000 : 20_000);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: controle.signal,
      headers: { Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json', 'X-Title': 'Compra na Planta' },
      body: JSON.stringify({
        model: process.env.COMPRA_IA_MODELO?.trim() || MODELO_PADRAO,
        messages: mensagens,
        // O modelo pode raciocinar antes de responder, e esse raciocínio consome o limite de tokens.
        // Com limite curto, perguntas mais elaboradas voltavam sem texto. Raciocínio curto e oculto,
        // e espaço suficiente para a resposta.
        max_tokens: conversa ? 2000 : 1200,
        reasoning: { effort: 'low', exclude: true },
        temperature: conversa ? 0.2 : 0.3,
        ...(conversa ? { response_format: { type: 'json_object' } } : {}),
        // Só provedores que não guardam nem usam o conteúdo para treino.
        provider: { data_collection: 'deny' },
      }),
    });
    if (!r.ok) {
      const diagnostico = logErro('ajuda ia', { code: 'IA' + String(r.status).slice(0, 3) });
      return res.status(502).json({ ...INDISPONIVEL, diagnostico });
    }
    const dados = await r.json().catch(() => null);
    const conteudo = dados?.choices?.[0]?.message?.content;
    const cortada = dados?.choices?.[0]?.finish_reason === 'length';
    if (conferir) {
      const lido = lerConferencia(conteudo);
      if (!lido) {
        const diagnostico = logErro('ajuda ia', { code: cortada ? 'CORTE' : 'JSONX' });
        return res.status(502).json({ ...INDISPONIVEL, diagnostico });
      }
      return res.status(200).json({ success: true, ok: lido.ok, avisos: lido.avisos });
    }
    if (conversa) {
      const lido = lerRespostaConversa(conteudo);
      if (!lido) {
        const diagnostico = logErro('ajuda ia', { code: cortada ? 'CORTE' : 'JSONX' });
        return res.status(502).json({ success: false, error: 'Não entendi a última resposta. Pode repetir de outro jeito?', diagnostico });
      }
      return res.status(200).json({ success: true, resposta: lido.mensagem, campos: lido.campos, recusados: lido.recusados });
    }
    const resposta = limparResposta(conteudo);
    if (!resposta) {
      const diagnostico = logErro('ajuda ia', { code: cortada ? 'CORTE' : 'VAZIO' });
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

export default rota(handler, {
  metodos: ['POST'], exigirOrigin: true, limiteBytes: 40 * 1024, textoMax: 16_000,
  campos: ['pergunta', 'campo', 'modo', 'consentimento', 'historico', 'preenchidos', 'resumo'],
});
