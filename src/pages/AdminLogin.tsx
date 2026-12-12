import { FormEvent, useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../lib/api';
import { Marca } from '../Marca';

export default function AdminLogin({ aoEntrar }: { aoEntrar: (csrf: string) => void }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    if (!senha.trim() || enviando) return;
    setEnviando(true);
    setErro('');
    try {
      const r = await api<{ csrfToken: string }>('/api/auth', { method: 'POST', body: { action: 'login', password: senha } });
      setSenha('');
      aoEntrar(r.csrfToken);
    } catch (error: any) {
      setErro(error?.message || 'Não foi possível entrar.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <main className="min-h-screen grid lg:grid-cols-2">
      <section className="hidden lg:flex flex-col justify-between bg-atlantico p-12 text-creme">
        <Marca claro />
        <div className="space-y-4 max-w-md">
          <h1 className="font-display text-4xl leading-tight">Da reserva da unidade à ficha da construtora, sem papel.</h1>
          <p className="text-nevoa">O cliente envia os documentos pelo link, a ficha se preenche e você exporta para a construtora.</p>
        </div>
        <p className="text-xs text-nevoa">Sonho &amp; Mar Imóveis · CRECI/BA J-3487</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <form onSubmit={entrar} className="w-full max-w-sm space-y-6">
          <div className="lg:hidden"><Marca /></div>
          <div>
            <h2 className="font-display text-3xl text-atlantico">Área administrativa</h2>
            <p className="mt-1 text-sm text-slate-600">Acesso restrito à equipe Sonho &amp; Mar.</p>
          </div>
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wider text-oceano">Senha</span>
            <div className="mt-2 flex items-center gap-2 rounded-xl border border-nevoa/40 bg-white px-4 focus-within:border-mare focus-within:ring-4 focus-within:ring-mare/15">
              <Lock size={16} className="text-nevoa" />
              <input
                type="password"
                autoComplete="current-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                className="w-full bg-transparent py-3 text-sm outline-none"
                autoFocus
              />
            </div>
          </label>
          {erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
          <button
            type="submit"
            disabled={enviando || !senha.trim()}
            className="w-full rounded-xl bg-atlantico py-3 text-sm font-semibold text-creme transition hover:bg-oceano disabled:opacity-50"
          >
            {enviando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </section>
    </main>
  );
}
