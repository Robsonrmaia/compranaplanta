import { createHash, timingSafeEqual } from 'node:crypto';
import { rota, somenteCampos } from '../lib/server/http.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { logErro } from '../lib/server/log.js';
import { obterLimiteStore } from '../lib/server/limite.js';
import { situacaoConvite } from '../lib/server/convites.js';
import { normalizarEmpreendimento } from '../lib/server/empreendimentos.js';
import { ehUuid } from '../lib/server/vendas.js';
import { buscarCadastros, filtroBusca, referenciaCadastro, resumoExtras } from '../lib/server/cadastros.js';
import { pendenciasAreias } from '../lib/server/areias-obrigatorios.js';
import { totalProposta } from '../lib/server/aviso-ficha.js';
import { origemEsperada } from '../lib/server/session.js';
import { criar } from './vendas.js';
import { aprovarAssinatura, definirValores, previaAssinatura, situacaoAssinatura } from '../lib/server/assinatura.js';
import { fichaCompleta } from '../lib/server/areias-valores.js';
import { completarFicha } from '../lib/server/ficha-complemento.js';
import { fichaPelaEquipe, geraisEmBranco } from '../lib/server/ficha-equipe.js';
import { pdfDaFicha } from '../lib/server/ficha-pdf.js';
import { mensagemConvite } from '../src/convite/mensagem.js';

/**
 * Acesso da Íris (agente da Gisele no Hermes) ao app, de servidor para servidor, com a chave
 * COMPRA_IRIS_TOKEN. Só estas ações existem. Nenhuma devolve CPF, RG, renda, endereço ou dados
 * bancários, com uma exceção: pdf_ficha, o PDF que a Gisele ou o Robson pedem e que a Íris entrega
 * só no Telegram privado deles. Fora isso, a ficha completa abre pelo link do painel, que pede login.
 * Gerar convite exige confirmadoPor (a Íris pergunta à Gisele ou ao Robson antes de chamar).
 */

const ACOES: Record<string, readonly string[]> = {
  empreendimentos: ['action', 'busca'],
  vendas: ['action', 'lancamentoId'],
  ficha: ['action', 'vendaId'],
  buscar_cadastro: ['action', 'termo'],
  previa_assinatura: ['action', 'vendaId'],
  aprovar_assinatura: ['action', 'vendaId', 'confirmadoPor'],
  // Valores da proposta (parte 04): conferir mostra o resumo sem gravar; gravar exige confirmadoPor.
  conferir_valores: ['action', 'vendaId', 'plano', 'dia', 'obs'],
  definir_valores: ['action', 'vendaId', 'plano', 'dia', 'obs', 'confirmadoPor'],
  // Ficha que o cliente preencheu fora do link (PDF, papel): conferir não grava; registrar exige confirmadoPor.
  conferir_ficha: ['action', 'vendaId', 'ficha'],
  registrar_ficha: ['action', 'vendaId', 'ficha', 'confirmadoPor'],
  // Completar ou corrigir uma ficha já recebida, antes da assinatura: conferir não grava.
  conferir_complemento: ['action', 'vendaId', 'ficha', 'soEmBranco'],
  completar_ficha: ['action', 'vendaId', 'ficha', 'soEmBranco', 'versao', 'confirmadoPor'],
  // PDF da ficha completa: só a pedido da Gisele ou do Robson.
  pdf_ficha: ['action', 'vendaId', 'pedidoPor'],
  criar_convite: ['action', 'chaveIdempotencia', 'lancamentoId', 'unidadeId', 'clienteNome', 'clienteWhatsapp', 'validadeDias',
    'cadastroTermo', 'cadastroReferencia', 'cadastroAutorizado', 'confirmadoPor'],
};

const sha = (v: string) => createHash('sha256').update(v).digest();
export function irisAutorizada(req: any) {
  const esperado = process.env.COMPRA_IRIS_TOKEN?.trim();
  if (!esperado || esperado.length < 32) return false;
  const m = /^Bearer ([\x21-\x7e]{32,256})$/.exec(String(req?.headers?.authorization || ''));
  return !!m && timingSafeEqual(sha(m[1]), sha(esperado));
}

