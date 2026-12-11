import { useEffect, useState } from 'react';
import { api, definirCsrf } from './lib/api';
import AdminLogin from './pages/AdminLogin';
import AdminHome from './pages/AdminHome';
import NaoEncontrado from './pages/NaoEncontrado';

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
  if (caminho === '/' ) {
    window.location.replace('/admin');
    return null;
  }
  if (caminho === '/admin') return <Admin />;
  return <NaoEncontrado />;
}
