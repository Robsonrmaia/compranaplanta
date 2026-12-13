import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { DefinicaoDocumento } from '../rotulos';
import { Botao, TituloEtapa } from '../ui';
import type { ReactNode } from 'react';

export function Documentos({ definicoes, voltar, avancar, children }: {
  definicoes: DefinicaoDocumento[]; voltar: () => void; avancar: () => void; children?: ReactNode;
}) {
  return <div>
    <TituloEtapa sobre="Etapa 2 · Documentos" titulo="Documentos da compra"
      texto="Confira a lista e guarde os originais. A leitura ajuda a preencher a ficha. O envio à equipe ainda está fechado." />
    {children}
    <div className="grid gap-3 sm:grid-cols-2">
      {definicoes.map(d => <div key={d.tipo} className="rounded-2xl border border-nevoa/30 bg-white p-4">
        <h3 className="font-semibold text-atlantico">{d.titulo}{!d.obrigatorio && ' (opcional)'}</h3>
        <p className="text-sm text-slate-600">{d.dica}</p>
      </div>)}
    </div>
    <div className="mt-8 flex flex-wrap justify-between gap-3">
      <Botao variante="discreto" aoClicar={voltar}><ArrowLeft size={16}/> Voltar</Botao>
      <Botao aoClicar={avancar}>Conferir minha ficha <ArrowRight size={16}/></Botao>
    </div>
  </div>;
}