const primeiroNome = (v: unknown) => String(v ?? '').trim().split(/\s+/)[0] || '';
const painel = (req: any, id: string) => { const o = origemEsperada(req); return o ? o + '/areias-do-sul.html#painel-' + id : ''; };

function resumoVenda(req: any, v: any) {
  const areias = fichaCompleta({ areias: v.areias, valores: v.valores });
  return {
    vendaId: v.id, cliente: primeiroNome(v.cliente_nome), unidade: v.unidade_rotulo || null, status: v.status,
    criadaEm: v.criado_em, fichaRecebidaEm: v.enviada_em || null, fichaPelaEquipe: v.origem?.meio === 'equipe', convite: situacaoConvite(v.compra_convites),
    ...(areias && { pendencias: pendenciasAreias(areias), emBranco: geraisEmBranco(areias), total: totalProposta(areias) || null, segundoProponente: Boolean(areias['conjuge.nome']),
      valoresDefinidos: Boolean(v.valores?.campos), valoresPor: v.valores?.definidosPor || null }),
    assinatura: situacaoAssinatura(v.assinatura),
    painel: v.enviada_em ? painel(req, v.id) : null,
  };
}
const CAMPOS_VENDA = 'id, unidade_rotulo, cliente_nome, status, criado_em, enviada_em, areias:dados->areias, valores:dados->valores, origem:dados->origemFicha, assinatura:dados->assinatura, compra_convites(expira_em, revogado_em, criado_em, ultimo_acesso_em, acessos)';

/** Nome do empreendimento e rótulo da unidade, só para a mensagem pronta. Falha aqui não impede o convite. */
async function nomesDaVenda(db: any, lancamentoId: unknown, unidadeId: unknown) {
  const alvo: { empreendimento: string; unidade: string | null } = { empreendimento: '', unidade: null };
  if (!ehUuid(lancamentoId)) return alvo;
  try {
    const l = await db.from('lancamentos').select('id, slug, status, ficha').eq('id', lancamentoId).maybeSingle();
    if (l.data) alvo.empreendimento = normalizarEmpreendimento(l.data, null).nome;
    if (ehUuid(unidadeId)) {
      const u = await db.from('lancamento_unidades').select('unidade').eq('id', unidadeId).eq('lancamento_id', lancamentoId).maybeSingle();
      if (typeof u.data?.unidade === 'string') alvo.unidade = u.data.unidade;
    }
  } catch { /* segue sem os nomes */ }
  return alvo;
}

