import { useState } from 'react';
import { FileSignature } from 'lucide-react';
import { api } from '../lib/api';

/** Situação da assinatura vinda do servidor (sem dados pessoais). */
export type SituacaoAssinatura = {
  estado: 'enviando' | 'iniciada' | 'documento' | 'enviada' | 'falhou' | 'assinada';
  aprovadaPor: string; aprovadaEm: string; atualizadaEm: string; comDocumento: boolean; erro: string | null; parada: boolean; ocorrencia?: 'refusal' | 'deadline' | 'cancel' | 'close' | null;
  liberada: boolean; conferir: boolean;
} | null;

type Previa = {
  podeEnviar: boolean; motivo: string | null; problemas: string[]; unidade: string | null;
  signatarios: { nome: string; papel: string; celular: string; email: string }[]; assinatura: SituacaoAssinatura;
  versao: string; avisos: string[]; emBranco: string[]; opcionaisEmBranco: string[];
  valores: { linhas: { parcela: string; quantidade: string; valor: string; total: string; vencimento: string }[]; total: string; dia: string | null; obs: string | null } | null;
};
const dataBr = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : v);

const quando = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

const OCORRENCIAS = {
  refusal: 'Um dos proponentes recusou assinar. Veja o motivo no ClickSign. Para reenviar, cancele o documento lá.',
  deadline: 'O prazo de assinatura terminou. Confira no ClickSign quem assinou: pode faltar alguém.',
  cancel: 'O documento foi cancelado no ClickSign.',
  close: 'O documento foi encerrado no ClickSign sem confirmar todas as assinaturas. Confira lá quem assinou.',
};

export function textoSituacao(a: SituacaoAssinatura): string {
  if (!a) return '';
  if (a.estado === 'assinada') return 'Proposta assinada no ClickSign.';
  if (a.liberada) return 'Novo envio liberado. Você pode aprovar de novo.';
  if (a.ocorrencia) return OCORRENCIAS[a.ocorrencia];
  if (a.estado === 'enviada') return 'Enviada para assinatura em ' + quando(a.atualizadaEm) + '. Os proponentes receberam o pedido no WhatsApp.';
  if (a.conferir) return 'O envio começou no ClickSign e parou sem confirmar o resultado. Confira lá se o documento foi criado. Se foi, cancele-o no ClickSign antes de liberar um novo envio.';
  if (a.parada && a.estado === 'enviando') return 'O serviço de assinatura não confirmou o envio. Você pode aprovar de novo.';
  return 'Enviando para assinatura (aprovada em ' + quando(a.aprovadaEm) + ')…';
}

/**
 * Aprovação da Gisele para mandar a proposta do Areias do Sul ao ClickSign. Primeiro mostra quem
 * assina e o que impede; o envio só sai depois do segundo clique, de confirmação.
 */
