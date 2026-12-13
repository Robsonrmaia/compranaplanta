import { useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ArrowLeft, Check, Loader2, Send } from 'lucide-react';
import { temConjuge, type Ficha, type TipoDocumento } from '../tipos';
import type { DefinicaoDocumento } from '../rotulos';
import type { EstadoDocumento } from './Documentos';
import { Botao, TituloEtapa } from '../ui';

const Linha = ({ rotulo, valor }: { rotulo: string; valor: string }) => (
  <div className="flex justify-between gap-4 border-b border-nevoa/15 py-2 text-sm last:border-0">
    <span className="text-slate-500">{rotulo}</span>
    <span className={`text-right font-medium ${valor ? 'text-atlantico' : 'text-nevoa'}`}>{valor || 'não informado'}</span>
  </div>
);

export function Revisao({ ficha, definicoes, documentos, enviar, voltar }: {
  ficha: Ficha;
  definicoes: DefinicaoDocumento[];
  documentos: Partial<Record<TipoDocumento, EstadoDocumento>>;
  enviar: () => Promise<void>;
  voltar: () => void;
}) {
  const [aceite, setAceite] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const casal = temConjuge(ficha.estadoCivil);
  const e = ficha.endereco;
  const pendentes = definicoes.filter((d) => d.obrigatorio && !documentos[d.tipo]?.arquivos.length);

  const confirmar = async () => {
    setEnviando(true);
    setErro('');
    try { await enviar(); } catch (err: any) { setErro(err?.message || 'Não foi possível enviar agora.'); setEnviando(false); }
  };

  return (
    <div>
      <TituloEtapa sobre="Etapa 4 · Envio" titulo="Tudo certo para enviar?" texto="Confira o resumo. Se algo estiver errado, volte e corrija antes de enviar." />

      <div className="grid gap-5 lg:grid-cols-2">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-nevoa/20 bg-white/70 p-5">
          <div className="mb-2 font-display text-lg text-atlantico">{ficha.titular.nome || 'Titular'}</div>
          <Linha rotulo="CPF" valor={ficha.titular.cpf} />
          <Linha rotulo="Nascimento" valor={ficha.titular.nascimento ? ficha.titular.nascimento.split('-').reverse().join('/') : ''} />
          <Linha rotulo="E-mail" valor={ficha.titular.email} />
          <Linha rotulo="WhatsApp" valor={ficha.titular.whatsapp} />
          <Linha rotulo="Endereço" valor={[e.logradouro, e.numero, e.bairro, e.cidade && `${e.cidade}/${e.uf}`].filter(Boolean).join(', ')} />
          {casal && <Linha rotulo={ficha.estadoCivil === 'casado' ? 'Cônjuge' : 'Companheiro(a)'} valor={ficha.conjuge.nome} />}
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }} className="rounded-2xl border border-nevoa/20 bg-white/70 p-5">
          <div className="mb-2 font-display text-lg text-atlantico">Documentos</div>
          {definicoes.map((d) => {
            const ok = !!documentos[d.tipo]?.arquivos.length;
            return (
              <div key={d.tipo} className="flex items-center justify-between gap-3 border-b border-nevoa/15 py-2 text-sm last:border-0">
                <span className="text-slate-600">{d.titulo}</span>
                {ok ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-oceano"><Check size={13} /> anexado</span>
                  : <span className={`text-xs ${d.obrigatorio ? 'text-[#a4781f]' : 'text-nevoa'}`}>{d.obrigatorio ? 'pendente' : 'opcional'}</span>}
              </div>
            );
          })}
        </motion.div>
      </div>

      {pendentes.length > 0 && (
        <div className="mt-5 flex gap-2 rounded-xl bg-areia/12 px-4 py-3 text-sm text-[#7a5a1c]">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>Você pode enviar agora e mandar {pendentes.length === 1 ? 'o documento pendente' : 'os documentos pendentes'} depois pelo mesmo convite.</span>
        </div>
      )}

      <label className="mt-7 flex cursor-pointer items-start gap-3 rounded-2xl border border-nevoa/20 bg-white/60 p-4">
        <input type="checkbox" checked={aceite} onChange={(ev) => setAceite(ev.target.checked)} className="mt-1 h-4 w-4 accent-[#05385A]" />
        <span className="text-sm leading-relaxed text-slate-600">
          Autorizo a Sonho &amp; Mar Imóveis a usar estes dados e documentos somente para a minha proposta de compra
          junto à construtora, conforme a Lei Geral de Proteção de Dados (LGPD).
        </span>
      </label>

      {erro && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}

      <div className="mt-8 flex items-center justify-between">
        <Botao variante="discreto" aoClicar={voltar} desativado={enviando}><ArrowLeft size={16} /> Voltar</Botao>
        <Botao variante="ouro" aoClicar={confirmar} desativado={!aceite || enviando}>
          {enviando ? <><Loader2 size={16} className="animate-spin" /> Enviando…</> : <>Enviar minha pasta <Send size={15} /></>}
        </Botao>
      </div>
    </div>
  );
}
