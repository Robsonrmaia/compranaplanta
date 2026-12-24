import { fichaCompleta } from '../lib/server/areias-valores.js';
import { cadastroPorReferencia, complementos, limparExtras, mesmoNome } from '../lib/server/cadastros.js';
import { origemEsperada, requireAdmin } from '../lib/server/session.js';
import { getServerSupabase } from '../lib/server/supabase.js';
import { rota, somenteCampos } from '../lib/server/http.js';
import { logErro, type Contexto } from '../lib/server/log.js';
import { gerarToken, gerarCodigo, hashConvite, linkConvite, situacaoConvite, validadeDias } from '../lib/server/convites.js';
import { ehUuid, nomeCliente, rotuloUnidade, tabelasPendentes, whatsappBr } from '../lib/server/vendas.js';
import { aprovarAssinatura, liberarAssinatura, previaAssinatura, situacaoAssinatura } from '../lib/server/assinatura.js';

const PENDENTE = { success: false, code: 'tabelas_pendentes', error: 'As tabelas de vendas ainda não foram criadas no banco.' };

/** GET ?lancamento=<id>: unidades do empreendimento e vendas já abertas, com a situação do link. */
async function listar(req: any, res: any) {
  const fichaId = new URL(req.url || '/', 'http://x').searchParams.get('areias');
  if (fichaId !== null) {
    if (!ehUuid(fichaId)) return res.status(400).json({success:false});
    const {data,error} = await getServerSupabase().from('compra_vendas')
      .select('proposta:dados->areias,valores:dados->valores,enviada_em').eq('id', fichaId)
      .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).maybeSingle();
    if (error || !data?.proposta) return res.status(404).json({success:false});
    // A parte 04 (valores) é definida pela equipe depois do envio: o painel mostra a ficha completa.
    return res.status(200).json({success:true, campos:fichaCompleta({ areias: data.proposta, valores: data.valores }), recebida:data.enviada_em});
  }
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
    const diagnostico = logErro('vendas unidades', erroUnidades);
    return res.status(502).json({ success: false, error: 'Não foi possível ler as unidades.', diagnostico });
  }

  const { data: vendas, error } = await supabase
    .from('compra_vendas')
    .select('id, unidade_id, unidade_rotulo, cliente_nome, cliente_whatsapp, status, criado_em, enviada_em, inicio:dados->inicio->>email, assinatura:dados->assinatura, compra_convites(expira_em, revogado_em, criado_em, ultimo_acesso_em, acessos)')
    .eq('lancamento_id', lancamentoId)
    .order('criado_em', { ascending: false })
    .limit(200);
  const pendente = Boolean(error && tabelasPendentes(error));
  if (error && !pendente) {
    const diagnostico = logErro('vendas listar', error);
    return res.status(502).json({ success: false, error: 'Não foi possível ler as vendas.', diagnostico });
  }

  return res.status(200).json({
    success: true,
    tabelasPendentes: pendente,
    unidades: (unidades || []).map((u: any) => ({
      id: u.id, rotulo: rotuloUnidade(u) || 'Unidade', pavimento: u.pavimento || '', preco: u.preco ?? null, disponivel: u.disponivel !== false,
    })),
    vendas: (vendas || []).map((v: any) => ({
      id: v.id, unidadeId: v.unidade_id, unidade: v.unidade_rotulo, clienteNome: v.cliente_nome, clienteWhatsapp: v.cliente_whatsapp,
      email: complementos({ email: v.inicio }).email, status: v.status, criadoEm: v.criado_em, enviadaEm: v.enviada_em, convite: situacaoConvite(v.compra_convites),
      assinatura: situacaoAssinatura(v.assinatura),
    })),
  });
}

/** Traduz os erros das RPCs (códigos definidos na migração) em respostas sem detalhes internos. */
function responderErroRpc(res: any, error: any, contexto: Contexto, naoEncontrado: string) {
  const codigo = String(error?.code || '');
  if (tabelasPendentes(error)) return res.status(503).json(PENDENTE);
  if (codigo === 'P0002') return res.status(404).json({ success: false, error: naoEncontrado });
  if (codigo === 'CN001') return res.status(400).json({ success: false, error: 'A unidade não pertence a este empreendimento.' });
  if (codigo === 'CN002') return res.status(409).json({ success: false, code: 'chave_reutilizada', error: 'Este envio já foi usado com outros dados. Feche o formulário e tente de novo.' });
  if (codigo === '55000') return res.status(409).json({ success: false, code: 'venda_encerrada', error: 'Esta venda já não aceita novo link.' });
  if (codigo === '22023') return res.status(400).json({ success: false, error: 'Dados inválidos.' });
  const diagnostico = logErro(contexto, error);
  return res.status(502).json({ success: false, error: 'Não foi possível concluir agora. Tente de novo.', diagnostico });
}

