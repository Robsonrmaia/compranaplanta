import { origemEsperada, requireAdmin } from '../lib/server/session.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { rota, somenteCampos } from '../lib/server/http.js';
import { logErro } from '../lib/server/log.js';
import { gerarToken, hashToken, linkConvite, situacaoConvite, validadeDias } from '../lib/server/convites.js';
import { ehUuid, nomeCliente, rotuloUnidade, tabelasPendentes, whatsappBr } from '../lib/server/vendas.js';

const PENDENTE = { success: false, code: 'tabelas_pendentes', error: 'As tabelas de vendas ainda não foram criadas no banco.' };

/** GET ?lancamento=<id>: unidades do empreendimento e vendas já abertas, com a situação do link. */
async function listar(req: any, res: any) {
  const lancamentoId = String(req?.query?.lancamento || new URL(req.url || '/', 'http://x').searchParams.get('lancamento') || '');
  if (!ehUuid(lancamentoId)) return res.status(400).json({ success: false, error: 'Empreendimento inválido.' });
  const supabase = getServerSupabase();

  const { data: unidades, error: erroUnidades } = await supabase
    .from('lancamento_unidades')
    .select('id, unidade, tipologia, pavimento, preco, disponivel')
    .eq('lancamento_id', lancamentoId)
    .order('unidade', { ascending: true })
    .limit(1000);
  if (erroUnidades) {
    logErro('vendas unidades', erroUnidades);
    return res.status(502).json({ success: false, error: 'Não foi possível ler as unidades.' });
  }

  const { data: vendas, error } = await supabase
    .from('compra_vendas')
    .select('id, unidade_id, unidade_rotulo, cliente_nome, cliente_whatsapp, status, criado_em, enviada_em, compra_convites(expira_em, revogado_em, criado_em, ultimo_acesso_em, acessos)')
    .eq('lancamento_id', lancamentoId)
    .order('criado_em', { ascending: false })
    .limit(200);
  const pendente = Boolean(error && tabelasPendentes(error));
  if (error && !pendente) {
    logErro('vendas listar', error);
    return res.status(502).json({ success: false, error: 'Não foi possível ler as vendas.' });
  }

  return res.status(200).json({
    success: true,
    tabelasPendentes: pendente,
    unidades: (unidades || []).map((u: any) => ({
      id: u.id, rotulo: rotuloUnidade(u) || 'Unidade', pavimento: u.pavimento || '', preco: u.preco ?? null, disponivel: u.disponivel !== false,
    })),
    vendas: (vendas || []).map((v: any) => ({
      id: v.id, unidadeId: v.unidade_id, unidade: v.unidade_rotulo, clienteNome: v.cliente_nome, clienteWhatsapp: v.cliente_whatsapp,
      status: v.status, criadoEm: v.criado_em, enviadaEm: v.enviada_em, convite: situacaoConvite(v.compra_convites),
    })),
  });
}

/** Traduz os erros das RPCs (códigos definidos na migração) em respostas sem detalhes internos. */
function responderErroRpc(res: any, error: any, contexto: string, naoEncontrado: string) {
  const codigo = String(error?.code || '');
  if (tabelasPendentes(error)) return res.status(503).json(PENDENTE);
  if (codigo === 'P0002') return res.status(404).json({ success: false, error: naoEncontrado });
  if (codigo === 'CN001') return res.status(400).json({ success: false, error: 'A unidade não pertence a este empreendimento.' });
  if (codigo === 'CN002') return res.status(409).json({ success: false, code: 'chave_reutilizada', error: 'Este envio já foi usado com outros dados. Feche o formulário e tente de novo.' });
  if (codigo === '55000') return res.status(409).json({ success: false, code: 'venda_encerrada', error: 'Esta venda já não aceita novo link.' });
  if (codigo === '22023') return res.status(400).json({ success: false, error: 'Dados inválidos.' });
  logErro(contexto, error);
  return res.status(502).json({ success: false, error: 'Não foi possível concluir agora. Tente de novo.' });
}

const linhaDe = (data: any) => (Array.isArray(data) ? data[0] : data);
const CAMPOS_CRIAR = ['action', 'chaveIdempotencia', 'lancamentoId', 'unidadeId', 'clienteNome', 'clienteWhatsapp', 'validadeDias'] as const;
const CAMPOS_LINK = ['action', 'vendaId', 'validadeDias'] as const;
const CAMPOS_CANCELAR = ['action', 'vendaId'] as const;

/**
 * Venda + primeiro convite numa única transação (RPC). A chave de idempotência vem do painel:
 * repetir o mesmo envio (resposta perdida, clique duplo) não duplica a venda; gera outro link e
 * revoga o anterior, cujo token se perdeu. O token original nunca vai ao banco, só o hash.
 */
