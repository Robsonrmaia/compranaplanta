import { ehAreias } from '../impressao/areias';
import { BuscaCadastro, Assinatura, FONTES } from './CadastroCompra';
import { EnvioAssinatura, type SituacaoAssinatura } from './EnvioAssinatura';
import { mensagemConvite } from '../convite/mensagem';

// Cadastro anterior escolhido na busca. O painel guarda só a referência: CPF, RG, endereço e cônjuge
// ficam no servidor e só entram na venda com a autorização marcada.
const SEM_CADASTRO = { cadastroReferencia: '', cadastroTermo: '', cadastroOrigem: '', cadastroTraz: [] as string[], cadastroAutorizado: false };
const FORM_VAZIO = { unidadeId: '', clienteNome: '', clienteWhatsapp: '', preencherFicha: false, email: '', profissao: '', nacionalidade: '', validadeDias: 7, ...SEM_CADASTRO };
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Link2, MessageCircle, RefreshCw, X, XCircle } from 'lucide-react';
import { api, ErroApi } from '../lib/api';
import { envioPendente, respostaDefinitiva } from '../lib/envioPendente';

type Empreendimento = { id: string; nome: string; construtora: string };
type Unidade = { id: string; rotulo: string; pavimento: string; preco: number | null; disponivel: boolean };
type Convite = { situacao: 'aberto' | 'expirado' | 'cancelado' | 'sem_link'; expiraEm: string | null; ultimoAcesso: string | null; acessos: number };
type Venda = {
  email?: string;
  id: string; unidadeId: string | null; unidade: string | null; clienteNome: string; clienteWhatsapp: string | null;
  status: string; criadoEm: string; enviadaEm: string | null; convite: Convite; assinatura?: SituacaoAssinatura;
};
type Resposta = { tabelasPendentes: boolean; unidades: Unidade[]; vendas: Venda[] };
type LinkNovo = { codigo: string; vendaId: string; link: string; expiraEm: string | null; clienteNome: string; whatsapp: string | null; empreendimento: string; unidade: string | null };
type VendaRecuperada = { vendaId: string; clienteNome: string; clienteWhatsapp: string | null; linkAtivo: boolean };
type Consulta = { encontrada: boolean; vendaId?: string; clienteNome?: string; clienteWhatsapp?: string | null; convite?: Convite };


const VALIDADES = [3, 7, 15, 30];
const dataBr = (iso: string | null, comHora = false) => (iso ? new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', year: 'numeric', ...(comHora ? { hour: '2-digit', minute: '2-digit' } : {}),
}).format(new Date(iso)) : '');
const reais = (v: number | null) => (v === null ? '' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }));

const STATUS: Record<string, string> = {
  aguardando_cliente: 'Aguardando o cliente', enviada: 'Ficha enviada', em_analise: 'Em análise', concluida: 'Concluída', cancelada: 'Cancelada',
};
const SITUACAO: Record<Convite['situacao'], { texto: string; classe: string }> = {
  aberto: { texto: 'Link ativo', classe: 'bg-mare/10 text-oceano' },
  expirado: { texto: 'Link expirado', classe: 'bg-areia/15 text-amber-800' },
  cancelado: { texto: 'Link cancelado', classe: 'bg-slate-100 text-slate-600' },
  sem_link: { texto: 'Sem link', classe: 'bg-slate-100 text-slate-600' },
};

/** Rótulo curto da unidade para a mensagem: "302 · 2 quartos" vira "302". */
const unidadeCurta = (rotulo: string | null | undefined) => (rotulo ? rotulo.split(' · ')[0].trim() || null : null);