async function handler(req: any, res: any) {
  if (!irisAutorizada(req)) return res.status(401).json({ success: false, error: 'Não autorizado.' });
  const b = req.body || {};
  const permitidos = ACOES[b.action];
  if (!permitidos || !somenteCampos(b, permitidos)) return res.status(400).json({ success: false, error: 'Ação ou campo não permitido.' });
  // Só a ficha pode ser um texto longo; os outros campos seguem com o limite de sempre.
  if (Object.entries(b).some(([k, v]) => k !== 'ficha' && typeof v === 'string' && v.length > 1000)) {
    return res.status(400).json({ success: false, error: 'Texto grande demais.' });
  }
  try {
    const limite = await obterLimiteStore().consumir('cnp:iris', 300, 3600, 900, 3600);
    if (!limite.permitido) return res.status(429).json({ success: false, error: 'Muitas consultas seguidas. Aguarde alguns minutos.' });
  } catch (e) {
    const diagnostico = logErro('iris limitador', e);
    return res.status(503).json({ success: false, error: 'Indisponível agora.', diagnostico });
  }
  const db = getServerSupabase();
  try {
    if (b.action === 'empreendimentos') {
      const busca = typeof b.busca === 'string' ? b.busca.trim().toLowerCase().slice(0, 80) : '';
      const { data, error } = await db.from('lancamentos').select('id, slug, status, ficha').order('atualizado_em', { ascending: false }).limit(300);
      if (error) throw error;
      const lista = (data || []).map((l: any) => normalizarEmpreendimento(l, null))
        .filter(e => !busca || (e.nome + ' ' + e.slug + ' ' + e.construtora).toLowerCase().includes(busca)).slice(0, 20)
        .map(e => ({ id: e.id, nome: e.nome, construtora: e.construtora, cidade: e.cidade, status: e.status }));
      return res.status(200).json({ success: true, empreendimentos: lista });
    }
    if (b.action === 'vendas') {
      if (!ehUuid(b.lancamentoId)) return res.status(400).json({ success: false, error: 'Empreendimento inválido.' });
      const [unidades, vendas] = await Promise.all([
        db.from('lancamento_unidades').select('id, unidade, tipologia, pavimento, preco, disponivel').eq('lancamento_id', b.lancamentoId).order('unidade', { ascending: true }).limit(1000),
        db.from('compra_vendas').select(CAMPOS_VENDA).eq('lancamento_id', b.lancamentoId).is('eliminacao_iniciada_em', null).order('criado_em', { ascending: false }).limit(100),
      ]);
      if (unidades.error || vendas.error) throw unidades.error || vendas.error;
      return res.status(200).json({ success: true,
        unidades: (unidades.data || []).map((u: any) => ({ id: u.id, unidade: u.unidade, tipologia: u.tipologia, pavimento: u.pavimento, preco: u.preco, disponivel: u.disponivel })),
        vendas: (vendas.data || []).map((v: any) => resumoVenda(req, v)) });
    }
    if (b.action === 'ficha') {
      if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
      const { data, error } = await db.from('compra_vendas').select(CAMPOS_VENDA).eq('id', b.vendaId).is('eliminacao_iniciada_em', null).maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ success: false, error: 'Venda não encontrada.' });
      return res.status(200).json({ success: true, venda: resumoVenda(req, data) });
    }
    if (b.action === 'buscar_cadastro') {
      const filtro = filtroBusca(b.termo);
      if (!filtro) return res.status(400).json({ success: false, error: 'Use ao menos três letras do nome, o telefone completo com DDD ou o CPF.' });
      const lista = await buscarCadastros(filtro);
      return res.status(200).json({ success: true, resultados: lista.map(r => ({
        referencia: referenciaCadastro(r), nome: r.nome, origem: r.origem, data: r.data,
        whatsapp: r.whatsapp && 'Final ' + r.whatsapp.slice(-4), traz: r.extras ? resumoExtras(r.extras) : [],
      })) });
    }
    if (b.action === 'conferir_valores' || b.action === 'definir_valores') {
      if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
      const gravar = b.action === 'definir_valores';
      // A Íris mostra o resumo (conferir_valores) e só grava com a confirmação da Gisele ou do Robson.
      if (gravar && b.confirmadoPor !== 'gisele' && b.confirmadoPor !== 'robson') {
        return res.status(400).json({ success: false, error: 'Mostre o resumo dos valores, peça a confirmação e informe confirmadoPor.' });
      }
      if (gravar) console.info(JSON.stringify({ ctx: 'iris definir valores', confirmadoPor: b.confirmadoPor }));
      const r = await definirValores(b.vendaId, { plano: b.plano, dia: b.dia, obs: b.obs }, gravar ? b.confirmadoPor : '', !gravar);
      return res.status(r.status).json(r.corpo);
    }
    if (b.action === 'conferir_ficha' || b.action === 'registrar_ficha') {
      if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
      const gravar = b.action === 'registrar_ficha';
      if (gravar && b.confirmadoPor !== 'gisele' && b.confirmadoPor !== 'robson') {
        return res.status(400).json({ success: false, error: 'Mostre o resumo da ficha, peça a confirmação e informe confirmadoPor.' });
      }
      if (gravar) console.info(JSON.stringify({ ctx: 'iris registrar ficha', confirmadoPor: b.confirmadoPor }));
      const r = await fichaPelaEquipe(b.vendaId, b.ficha, gravar ? b.confirmadoPor : '', !gravar);
      return res.status(r.status).json(r.corpo.gravado ? { ...r.corpo, painel: painel(req, b.vendaId) } : r.corpo);
    }
    if (b.action === 'conferir_complemento' || b.action === 'completar_ficha') {
      if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
      const gravar = b.action === 'completar_ficha';
      if (gravar && b.confirmadoPor !== 'gisele' && b.confirmadoPor !== 'robson') {
        return res.status(400).json({ success: false, error: 'Mostre as mudanças, peça a confirmação e informe confirmadoPor.' });
      }
      if (gravar) console.info(JSON.stringify({ ctx: 'iris completar ficha', confirmadoPor: b.confirmadoPor, vendaId: b.vendaId }));
      const r = await completarFicha(b.vendaId, { ficha: b.ficha, soEmBranco: b.soEmBranco, versao: b.versao }, gravar ? b.confirmadoPor : '', !gravar);
      return res.status(r.status).json(r.corpo.gravado ? { ...r.corpo, painel: painel(req, b.vendaId) } : r.corpo);
    }
    if (b.action === 'pdf_ficha') {
      const r = await pdfDaFicha(b.vendaId, b.pedidoPor);
      if (r.status === 200) console.info(JSON.stringify({ ctx: 'iris pdf ficha', pedidoPor: b.pedidoPor, vendaId: b.vendaId }));
      return res.status(r.status).json(r.corpo);
    }
    if (b.action === 'previa_assinatura' || b.action === 'aprovar_assinatura') {
      if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
      if (b.action === 'previa_assinatura') {
        const p = await previaAssinatura(b.vendaId);
        if (!p.encontrada) return res.status(404).json({ success: false, error: 'Venda não encontrada.' });
        return res.status(200).json({ success: true, ...p, painel: painel(req, b.vendaId) });
      }
      // A Íris mostra a prévia à Gisele e só chama com a confirmação dela (ou do Robson).
      if (b.confirmadoPor !== 'gisele' && b.confirmadoPor !== 'robson') {
        return res.status(400).json({ success: false, error: 'Mostre a prévia à Gisele, peça a confirmação e informe confirmadoPor.' });
      }
      console.info(JSON.stringify({ ctx: 'iris aprovar assinatura', confirmadoPor: b.confirmadoPor }));
      const r = await aprovarAssinatura(b.vendaId, b.confirmadoPor, { method: req.method, headers: req.headers });
      return res.status(r.status).json(r.corpo);
    }
    // criar_convite
    if (b.confirmadoPor !== 'gisele' && b.confirmadoPor !== 'robson') {
      return res.status(400).json({ success: false, error: 'Peça a confirmação da Gisele ou do Robson e informe confirmadoPor.' });
    }
    const { confirmadoPor, action: _a, ...resto } = b;
    const corpo = { ...resto, action: 'criar', preencherFicha: true };
    console.info(JSON.stringify({ ctx: 'iris criar convite', confirmadoPor, comCadastro: Boolean(b.cadastroReferencia && b.cadastroAutorizado === true) }));
    const alvo = await nomesDaVenda(db, b.lancamentoId, b.unidadeId);
    // Com o link novo, devolve também a mensagem pronta para a equipe encaminhar ao cliente.
    const saida = {
      codigo: 200,
      status(c: number) { saida.codigo = c; return saida; },
      json(r: any) {
        const pronta = r?.success === true && typeof r.link === 'string' && typeof r.codigo === 'string';
        return res.status(saida.codigo).json(pronta
          ? { ...r, mensagem: mensagemConvite({ clienteNome: String(b.clienteNome || ''), empreendimento: alvo.empreendimento, unidade: alvo.unidade, link: r.link, codigo: r.codigo, expiraEm: r.expiraEm }) }
          : r);
      },
    };
    // Os cabeçalhos da requisição do Node ficam no protótipo e se perdem num spread: repassa explicitamente.
    return criar({ method: req.method, headers: req.headers, body: corpo }, saida);
  } catch (e) {
    const diagnostico = logErro('iris consulta', e);
    return res.status(502).json({ success: false, error: 'Não foi possível consultar agora.', diagnostico });
  }
}

export default rota(handler, {
  metodos: ['POST'], limiteBytes: 16 * 1024, textoMax: 8000,
  campos: [...new Set(Object.values(ACOES).flat())],
});