async function criar(req: any, res: any) {
  const b = req.body || {};
  if (!somenteCampos(b, CAMPOS_CRIAR)) return res.status(400).json({ success: false, error: 'Campo não permitido.' });
  if (!ehUuid(b.chaveIdempotencia)) return res.status(400).json({ success: false, error: 'Envio inválido. Atualize a página.' });
  if (!ehUuid(b.lancamentoId)) return res.status(400).json({ success: false, error: 'Empreendimento inválido.' });
  const unidadeId = b.unidadeId === undefined || b.unidadeId === null || b.unidadeId === '' ? null : b.unidadeId;
  if (unidadeId !== null && !ehUuid(unidadeId)) return res.status(400).json({ success: false, error: 'Unidade inválida.' });
  const nome = nomeCliente(b.clienteNome);
  if (!nome) return res.status(400).json({ success: false, error: 'Informe o nome do cliente (2 a 160 caracteres).' });
  const whatsapp = whatsappBr(b.clienteWhatsapp);
  if (whatsapp === undefined) return res.status(400).json({ success: false, error: 'WhatsApp inválido. Use DDD e número.' });
  const origem = origemEsperada(req);
  if (!origem) return res.status(400).json({ success: false, error: 'Origem do app desconhecida.' });

  const token = gerarToken();
  const { data, error } = await getServerSupabase().rpc('compra_criar_venda_com_convite', {
    p_chave: b.chaveIdempotencia, p_lancamento_id: b.lancamentoId, p_unidade_id: unidadeId,
    p_cliente_nome: nome, p_cliente_whatsapp: whatsapp, p_token_hash: hashToken(token), p_dias: validadeDias(b.validadeDias),
  });
  if (error) return responderErroRpc(res, error, 'vendas criar', 'Empreendimento não encontrado.');
  const linha = linhaDe(data);
  if (!linha?.venda_id) { logErro('vendas criar sem retorno'); return res.status(502).json({ success: false, error: 'Não foi possível abrir a venda.' }); }
  // O link só existe nesta resposta: o banco guarda apenas o hash do token.
  return res.status(linha.reaproveitada ? 200 : 201).json({
    success: true, vendaId: linha.venda_id, reaproveitada: linha.reaproveitada === true, clienteWhatsapp: whatsapp,
    link: linkConvite(origem, token), expiraEm: linha.expira_em || null,
  });
}

/** Novo link: a RPC trava a venda, recusa venda encerrada e troca o convite aberto. */
async function gerarNovoLink(req: any, res: any) {
  const b = req.body || {};
  if (!somenteCampos(b, CAMPOS_LINK)) return res.status(400).json({ success: false, error: 'Campo não permitido.' });
  if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
  const origem = origemEsperada(req);
  if (!origem) return res.status(400).json({ success: false, error: 'Origem do app desconhecida.' });
  const token = gerarToken();
  const { data, error } = await getServerSupabase().rpc('compra_criar_convite', { p_venda_id: b.vendaId, p_token_hash: hashToken(token), p_dias: validadeDias(b.validadeDias) });
  if (error) return responderErroRpc(res, error, 'vendas novo link', 'Venda não encontrada.');
  return res.status(200).json({ success: true, vendaId: b.vendaId, link: linkConvite(origem, token), expiraEm: linhaDe(data)?.expira_em || null });
}

/** Cancelar link: mesma trava da venda que a criação e a renovação usam. */
async function cancelarLink(req: any, res: any) {
  const b = req.body || {};
  if (!somenteCampos(b, CAMPOS_CANCELAR)) return res.status(400).json({ success: false, error: 'Campo não permitido.' });
  if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
  const { data, error } = await getServerSupabase().rpc('compra_cancelar_convites', { p_venda_id: b.vendaId });
  if (error) return responderErroRpc(res, error, 'vendas cancelar link', 'Venda não encontrada.');
  return res.status(200).json({ success: true, cancelados: Number(data) || 0 });
}

async function handler(req: any, res: any) {
  if (!requireAdmin(req, res)) return;
  if (String(req.method).toUpperCase() === 'GET') return listar(req, res);
  const acao = String(req.body?.action || '');
  if (acao === 'criar') return criar(req, res);
  if (acao === 'novo_link') return gerarNovoLink(req, res);
  if (acao === 'cancelar_link') return cancelarLink(req, res);
  return res.status(400).json({ success: false, error: 'Ação inválida.' });
}

export default rota(handler, {
  metodos: ['GET', 'POST'],
  limiteBytes: 2 * 1024,
  campos: [...new Set([...CAMPOS_CRIAR, ...CAMPOS_LINK, ...CAMPOS_CANCELAR])],
});