function LinkGerado({ dados, aoFechar }: { dados: LinkNovo; aoFechar: () => void }) {
  const [copiado, setCopiado] = useState<'' | 'mensagem' | 'link'>('');
  const caixa = useRef<HTMLDivElement>(null);
  // O formulário e a lista ficam abaixo: no celular o convite aparecia fora da tela. Rola até ele.
  useEffect(() => { caixa.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); caixa.current?.focus({ preventScroll: true }); }, []);
  const mensagem = mensagemConvite({ clienteNome: dados.clienteNome, empreendimento: dados.empreendimento, unidade: dados.unidade, link: dados.link, codigo: dados.codigo, expiraEm: dados.expiraEm });
  const copiar = async (qual: 'mensagem' | 'link') => {
    try { await navigator.clipboard.writeText(qual === 'mensagem' ? mensagem : dados.link); setCopiado(qual); setTimeout(() => setCopiado(''), 2000); } catch { /* o texto continua selecionável */ }
  };
  const whatsapp = `https://wa.me/${dados.whatsapp || ''}?text=${encodeURIComponent(mensagem)}`;
  // Confere o destinatário antes de abrir o WhatsApp: o link já abre a ficha do cliente.
  const confirmarDestino = (e: React.MouseEvent) => {
    const numero = dados.whatsapp ? `+${dados.whatsapp}` : 'um contato que você vai escolher no WhatsApp';
    if (!window.confirm(`Enviar a ficha de ${dados.clienteNome} para ${numero}? Confira se é o número do próprio cliente: o link já abre a ficha.`)) e.preventDefault();
  };
  return (
    <div ref={caixa} tabIndex={-1} className="scroll-mt-28 space-y-3 rounded-2xl border border-mare/30 bg-mare/5 p-4 outline-none">
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-atlantico"><Link2 size={16} /> Convite de {dados.clienteNome}</p>
        <button onClick={aoFechar} aria-label="Fechar" className="rounded p-1 text-slate-500 hover:bg-white"><X size={16} /></button>
      </div>
      <p className="text-xs text-slate-600">Mensagem pronta para o cliente. O link já leva o código ({dados.codigo}), então mande só para o número do próprio cliente.</p>
      <textarea readOnly value={mensagem} rows={12} onFocus={(e) => e.currentTarget.select()}
        className="w-full rounded-lg border border-nevoa/40 bg-white px-3 py-2 text-sm text-slate-700" />
      <div className="flex flex-wrap gap-2">
        <button onClick={() => copiar('mensagem')} className="flex items-center gap-2 rounded-lg bg-atlantico px-3 py-2 text-sm text-white hover:bg-oceano">
          {copiado === 'mensagem' ? <Check size={16} /> : <Copy size={16} />} {copiado === 'mensagem' ? 'Copiada' : 'Copiar mensagem'}
        </button>
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" onClick={confirmarDestino} className="flex items-center gap-2 rounded-lg border border-mare/40 bg-white px-3 py-2 text-sm text-oceano hover:bg-creme">
          <MessageCircle size={16} /> Abrir no WhatsApp
        </a>
        <button onClick={() => copiar('link')} className="flex items-center gap-2 rounded-lg border border-nevoa/40 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-creme">
          {copiado === 'link' ? <Check size={16} /> : <Copy size={16} />} {copiado === 'link' ? 'Copiado' : 'Copiar só o link'}
        </button>
      </div>
      <p className="text-xs text-slate-600">
        {dados.expiraEm ? `Válido até ${dataBr(dados.expiraEm, true)}. ` : ''}
        A mensagem, o link e o código aparecem só agora. Gerar outro convite invalida os anteriores.
      </p>
    </div>
  );
}