export function EnvioAssinatura({ vendaId, assinatura, aoMudar, aoFalhar }: {
  vendaId: string; assinatura: SituacaoAssinatura; aoMudar: () => void; aoFalhar: (e: unknown) => void;
}) {
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  const abrir = async () => {
    setOcupado(true); setAviso('');
    try { setPrevia(await api<Previa>('/api/vendas', { method: 'POST', body: { action: 'previa_assinatura', vendaId } })); }
    catch (e) { aoFalhar(e); }
    finally { setOcupado(false); }
  };
  const confirmar = async () => {
    setOcupado(true); setAviso('');
    try {
      const r = await api<{ aviso?: string }>('/api/vendas', { method: 'POST', body: { action: 'aprovar_assinatura', vendaId, versao: previa?.versao } });
      setPrevia(null); setAviso(r.aviso || 'Aprovado. O pedido de assinatura está sendo enviado aos proponentes.');
      aoMudar();
    } catch (e: any) { setPrevia(null); setAviso(e?.message || 'Não foi possível enviar.'); }
    finally { setOcupado(false); }
  };

  const liberado = !assinatura || assinatura.liberada || (assinatura.parada && assinatura.estado === 'enviando');
  const liberar = async () => {
    if (!window.confirm('Confirme que você conferiu no ClickSign: não há documento desta proposta em andamento (ou você já o cancelou lá). Liberar um novo envio?')) return;
    setOcupado(true); setAviso('');
    try { await api('/api/vendas', { method: 'POST', body: { action: 'liberar_assinatura', vendaId } }); aoMudar(); }
    catch (e: any) { setAviso(e?.message || 'Não foi possível liberar.'); }
    finally { setOcupado(false); }
  };
  return (
    <div className="mt-3 space-y-2 text-sm">
      {assinatura && <p className="rounded-lg bg-creme px-3 py-2 text-xs text-slate-700" role="status">{textoSituacao(assinatura)}</p>}
      {assinatura?.conferir && !liberado && (
        <button type="button" disabled={ocupado} onClick={liberar}
          className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-800 disabled:opacity-60">
          Conferi no ClickSign: liberar novo envio
        </button>
      )}
      {liberado && !previa && (
        <button type="button" disabled={ocupado} onClick={abrir}
          className="flex items-center gap-2 rounded-lg bg-atlantico px-3 py-2 text-xs font-semibold text-white disabled:opacity-60">
          <FileSignature size={15} /> {ocupado ? 'Conferindo…' : 'Aprovar e enviar para assinatura'}
        </button>
      )}
      {previa && (
        <div className="space-y-2 rounded-xl border border-nevoa/30 bg-creme p-3">
          <strong className="text-atlantico">Envio pelo ClickSign · {previa.unidade || 'Unidade a definir'}</strong>
          {previa.motivo && <p className="text-amber-800">{previa.motivo}</p>}
          {previa.problemas.length > 0 && (
            <div className="text-amber-800">
              <p>Antes de enviar, a ficha precisa de ajustes:</p>
              <ul className="ml-4 list-disc">{previa.problemas.map(p => <li key={p}>{p}</li>)}</ul>
            </div>
          )}
          {previa.podeEnviar && <>
            <p>Assinam pelo WhatsApp, com o PDF da ficha recebida:</p>
            <ul className="ml-4 list-disc">{previa.signatarios.map(s => <li key={s.papel}>{s.nome} ({s.papel}) · celular {s.celular} · {s.email}</li>)}</ul>
            {previa.valores && (
              <div>
                <p>Condições de pagamento, total <strong>{previa.valores.total}</strong>:</p>
                <ul className="ml-4 list-disc">{previa.valores.linhas.map(l => <li key={l.parcela}>{l.parcela}: {l.quantidade} x R$ {l.valor} · 1º vencimento {dataBr(l.vencimento)}</li>)}</ul>
                {previa.valores.dia && <p>Vencimento das parcelas: {previa.valores.dia}</p>}
                {previa.valores.obs && <p>Observações: {previa.valores.obs}</p>}
              </div>
            )}
            {(previa.avisos.length > 0 || previa.emBranco.length > 0 || previa.opcionaisEmBranco.length > 0) && (
              <div className="text-amber-800">
                {previa.avisos.map(a => <p key={a}>{a}</p>)}
                {previa.emBranco.length > 0 && <p>Em branco na ficha: {previa.emBranco.join(', ')}.</p>}
                {previa.opcionaisEmBranco.map(o => <p key={o} className="text-xs">Opcional em branco, {o}.</p>)}
              </div>
            )}
            <p className="text-xs text-slate-600">Ao confirmar, o ClickSign cria o documento e manda o pedido de assinatura no WhatsApp de cada um. Isso não pode ser desfeito por aqui.</p>
          </>}
          <div className="flex flex-wrap gap-2">
            {previa.podeEnviar && (
              <button type="button" disabled={ocupado} onClick={confirmar}
                className="rounded-lg bg-atlantico px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">
                {ocupado ? 'Enviando…' : 'Confirmar envio para assinatura'}
              </button>
            )}
            <button type="button" disabled={ocupado} onClick={() => setPrevia(null)} className="rounded-lg border border-nevoa/40 px-3 py-1.5 text-xs text-slate-700">Agora não</button>
          </div>
        </div>
      )}
      {aviso && <p className="text-xs text-slate-700" role="status">{aviso}</p>}
    </div>
  );
}