const linhaDe = (data: any) => (Array.isArray(data) ? data[0] : data);
const CAMPOS_CRIAR = ['action', 'chaveIdempotencia', 'lancamentoId', 'unidadeId', 'clienteNome', 'clienteWhatsapp', 'validadeDias', 'email', 'profissao', 'nacionalidade', 'preencherFicha', 'cadastroTermo', 'cadastroReferencia', 'cadastroAutorizado'] as const;
const CAMPOS_LINK = ['action', 'vendaId', 'validadeDias'] as const;
const CAMPOS_CANCELAR = ['action', 'vendaId'] as const;
const CAMPOS_ASSINATURA = ['action', 'vendaId', 'versao'] as const;
const CAMPOS_CONSULTAR = ['action', 'chaveIdempotencia', 'lancamentoId'] as const;

/**
 * Venda + primeiro convite numa única transação (RPC). A chave de idempotência vem do painel.
 * Repetir o mesmo envio (resposta perdida, clique duplo, nova tentativa) devolve a venda existente
 * SEM link: o banco não cria nem revoga convite, então o link já entregue continua valendo e um
 * link cancelado continua cancelado. Como só o HMAC do par fica no banco, o link original não
 * pode ser mostrado de novo; para recuperá-lo, o administrador gera um novo de forma explícita.
 */
export async function criar(req: any, res: any) {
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
  const codigo = gerarCodigo();
  const { data, error } = await getServerSupabase().rpc('compra_criar_venda_com_convite', {
    p_chave: b.chaveIdempotencia, p_lancamento_id: b.lancamentoId, p_unidade_id: unidadeId,
    p_cliente_nome: nome, p_cliente_whatsapp: whatsapp, p_token_hash: hashConvite(token, codigo), p_dias: validadeDias(b.validadeDias),
  });
  if (error) return responderErroRpc(res, error, 'vendas criar', 'Empreendimento não encontrado.');
  const linha = linhaDe(data);
  if (!linha?.venda_id) {
    const diagnostico = logErro('vendas criar sem retorno');
    return res.status(502).json({ success: false, error: 'Não foi possível abrir a venda.', diagnostico });
  }
  if (linha.reaproveitada === true) {
    return res.status(200).json({
      success: true, vendaId: linha.venda_id, reaproveitada: true, clienteWhatsapp: whatsapp,
      link: null, linkAtivo: Boolean(linha.expira_em), expiraEm: linha.expira_em || null,
    });
  }
  // A criação é atômica. Os campos opcionais não podem apagar uma ficha já iniciada.
  let aviso: string | undefined;
  let inicio: Record<string, unknown> = { ...complementos(b), versao: 1 };
  // Cadastro anterior (locação, temporada, compra): só com a autorização marcada pela equipe. A busca é
  // refeita aqui, então o painel nunca recebe nem reenvia CPF, RG, endereço ou dados do cônjuge.
  if (b.preencherFicha === true && b.cadastroReferencia !== undefined && b.cadastroAutorizado === true) {
    try {
      const cadastro = await cadastroPorReferencia(b.cadastroTermo, b.cadastroReferencia);
      if (!cadastro?.extras) aviso = 'Venda criada com os dados básicos. O cadastro anterior mudou ou não foi encontrado; busque de novo para completar.';
      else if (!mesmoNome(cadastro.nome, nome)) aviso = 'Venda criada com os dados básicos. O nome da venda é diferente do cadastro escolhido, então o cadastro anterior não foi usado.';
      else inicio = { ...inicio, versao: 2, cadastro: { ...limparExtras(cadastro.extras), origem: cadastro.origem, autorizadoEm: new Date().toISOString() } };
    } catch {
      aviso = 'Venda criada com os dados básicos. A busca do cadastro anterior falhou agora.';
    }
  }
  if (b.preencherFicha === true) {
    try {
      const gravacao = await getServerSupabase().from('compra_vendas')
        .update({ dados: { inicio } }).eq('id', linha.venda_id).eq('chave_idempotencia', b.chaveIdempotencia)
        .eq('status', 'aguardando_cliente').eq('dados', '{}').is('eliminacao_iniciada_em', null)
        .is('dados_removidos_em', null).select('id').maybeSingle();
      if (gravacao.error || !gravacao.data) throw new Error();
    } catch {
      aviso = 'Venda criada. Não foi possível confirmar o preenchimento inicial. Peça ao comprador que confira a ficha.';
    }
  }
  // O link só existe nesta resposta: o banco guarda apenas o HMAC do par.
  return res.status(201).json({
    success: true, vendaId: linha.venda_id, reaproveitada: false, clienteWhatsapp: whatsapp, aviso,
    link: linkConvite(origem, token, codigo), codigo, linkAtivo: true, expiraEm: linha.expira_em || null,
  });
}