export default function PainelEmpreendimento({ empreendimento, aoFechar, aoExpirarSessao }: {
  empreendimento: Empreendimento; aoFechar: () => void; aoExpirarSessao: () => void;
}) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [linkNovo, setLinkNovo] = useState<LinkNovo | null>(null);
  const [form, setForm] = useState<typeof FORM_VAZIO>(FORM_VAZIO);
  const painel = useRef<HTMLDivElement>(null);

  const falha = (e: any) => { if (e?.status === 401) aoExpirarSessao(); else setErro(e?.message || 'Algo deu errado.'); };
  const carregar = () => api<Resposta>(`/api/vendas?lancamento=${encodeURIComponent(empreendimento.id)}`).then(setDados).catch(falha);

  useEffect(() => { carregar(); }, [empreendimento.id]); // recarrega ao trocar de empreendimento
  useEffect(() => {
    painel.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aoFechar]);

  // Venda criada num envio anterior cuja resposta se perdeu: o link original não volta (só o hash
  // fica no banco). O administrador decide se gera um novo.
  const [recuperada, setRecuperada] = useState<VendaRecuperada | null>(null);
  // Avisos ficam no topo do painel: rola até eles para não passarem despercebidos no celular.
  useEffect(() => { if (erro || recuperada) painel.current?.scrollTo({ top: 0, behavior: 'smooth' }); }, [erro, recuperada]);

  /** Pergunta ao servidor se o envio pendente criou a venda. true = resolvido (venda achada). */
  const consultarPendente = async (chave: string): Promise<boolean> => {
    const r = await api<Consulta>('/api/vendas', { method: 'POST', body: { action: 'consultar_envio', chaveIdempotencia: chave, lancamentoId: empreendimento.id } });
    if (!r.encontrada || !r.vendaId) return false;
    envioPendente.limpar(empreendimento.id);
    setRecuperada({ vendaId: r.vendaId, clienteNome: r.clienteNome || 'Cliente', clienteWhatsapp: r.clienteWhatsapp ?? null, linkAtivo: r.convite?.situacao === 'aberto' });
    await carregar();
    return true;
  };

  // Ao abrir o painel (ou recarregar a página), resolve um envio que ficou sem resposta.
  useEffect(() => {
    const chave = envioPendente.ler(empreendimento.id);
    if (chave) consultarPendente(chave).catch(() => { /* tenta de novo no próximo envio */ });
  }, [empreendimento.id]);

  const criar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(''); setEnviando(true); setRecuperada(null);
    try {
      let chave = envioPendente.ler(empreendimento.id);
      // Envio anterior incerto: primeiro descobre se ele criou a venda; se criou, não cria outra.
      if (chave && await consultarPendente(chave)) return;
      if (!chave) { chave = crypto.randomUUID(); envioPendente.gravar(empreendimento.id, chave); }
      try {
        const r = await api<{ vendaId: string; reaproveitada: boolean; aviso?: string; codigo: string | null; link: string | null; linkAtivo: boolean; expiraEm: string | null; clienteWhatsapp: string | null }>('/api/vendas', {
          method: 'POST',
          body: { action: 'criar', chaveIdempotencia: chave, lancamentoId: empreendimento.id, unidadeId: form.unidadeId || null, clienteNome: form.clienteNome, clienteWhatsapp: form.clienteWhatsapp, preencherFicha: form.preencherFicha, email: form.email, profissao: form.profissao, nacionalidade: form.nacionalidade, validadeDias: form.validadeDias,
            ...(form.preencherFicha && form.cadastroReferencia && form.cadastroTraz.length > 0 && {
              cadastroReferencia: form.cadastroReferencia, cadastroTermo: form.cadastroTermo, cadastroAutorizado: form.cadastroAutorizado,
            }) },
        });
        envioPendente.limpar(empreendimento.id);
        if (r.aviso) setErro(r.aviso);
        if (r.reaproveitada || !r.link || !r.codigo) {
          setRecuperada({ vendaId: r.vendaId, clienteNome: form.clienteNome.trim(), clienteWhatsapp: r.clienteWhatsapp, linkAtivo: r.linkAtivo });
        } else {
          setLinkNovo({ vendaId: r.vendaId, link: r.link, codigo: r.codigo, expiraEm: r.expiraEm, clienteNome: form.clienteNome.trim(), whatsapp: r.clienteWhatsapp,
            empreendimento: empreendimento.nome, unidade: unidadeCurta(dados?.unidades.find((u) => u.id === form.unidadeId)?.rotulo) });
        }
        setForm(FORM_VAZIO);
        await carregar();
      } catch (er) {
        if (er instanceof ErroApi && er.code === 'chave_reutilizada') {
          // A chave pendente já criou uma venda com outros dados: mostra essa venda em vez de duplicar.
          if (await consultarPendente(chave).catch(() => false)) return;
        }
        if (respostaDefinitiva(er)) envioPendente.limpar(empreendimento.id);
        throw er;
      }
    } catch (er) {
      if (!respostaDefinitiva(er)) {
        setErro('Não deu para confirmar se a venda foi criada. Tente de novo: o sistema confere antes e não duplica.');
      } else falha(er);
    } finally { setEnviando(false); }
  };

  const novoLink = async (v: Pick<Venda, 'id' | 'clienteNome' | 'clienteWhatsapp'> & { unidade?: string | null; convite: Pick<Convite, 'situacao'> }) => {
    if (v.convite.situacao === 'aberto' && !window.confirm(`Gerar um novo link para ${v.clienteNome}? O link atual deixa de funcionar.`)) return;
    setErro('');
    try {
      const r = await api<{ codigo: string; link: string; expiraEm: string | null }>('/api/vendas', { method: 'POST', body: { action: 'novo_link', vendaId: v.id, validadeDias: 7 } });
      setLinkNovo({ vendaId: v.id, link: r.link, codigo: r.codigo, expiraEm: r.expiraEm, clienteNome: v.clienteNome, whatsapp: v.clienteWhatsapp,
        empreendimento: empreendimento.nome, unidade: unidadeCurta(v.unidade) });
      if (recuperada?.vendaId === v.id) setRecuperada(null);
      await carregar();
    } catch (er) { falha(er); }
  };

  const cancelarLink = async (v: Venda) => {
    if (!window.confirm(`Cancelar o link de ${v.clienteNome}? Ele deixa de abrir na hora.`)) return;
    setErro('');
    try {
      await api('/api/vendas', { method: 'POST', body: { action: 'cancelar_link', vendaId: v.id } });
      if (linkNovo?.vendaId === v.id) setLinkNovo(null);
      await carregar();
    } catch (er) { falha(er); }
  };

  const pendente = Boolean(dados?.tabelasPendentes);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-atlantico/30 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div ref={painel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={empreendimento.nome}
        className="h-full w-full max-w-2xl overflow-y-auto bg-creme shadow-2xl outline-none">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-nevoa/30 bg-white/90 px-6 py-5 backdrop-blur">
          <div>
            <h2 className="font-display text-2xl text-atlantico">{empreendimento.nome}</h2>
            {ehAreias(empreendimento.nome) && <a className="text-sm underline text-atlantico" href="/areias-do-sul.html#equipe" target="_blank" rel="noopener noreferrer">Abrir ficha de proposta em branco</a>}
            {empreendimento.construtora && <p className="text-sm text-slate-600">{empreendimento.construtora}</p>}
          </div>
          <button onClick={aoFechar} aria-label="Fechar" className="rounded-lg p-2 text-slate-500 hover:bg-creme"><X size={20} /></button>
        </header>

        <div className="space-y-8 px-6 py-6">
          {erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
          {pendente && (
            <p className="flex gap-2 rounded-xl bg-areia/15 px-4 py-3 text-sm text-amber-900">
              <AlertTriangle size={18} className="shrink-0" />
              As tabelas de vendas ainda não foram criadas no banco. A Nova venda passa a funcionar assim que a migração for aprovada e aplicada.
            </p>
          )}
          {recuperada && (
            <div role="status" className="space-y-3 rounded-2xl border border-areia/40 bg-areia/10 p-4 text-sm text-amber-900">
              <p className="flex gap-2"><AlertTriangle size={18} className="shrink-0" />
                A venda de {recuperada.clienteNome} já tinha sido criada num envio anterior. Por segurança, o link daquele envio não pode ser mostrado de novo
                {recuperada.linkAtivo ? ' e continua valendo se já foi entregue ao cliente.' : '.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => novoLink({ id: recuperada.vendaId, clienteNome: recuperada.clienteNome, clienteWhatsapp: recuperada.clienteWhatsapp, convite: { situacao: recuperada.linkAtivo ? 'aberto' : 'sem_link' } })}
                  className="flex items-center gap-2 rounded-lg bg-atlantico px-3 py-2 text-white hover:bg-oceano">
                  <RefreshCw size={16} /> Gerar novo link
                </button>
                <button onClick={() => setRecuperada(null)} className="rounded-lg border border-nevoa/40 bg-white px-3 py-2 text-slate-700 hover:bg-creme">Fechar aviso</button>
              </div>
            </div>
          )}
          {linkNovo && <LinkGerado key={linkNovo.link} dados={linkNovo} aoFechar={() => setLinkNovo(null)} />}

          <section className="space-y-4">
            <h3 className="font-display text-xl text-atlantico">Nova venda</h3>
            <BuscaCadastro usar={r => setForm(atual => ({ ...atual, preencherFicha: true, clienteNome: r.nome, clienteWhatsapp: r.whatsapp,
              email: r.email, profissao: r.profissao, nacionalidade: r.nacionalidade,
              cadastroReferencia: r.referencia, cadastroTermo: r.termo, cadastroOrigem: r.origem, cadastroTraz: r.traz, cadastroAutorizado: false }))} />
            <form onSubmit={criar} className="grid gap-4 rounded-2xl border border-nevoa/25 bg-white p-5 sm:grid-cols-2">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Unidade</span>
                <select value={form.unidadeId} onChange={(e) => setForm({ ...form, unidadeId: e.target.value })} disabled={!dados}
                  className="w-full rounded-lg border border-nevoa/40 bg-white px-3 py-2.5 text-sm">
                  <option value="">A definir</option>
                  {dados?.unidades.map((u) => (
                    <option key={u.id} value={u.id} disabled={!u.disponivel}>
                      {[u.rotulo, u.pavimento && `${u.pavimento}`, reais(u.preco)].filter(Boolean).join(' · ')}{u.disponivel ? '' : ' (indisponível)'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Nome do cliente</span>
                <input required minLength={2} maxLength={160} value={form.clienteNome} onChange={(e) => setForm({ ...form, clienteNome: e.target.value })}
                  className="w-full rounded-lg border border-nevoa/40 px-3 py-2.5 text-sm" placeholder="Nome completo" />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">WhatsApp (opcional)</span>
                <input inputMode="tel" maxLength={20} value={form.clienteWhatsapp} onChange={(e) => setForm({ ...form, clienteWhatsapp: e.target.value })}
                  className="w-full rounded-lg border border-nevoa/40 px-3 py-2.5 text-sm" placeholder="(73) 99999-9999" />
              </label>
              {(['email', 'profissao', 'nacionalidade'] as const).map(campo => (
                <label key={campo} className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">{{ email: 'E-mail', profissao: 'Profissão', nacionalidade: 'Nacionalidade' }[campo]}</span>
                  <input type={campo === 'email' ? 'email' : 'text'} maxLength={{ email: 200, profissao: 100, nacionalidade: 60 }[campo]}
                    value={form[campo]} onChange={e => setForm({ ...form, [campo]: e.target.value })}
                    className="w-full rounded-lg border border-nevoa/40 px-3 py-2.5 text-sm" />
                </label>
              ))}
              <label className="self-center text-sm text-atlantico">
                <input type="checkbox" checked={form.preencherFicha} onChange={e => setForm({ ...form, preencherFicha: e.target.checked })} />
                {' '}Preencher a ficha do comprador
                <span className="mt-1 block text-xs text-slate-600">{form.preencherFicha
                  ? 'Confira se os dados acima pertencem ao comprador. Ele poderá revisá-los após validar o código. O cadastro de origem não será alterado.'
                  : 'Sem preenchimento, a venda guarda só nome e telefone. Os demais campos serão descartados.'}</span>
              </label>
              {form.preencherFicha && form.cadastroReferencia && form.cadastroTraz.length > 0 && (
                <div className="rounded-xl border border-areia/50 bg-creme p-3 text-sm text-atlantico sm:col-span-2">
                  <label className="flex gap-2">
                    <input type="checkbox" className="mt-1" checked={form.cadastroAutorizado}
                      onChange={e => setForm({ ...form, cadastroAutorizado: e.target.checked })} />
                    <span>
                      <strong>O cliente autorizou usar o cadastro de {(FONTES[form.cadastroOrigem] || 'cadastro anterior').toLowerCase()} nesta compra.</strong>
                      <span className="mt-1 block text-xs text-slate-600">
                        Também vão para a ficha: {form.cadastroTraz.join(', ')}. O comprador vê tudo depois de validar o código e confere antes de enviar.
                        Sem a autorização, vão só os dados acima. O cadastro de origem não muda.
                      </span>
                    </span>
                  </label>
                  <button type="button" className="mt-2 text-xs font-semibold text-oceano"
                    onClick={() => setForm({ ...form, ...SEM_CADASTRO })}>Não usar este cadastro</button>
                </div>
              )}
              <label className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Validade do link</span>
                <select value={form.validadeDias} onChange={(e) => setForm({ ...form, validadeDias: Number(e.target.value) })}
                  className="w-full rounded-lg border border-nevoa/40 bg-white px-3 py-2.5 text-sm">
                  {VALIDADES.map((d) => <option key={d} value={d}>{d} dias</option>)}
                </select>
              </label>
              <div className="flex items-end">
                <button disabled={enviando || pendente || !dados} className="w-full rounded-lg bg-atlantico px-4 py-2.5 text-sm font-semibold text-white hover:bg-oceano disabled:opacity-50">
                  {enviando ? 'Gerando…' : 'Gerar convite'}
                </button>
              </div>
            </form>
          </section>

          <section className="space-y-3">
            <h3 className="font-display text-xl text-atlantico">Vendas deste empreendimento</h3>
            {!dados && !erro && <p className="text-sm text-nevoa">Carregando…</p>}
            {dados && dados.vendas.length === 0 && <p className="text-sm text-slate-500">Nenhuma venda aberta ainda.</p>}
            <ul className="space-y-3">
              {dados?.vendas.map((v) => {
                const s = SITUACAO[v.convite.situacao];
                const encerrada = v.status === 'cancelada' || v.status === 'concluida';
                return (
                  <li key={v.id} className="rounded-2xl border border-nevoa/25 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-atlantico">{v.clienteNome}</p>
                        {ehAreias(empreendimento.nome) && v.enviadaEm && <a href={'/areias-do-sul.html#painel-' + v.id} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold underline text-atlantico">Abrir e imprimir ficha recebida</a>}
                        <p className="text-sm text-slate-600">{v.unidade || 'Unidade a definir'} · aberta em {dataBr(v.criadoEm)}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                        <span className="rounded-full bg-creme px-2 py-0.5 text-slate-700">{STATUS[v.status] || v.status}</span>
                        <span className={`rounded-full px-2 py-0.5 ${s.classe}`}>{s.texto}</span>
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      {v.convite.situacao === 'aberto' && v.convite.expiraEm ? `Válido até ${dataBr(v.convite.expiraEm, true)}. ` : ''}
                      {v.convite.acessos ? `Aberto ${v.convite.acessos} ${v.convite.acessos === 1 ? 'vez' : 'vezes'}, a última em ${dataBr(v.convite.ultimoAcesso, true)}.` : v.convite.situacao === 'sem_link' ? '' : 'O cliente ainda não abriu o link.'}
                    </p>
                    {!encerrada && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button onClick={() => novoLink(v)} className="flex items-center gap-1.5 rounded-lg border border-nevoa/40 px-3 py-1.5 text-xs text-slate-700 hover:bg-creme">
                          <RefreshCw size={14} /> {v.convite.situacao === 'aberto' ? 'Gerar novo link' : 'Gerar link'}
                        </button>
                        {v.convite.situacao === 'aberto' && (
                          <button onClick={() => cancelarLink(v)} className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50">
                            <XCircle size={14} /> Cancelar link
                          </button>
                        )}
                      </div>
                    )}
                    {!encerrada && ehAreias(empreendimento.nome) && v.enviadaEm
                      ? <EnvioAssinatura vendaId={v.id} assinatura={v.assinatura ?? null} aoMudar={carregar} aoFalhar={falha} />
                      : !encerrada && <Assinatura venda={v} />}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
