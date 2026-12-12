import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, ChevronRight, LogOut, MapPin, Search } from 'lucide-react';
import { api } from '../lib/api';
import { Marca } from '../Marca';
import PainelEmpreendimento from './PainelEmpreendimento';

type Empreendimento = {
  id: string; slug: string; status: string; nome: string; construtora: string;
  cidade: string; bairro: string; fase: string; previsaoEntrega: string;
  unidades: number | null; unidadesDisponiveis: number | null;
};

export default function AdminHome({ aoSair }: { aoSair: () => void }) {
  const [lista, setLista] = useState<Empreendimento[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<Empreendimento | null>(null);

  useEffect(() => {
    api<{ empreendimentos: Empreendimento[] }>('/api/empreendimentos')
      .then((r) => setLista(r.empreendimentos || []))
      .catch((e) => { if (e?.status === 401) aoSair(); else setErro(e?.message || 'Falha ao carregar.'); })
      .finally(() => setCarregando(false));
  }, []); // carrega uma vez ao abrir o painel

  const fecharPainel = useCallback(() => setAberto(null), []);

  const sair = async () => {
    await api('/api/auth', { method: 'POST', body: { action: 'logout' } }).catch(() => undefined);
    aoSair();
  };

  const filtrados = useMemo(() => {
    const q = busca.trim().toLocaleLowerCase('pt-BR');
    if (!q) return lista;
    return lista.filter((e) => [e.nome, e.construtora, e.bairro, e.cidade].some((v) => v.toLocaleLowerCase('pt-BR').includes(q)));
  }, [lista, busca]);

  return (
    <div className="min-h-screen">
      <header className="border-b border-nevoa/30 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Marca />
          <button onClick={sair} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-creme">
            <LogOut size={16} /> Sair
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-3xl text-atlantico">Empreendimentos</h1>
            <p className="text-sm text-slate-600">Lançamentos da Central, base para as fichas de compra dos clientes.</p>
          </div>
          <label className="flex w-full items-center gap-2 rounded-xl border border-nevoa/40 bg-white px-3 sm:w-72">
            <Search size={16} className="text-nevoa" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar empreendimento ou construtora" className="w-full bg-transparent py-2.5 text-sm outline-none" />
          </label>
        </div>

        {carregando && <p className="text-sm text-nevoa">Carregando empreendimentos…</p>}
        {erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
        {!carregando && !erro && filtrados.length === 0 && <p className="text-sm text-slate-500">Nenhum empreendimento encontrado.</p>}

        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtrados.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => setAberto(e)}
                className="group block h-full w-full rounded-2xl border border-nevoa/25 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-mare/50 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-mare">
              <span className="flex items-start justify-between gap-3">
                <span className="block font-display text-lg leading-snug text-atlantico">{e.nome}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${e.status === 'publicado' ? 'bg-mare/10 text-oceano' : 'bg-areia/15 text-amber-800'}`}>{e.status || 'sem status'}</span>
              </span>
              {e.construtora && <span className="mt-2 flex items-center gap-1.5 text-sm text-slate-700"><Building2 size={14} className="text-nevoa" /> {e.construtora}</span>}
              {(e.bairro || e.cidade) && <span className="mt-1 flex items-center gap-1.5 text-sm text-slate-500"><MapPin size={14} className="text-nevoa" /> {[e.bairro, e.cidade].filter(Boolean).join(', ')}</span>}
              <span className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
                {e.fase && <span className="rounded-md bg-creme px-2 py-1">{e.fase}</span>}
                {e.previsaoEntrega && <span className="rounded-md bg-creme px-2 py-1">Entrega {e.previsaoEntrega}</span>}
                <span className="rounded-md bg-creme px-2 py-1">{e.unidades === null ? 'Unidades não carregadas' : e.unidades ? `${e.unidadesDisponiveis}/${e.unidades} unidades disponíveis` : 'Sem tabela de unidades'}</span>
              </span>
              <span className="mt-4 flex items-center gap-1 text-sm font-semibold text-oceano group-hover:text-atlantico">Abrir venda <ChevronRight size={16} /></span>
              </button>
            </li>
          ))}
        </ul>
      </main>

      {aberto && <PainelEmpreendimento empreendimento={aberto} aoFechar={fecharPainel} aoExpirarSessao={aoSair} />}
    </div>
  );
}
