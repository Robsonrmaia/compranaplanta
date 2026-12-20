import { useState } from 'react';
import { FileSignature, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { InicioFicha } from '../convite/tipos';

type Basico = Pick<InicioFicha, 'nome' | 'whatsapp' | 'email' | 'profissao' | 'nacionalidade'>;
/** O que o painel recebe ao escolher um cadastro: contato, a referência e só a lista do que mais ele traz. */
export type Registro = Basico & { origem: string; data: string | null; referencia: string; traz: string[]; termo: string };
type Resumo = Omit<Basico, 'profissao' | 'nacionalidade'> & { origem: string; data: string | null; referencia: string };
const fontes: Record<string,string> = { CRM: 'Lead do CRM', LOCADOR: 'Locador', LOCATARIO: 'Locatário', COMPRADOR: 'Comprador' };

export const FONTES = fontes;

export function BuscaCadastro({ usar }: { usar: (r: Registro) => void }) {
  const [termo, mudar] = useState('');
  const [lista, listar] = useState<Resumo[]>([]);
  const [aviso, avisar] = useState('');
  const [ocupado, aguardar] = useState(false);
  return <div className="rounded-2xl border border-mare/30 bg-mare/5 p-4 text-sm">
    <form onSubmit={async e => {
      e.preventDefault();
      if (ocupado) return;
      aguardar(true); listar([]); avisar('');
      try {
        const r = await api<{ resultados: Resumo[] }>('/api/cadastros', { method: 'POST', body: { termo } });
        listar(r.resultados);
        avisar(r.resultados.length ? 'Confira a origem e o contato antes de escolher. Refine a busca se necessário.' : 'Nenhum cadastro encontrado. Você pode preencher abaixo.');
      } catch (err) { avisar(err instanceof Error ? err.message : 'Busca indisponível.'); }
      finally { aguardar(false); }
    }}>
      <label className="font-semibold text-atlantico" htmlFor="pesquisa-comprador">Buscar no CRM e nas fichas de cadastro</label>
      <div className="mt-2 flex gap-2">
        <input id="pesquisa-comprador" type="search" autoComplete="off" disabled={ocupado} required minLength={3} maxLength={80}
          className="min-w-0 flex-1 rounded-lg border border-nevoa/40 bg-white p-2" value={termo} placeholder="Nome, telefone com DDD ou CPF"
          onChange={e => { mudar(e.target.value); listar([]); avisar(''); }} />
        <button disabled={ocupado} className="flex items-center gap-1 rounded-lg bg-oceano px-3 text-white"><Search size={15}/>{ocupado ? 'Buscando…' : 'Buscar'}</button>
      </div>
    </form>
    <p role="status" className="mt-2 text-xs text-slate-600">{aviso}</p>
    <div className="max-h-64 overflow-auto">
      {lista.map((r,i) => <button key={i} disabled={ocupado} type="button" className="my-1 block w-full rounded-lg bg-white p-3 text-left hover:bg-creme"
        onClick={async () => {
          if (!window.confirm('Usar os dados de ' + r.nome + ' nesta compra? Confira se é a mesma pessoa. Isso substituirá os dados digitados na nova venda.')) return;
          aguardar(true);
          try {
            const resposta = await api<{ cadastro: Omit<Registro, 'termo'> }>('/api/cadastros', { method: 'POST', body: { termo, referencia: r.referencia } });
            usar({ ...resposta.cadastro, traz: resposta.cadastro.traz ?? [], termo }); listar([]); mudar(''); avisar('Dados de ' + fontes[r.origem] + ' aplicados. Revise abaixo antes de gerar o convite.');
          } catch (err) { listar([]); avisar(err instanceof Error ? err.message : 'Busca indisponível.'); }
          finally { aguardar(false); }
        }}>
        <span className="float-right text-xs text-oceano">Usar cadastro</span>
        <strong>{r.nome}</strong> · {fontes[r.origem]} {r.data && '· ' + new Date(r.data).toLocaleDateString('pt-BR')}
        <span className="block break-all text-xs text-slate-600">{[r.whatsapp, r.email].filter(Boolean).join(' · ') || 'Sem contato'}</span>
      </button>)}
    </div>
  </div>;
}

export function Assinatura({ venda }: { venda: { clienteNome: string; clienteWhatsapp: string | null; email?: string; unidade: string | null } }) {
  const [aberto, abrir] = useState(false);
  const [msg, mensagem] = useState('');
  const contato = [venda.clienteNome, venda.email, venda.clienteWhatsapp].filter(Boolean).join('\n');
  return <div className="mt-3 text-sm">
    <button type="button" aria-expanded={aberto} onClick={() => { abrir(!aberto); mensagem(''); }}
      className="flex items-center gap-2 rounded-lg bg-atlantico px-3 py-2 text-xs font-semibold text-white">
      <FileSignature size={15}/> Preparar envio pela Clicksign
    </button>
    {aberto && <div className="mt-2 space-y-2 rounded-xl bg-creme p-3">
      <strong>{venda.unidade || 'Unidade a definir'} · Assinatura manual</strong>
      <p className="whitespace-pre-line break-words">{contato}</p>
      <p className="text-xs">Confira o contato e o PDF final aprovado. Anexe o documento, informe os signatários e confirme o envio na Clicksign. Nenhum dado será enviado ao abrir o site.</p>
      <div className="flex flex-wrap gap-3 text-sm font-semibold text-oceano">
        <button type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(contato); mensagem('Contato copiado.'); }
          catch { mensagem('Selecione e copie o contato acima.'); }
        }}>Copiar contato</button>
        <a href="https://app.clicksign.com/" target="_blank" rel="noopener noreferrer">Abrir Clicksign ↗</a>
      </div>
      <span role="status">{msg}</span>
    </div>}
  </div>;
}