/**
 * Recuperação de envio com resultado incerto (rede caiu, página recarregada, painel fechado):
 * o painel guarda só a chave do envio e pergunta se ele chegou a criar a venda. Não cria nada.
 */
async function consultarEnvio(req: any, res: any) {
  const b = req.body || {};
  if (!somenteCampos(b, CAMPOS_CONSULTAR)) return res.status(400).json({ success: false, error: 'Campo não permitido.' });
  if (!ehUuid(b.chaveIdempotencia) || !ehUuid(b.lancamentoId)) return res.status(400).json({ success: false, error: 'Envio inválido.' });
  const { data, error } = await getServerSupabase()
    .from('compra_vendas')
    .select('id, cliente_nome, cliente_whatsapp, status, compra_convites(expira_em, revogado_em, criado_em, ultimo_acesso_em, acessos)')
    .eq('chave_idempotencia', b.chaveIdempotencia)
    .eq('lancamento_id', b.lancamentoId)
    .maybeSingle();
  if (error) return responderErroRpc(res, error, 'vendas consultar envio', 'Venda não encontrada.');
  if (!data) return res.status(200).json({ success: true, encontrada: false });
  return res.status(200).json({
    success: true, encontrada: true, vendaId: data.id, clienteNome: data.cliente_nome, clienteWhatsapp: data.cliente_whatsapp,
    status: data.status, convite: situacaoConvite(data.compra_convites),
  });
}

/** Novo link: a RPC trava a venda, recusa venda encerrada e troca o convite aberto. */
export async function gerarNovoLink(req: any, res: any) {
  const b = req.body || {};
  if (!somenteCampos(b, CAMPOS_LINK)) return res.status(400).json({ success: false, error: 'Campo não permitido.' });
  if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
  const origem = origemEsperada(req);
  if (!origem) return res.status(400).json({ success: false, error: 'Origem do app desconhecida.' });
  const token = gerarToken();
  const codigo = gerarCodigo();
  const { data, error } = await getServerSupabase().rpc('compra_criar_convite', { p_venda_id: b.vendaId, p_token_hash: hashConvite(token, codigo), p_dias: validadeDias(b.validadeDias) });
  if (error) return responderErroRpc(res, error, 'vendas novo link', 'Venda não encontrada.');
  return res.status(200).json({ success: true, vendaId: b.vendaId, link: linkConvite(origem, token, codigo), codigo, expiraEm: linhaDe(data)?.expira_em || null });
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

/** Prévia (quem assina e o que impede) e aprovação do envio da proposta ao ClickSign. */
async function assinatura(req: any, res: any, acao: string) {
  const b = req.body || {};
  if (!somenteCampos(b, CAMPOS_ASSINATURA)) return res.status(400).json({ success: false, error: 'Campo não permitido.' });
  if (!ehUuid(b.vendaId)) return res.status(400).json({ success: false, error: 'Venda inválida.' });
  try {
    if (acao === 'previa_assinatura') {
      const p = await previaAssinatura(b.vendaId);
      if (!p.encontrada) return res.status(404).json({ success: false, error: 'Venda não encontrada.' });
      return res.status(200).json({ success: true, ...p });
    }
    if (acao === 'aprovar_assinatura' && typeof b.versao !== 'string') return res.status(400).json({ success: false, error: 'Atualize a página e veja a prévia de novo antes de enviar.' });
    const r = acao === 'liberar_assinatura' ? await liberarAssinatura(b.vendaId) : await aprovarAssinatura(b.vendaId, 'painel', req, b.versao);
    return res.status(r.status).json(r.corpo);
  } catch (e) {
    const diagnostico = logErro('assinatura aprovar', e);
    return res.status(502).json({ success: false, error: 'Não foi possível concluir agora. Nada foi enviado ao cliente.', diagnostico });
  }
}

async function handler(req: any, res: any) {
  if (!requireAdmin(req, res)) return;
  if (String(req.method).toUpperCase() === 'GET') return listar(req, res);
  const acao = String(req.body?.action || '');
  if (acao === 'criar') return criar(req, res);
  if (acao === 'novo_link') return gerarNovoLink(req, res);
  if (acao === 'cancelar_link') return cancelarLink(req, res);
  if (acao === 'consultar_envio') return consultarEnvio(req, res);
  if (acao === 'previa_assinatura' || acao === 'aprovar_assinatura' || acao === 'liberar_assinatura') return assinatura(req, res, acao);
  return res.status(400).json({ success: false, error: 'Ação inválida.' });
}

export default rota(handler, {
  metodos: ['GET', 'POST'],
  limiteBytes: 2 * 1024,
  campos: [...new Set([...CAMPOS_CRIAR, ...CAMPOS_LINK, ...CAMPOS_CANCELAR, ...CAMPOS_CONSULTAR, ...CAMPOS_ASSINATURA])],
});
