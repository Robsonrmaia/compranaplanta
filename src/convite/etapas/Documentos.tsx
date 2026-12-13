import { ACEITOS } from '../../../lib/documentos/triagem';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, FileText, RefreshCw, ScanLine, Sparkles, Upload } from 'lucide-react';
import type { ChaveCampo, TipoDocumento } from '../tipos';
import { rotuloCampo, type DefinicaoDocumento } from '../rotulos';
import { Botao, TituloEtapa } from '../ui';

export type EstadoDocumento = {
  estado: 'vazio' | 'lendo' | 'lido' | 'erro';
  arquivos: File[];
  preenchidos: ChaveCampo[];
  mensagem?: string;
};

function Previa({ arquivo }: { arquivo?: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo || !arquivo.type.startsWith('image/')) { setUrl(null); return; }
    const u = URL.createObjectURL(arquivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);
  if (url) return <img src={url} alt="" className="h-full w-full object-cover" />;
  return <div className="grid h-full w-full place-items-center bg-atlantico/5 text-oceano"><FileText size={26} /></div>;
}

function CartaoDocumento({ def, doc, aoEnviar }: {
  def: DefinicaoDocumento; doc: EstadoDocumento; aoEnviar: (arquivos: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  const receber = (lista: FileList | null) => { if (lista?.length) aoEnviar(Array.from(lista)); };
  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastando(false); receber(e.dataTransfer.files); };

  return (
    <motion.div
      layout
      onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
      onDragLeave={() => setArrastando(false)}
      onDrop={soltar}
      className={`group relative overflow-hidden rounded-2xl border bg-white/75 p-4 transition ${
        arrastando ? 'border-mare ring-4 ring-mare/15' : doc.estado === 'lido' ? 'border-areia/50' : 'border-nevoa/25 hover:border-mare/60'
      }`}
    >
      <input ref={input} type="file" accept={ACEITOS} multiple className="sr-only" onChange={(e) => { receber(e.target.files); e.target.value = ''; }} />
      <div className="flex gap-4">
        <div className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-nevoa/20 bg-creme">
          {doc.arquivos.length ? <Previa arquivo={doc.arquivos[0]} /> : (
            <div className="grid h-full w-full place-items-center text-nevoa"><Upload size={20} /></div>
          )}
          {doc.estado === 'lendo' && <div className="feixe-leitura absolute inset-0" />}
          {doc.arquivos.length > 1 && (
            <span className="absolute bottom-1 right-1 rounded bg-atlantico/80 px-1 text-[9px] text-creme">+{doc.arquivos.length - 1}</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-medium text-atlantico">{def.titulo}</div>
              <div className="mt-0.5 text-xs leading-relaxed text-slate-500">{def.dica}</div>
            </div>
            {!def.obrigatorio && <span className="shrink-0 rounded-full bg-nevoa/10 px-2 py-0.5 text-[10px] text-nevoa">opcional</span>}
          </div>

          <AnimatePresence mode="wait">
            {doc.estado === 'vazio' && (
              <motion.button key="vazio" type="button" onClick={() => input.current?.click()}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="mt-3 inline-flex items-center gap-2 rounded-full bg-atlantico px-4 py-2 text-xs font-semibold text-creme hover:bg-oceano">
                <Upload size={13} /> Anexar ou tirar foto
              </motion.button>
            )}
            {doc.estado === 'lendo' && (
              <motion.div key="lendo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-mare">
                <ScanLine size={14} className="animate-pulse" /> Lendo o documento e preenchendo sua ficha…
              </motion.div>
            )}
            {doc.estado === 'lido' && (
              <motion.div key="lido" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-oceano">
                  <span className="grid h-4 w-4 place-items-center rounded-full bg-oceano text-creme"><Check size={10} /></span>
                  {doc.preenchidos.length ? 'Lido e preenchido' : 'Recebido'}
                </div>
                {doc.preenchidos.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {doc.preenchidos.map((c, i) => (
                      <motion.span key={c} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.08 * i }}
                        className="inline-flex items-center gap-1 rounded-full bg-areia/15 px-2 py-0.5 text-[10px] text-[#8a6a2c]">
                        <Sparkles size={9} /> {rotuloCampo(c)}
                      </motion.span>
                    ))}
                  </div>
                )}
                <button type="button" onClick={() => input.current?.click()} className="mt-2 inline-flex items-center gap-1 text-[11px] text-nevoa hover:text-oceano">
                  <RefreshCw size={11} /> Trocar arquivo
                </button>
              </motion.div>
            )}
            {doc.estado === 'erro' && (
              <motion.div key="erro" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3 space-y-1">
                <p className="text-xs text-red-600">{doc.mensagem || 'Não conseguimos ler este arquivo.'}</p>
                <button type="button" onClick={() => input.current?.click()} className="text-xs font-semibold text-oceano">Tentar outro arquivo</button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

export function Documentos({ demonstracao, definicoes, documentos, nomeConjuge, aoEnviar, voltar, avancar }: {
  demonstracao: boolean;
  definicoes: DefinicaoDocumento[];
  documentos: Partial<Record<TipoDocumento, EstadoDocumento>>;
  nomeConjuge: string;
  aoEnviar: (tipo: TipoDocumento, arquivos: File[]) => void;
  voltar: () => void;
  avancar: () => void;
}) {
  const vazio: EstadoDocumento = { estado: 'vazio', arquivos: [], preenchidos: [] };
  const lendo = definicoes.some((d) => documentos[d.tipo]?.estado === 'lendo');
  const grupos = [
    { dono: 'titular' as const, titulo: 'Seus documentos' },
    { dono: 'conjuge' as const, titulo: `Documentos de ${nomeConjuge.trim().split(/\s+/)[0] || 'cônjuge'}` },
  ].filter((g) => definicoes.some((d) => d.dono === g.dono));

  return (
    <div>
      <TituloEtapa sobre="Etapa 2 · Documentos" titulo={demonstracao ? 'Simule a leitura de documentos' : 'Documentos da compra'} />

      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}
        className="mb-8 flex gap-3 rounded-2xl bg-atlantico p-4 text-creme sm:p-5"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-areia/20 text-areia"><Sparkles size={17} /></span>
        <p className="text-sm leading-relaxed text-creme/90">
          {demonstracao
            ? 'Use somente exemplos fictícios. A leitura é simulada no aparelho. Até 6 arquivos por item, de até 8 MB cada. JPG, PNG, WebP, HEIC ou PDF.'
            : 'O envio ainda não está disponível. Confira a lista abaixo e guarde seus documentos até a equipe avisar.'}
        </p>
      </motion.div>

      <div className="space-y-8">
        {grupos.map((g) => (
          <div key={g.dono}>
            <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-oceano">{g.titulo}</div>
            <div className="grid gap-3 lg:grid-cols-2">
              {definicoes.filter((d) => d.dono === g.dono).map((d) => (
                demonstracao ? <CartaoDocumento key={d.tipo} def={d} doc={documentos[d.tipo] || vazio} aoEnviar={(a) => aoEnviar(d.tipo, a)} /> :
                <div key={d.tipo} className="rounded-2xl border border-nevoa/30 bg-white p-4">
                  <h3 className="font-semibold text-atlantico">{d.titulo}{!d.obrigatorio && ' (opcional)'}</h3>
                  <p className="text-sm text-slate-600">{d.dica}</p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-10 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Botao variante="discreto" aoClicar={voltar}><ArrowLeft size={16} /> Voltar</Botao>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          {demonstracao && <button type="button" onClick={avancar} className="px-3 text-xs text-nevoa underline-offset-4 hover:text-oceano hover:underline">
            Prefiro digitar os dados
          </button>}
          <Botao aoClicar={avancar} desativado={lendo}>Conferir minha ficha <ArrowRight size={16} /></Botao>
        </div>
      </div>
    </div>
  );
}
