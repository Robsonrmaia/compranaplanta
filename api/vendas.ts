import { origemEsperada, requireAdmin } from '../lib/server/session.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { rota } from '../lib/server/http.js';
import { gerarToken, hashToken, linkConvite, situacaoConvite, validadeDias } from '../lib/server/convites.js';
import { ehUuid, nomeCliente, rotuloUnidade, tabelasPendentes, whatsappBr } from '../lib/server/vendas.js';

const PENDENTE = { success: false, code: 'tabelas_pendentes', error: 'As tabelas de vendas ainda não foram criadas no banco.' };
const nomeDoLancamento = (l: any) => {
  const nome = typeof l?.ficha?.nome === 'string' ? l.ficha.nome.replace(/\s+/g, ' ').trim() : '';
  return (nome || String(l?.slug || 'Empreendimento')).slice(0, 200);
};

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
    console.error('[vendas] unidades', erroUnidades.message);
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
    console.error('[vendas] listar', error.message);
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

type Convite = { link: string; expiraEm: string | null };

/** Gera o link. Em caso de erro já responde e devolve null. */
async function novoConvite(req: any, res: any, vendaId: string, dias: number): Promise<Convite | null> {
  const origem = origemEsperada(req);
  if (!origem) { res.status(400).json({ success: false, error: 'Origem do app desconhecida.' }); return null; }
  const token = gerarToken();
  const { data, error } = await getServerSupabase().rpc('compra_criar_convite', { p_venda_id: vendaId, p_token_hash: hashToken(token), p_dias: dias });
  if (error) {
    if (tabelasPendentes(error)) res.status(503).json(PENDENTE);
    else if (String(error.code) === 'P0002') res.status(404).json({ success: false, error: 'Venda não encontrada.' });
    else { console.error('[vendas] convite', error.message); res.status(502).json({ success: false, error: 'Não foi possível gerar o link.' }); }
    return null;
  }
  const linha = Array.isArray(data) ? data[0] : data;
  // O link só existe nesta resposta: o banco guarda apenas o hash do token.
  return { link: linkConvite(origem, token), expiraEm: linha?.expira_em || null };
}

async function criar(req: any, res: any) {
  const b = req.body || {};
  if (!ehUuid(b.lancamentoId)) return res.status(400).json({ success: false, error: 'Empreendimento inválido.' });
  if (b.unidadeId !== undefined && b.unidadeId !== null && b.unidadeId !== '' && !ehUuid(b.unidadeId)) {
    return res.status(400).json({ success: false, error: 'Unidade inválida.' });
  }
  const nome = nomeCliente(b.clienteNome);
  if (!nome) return res.status(400).json({ success: false, error: 'Informe o nome do cliente (2 a 160 caracteres).' });
  const whatsapp = whatsappBr(b.clienteWhatsapp);
  if (whatsapp === undefined) return res.status(400).json({ success: false, error: 'WhatsApp inválido. Use DDD e número.' });

  const supabase = getServerSupabase();
  const { data: lancamento, error: erroL } = await supabase.from('lancamentos').select('id, slug, ficha').eq('id', b.lancamentoId).maybeSingle();
  if (erroL) { console.error('[vendas] lancamento', erroL.message); return res.status(502).json({ success: false, error: 'Não foi possível ler o empreendimento.' }); }
  if (!lancamento) return res.status(404).json({ success: false, error: 'Empreendimento não encontrado.' });

  let unidadeId: string | null = null;
  let unidadeRotulo: string | null = null;
  if (b.unidadeId) {
    const { data: unidade, error: erroU } = await supabase
      .from('lancamento_unidades').select('id, unidade, tipologia').eq('id', b.unidadeId).eq('lancamento_id', b.lancamentoId).maybeSingle();
    if (erroU) { console.error('[vendas] unidade', erroU.message); return res.status(502).json({ success: false, error: 'Não foi possível ler a unidade.' }); }
    if (!unidade) return res.status(400).json({ success: false, error: 'A unidade não pertence a este empreendimento.' });
    unidadeId = unidade.id;
    unidadeRotulo = rotuloUnidade(unidade);
  }

  const { data: venda, error } = await supabase.from('compra_vendas').insert({
    lancamento_id: lancamento.id, unidade_id: unidadeId, unidade_rotulo: unidadeRotulo,
    empreendimento_nome: nomeDoLancamento(lancamento), cliente_nome: nome, cliente_whatsapp: whatsapp,
  }).select('id').single();
  if (error) {
    if (tabelasPendentes(error)) return res.status(503).json(PENDENTE);
    console.error('[vendas] criar', error.message);
    return res.status(502).json({ success: false, error: 'Não foi possível abrir a venda.' });
  }

  const convite = await novoConvite(req, res, venda.id, validadeDias(b.validadeDias));
  if (!convite) return;
  return res.status(201).json({ success: true, vendaId: venda.id, clienteWhatsapp: whatsapp, ...convite });
}

async function gerarNovoLink(req: any, res: any) {
  const b = req.body || {};
  if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
  const { data: venda, error } = await getServerSupabase().from('compra_vendas').select('id, status').eq('id', b.vendaId).maybeSingle();
  if (error) {
    if (tabelasPendentes(error)) return res.status(503).json(PENDENTE);
    console.error('[vendas] ler venda', error.message);
    return res.status(502).json({ success: false, error: 'Não foi possível ler a venda.' });
  }
  if (!venda) return res.status(404).json({ success: false, error: 'Venda não encontrada.' });
  if (venda.status === 'cancelada' || venda.status === 'concluida') {
    return res.status(409).json({ success: false, error: 'Esta venda está encerrada.' });
  }
  const convite = await novoConvite(req, res, venda.id, validadeDias(b.validadeDias));
  if (!convite) return;
  return res.status(200).json({ success: true, vendaId: venda.id, ...convite });
}

async function cancelarLink(req: any, res: any) {
  const b = req.body || {};
  if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
  const { error } = await getServerSupabase()
    .from('compra_convites').update({ revogado_em: new Date().toISOString() })
    .eq('venda_id', b.vendaId).is('revogado_em', null);
  if (error) {
    if (tabelasPendentes(error)) return res.status(503).json(PENDENTE);
    console.error('[vendas] cancelar link', error.message);
    return res.status(502).json({ success: false, error: 'Não foi possível cancelar o link.' });
  }
  return res.status(200).json({ success: true });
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

export default rota(handler, { metodos: ['GET', 'POST'] });
