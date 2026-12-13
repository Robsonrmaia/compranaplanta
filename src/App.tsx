import { lazy, Suspense, useEffect, useState } from 'react';
import { api, definirCsrf } from './lib/api';
import AdminLogin from './pages/AdminLogin';
import AdminHome from './pages/AdminHome';
import NaoEncontrado from './pages/NaoEncontrado';
// A tela do cliente fica num pedaço separado do código (motion só carrega para quem abre o convite).
const DemoImpressao = __DEMO_CONVITE__ ? lazy(() => import('./impressao/DemoImpressao')) : null;
const ConviteDemo = lazy(() => import('./convite/ConviteDemo'));
const ConviteIndisponivel = lazy(() => import('./convite/ConviteIndisponivel'));
const ConviteReal = lazy(() => import('./convite/ConviteReal'));
const fundoCarregando = <div className="min-h-screen bg-atlantico" />;

type Estado = 'carregando' | 'deslogado' | 'logado';

function Admin() {
  const [estado, setEstado] = useState<Estado>('carregando');

  useEffect(() => {
    api<{ csrfToken: string }>('/api/auth', { method: 'POST', body: { action: 'status' } })
      .then((r) => { definirCsrf(r.csrfToken); setEstado('logado'); })
      .catch(() => { definirCsrf(null); setEstado('deslogado'); });
  }, []);

  if (estado === 'carregando') {
    return <div className="min-h-screen grid place-items-center text-sm text-nevoa">Carregando…</div>;
  }
  if (estado === 'deslogado') {
    return <AdminLogin aoEntrar={(token) => { definirCsrf(token); setEstado('logado'); }} />;
  }
  return <AdminHome aoSair={() => { definirCsrf(null); setEstado('deslogado'); }} />;
}

export default function App() {
  const caminho = window.location.pathname.replace(/\/+$/, '') || '/';
  if (caminho === '/') {
    window.location.replace('/admin');
    return null;
  }
  if (caminho === '/admin') return <Admin />;
  if (caminho === '/modelo/demonstracao' && DemoImpressao) return <Suspense fallback={fundoCarregando}><DemoImpressao /></Suspense>;
  if (caminho === '/convite/demonstracao' && __DEMO_CONVITE__) return <Suspense fallback={fundoCarregando}><ConviteDemo /></Suspense>;
  // Link real do convite: /convite#<token>. A tela lê o token do "#" e abre pelo POST /api/convite.
  if (caminho === '/convite') return <Suspense fallback={fundoCarregando}><ConviteReal /></Suspense>;
  // Qualquer outro caminho de convite não existe: cai na tela de indisponível, sem dizer o motivo.
  if (caminho.startsWith('/convite/')) return <Suspense fallback={fundoCarregando}><ConviteIndisponivel /></Suspense>;
  return <NaoEncontrado />;
}
