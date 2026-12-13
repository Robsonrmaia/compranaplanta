import { motion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import { temConjuge, type Ficha } from '../tipos';
import type { DefinicaoDocumento } from '../rotulos';
import { Botao, TituloEtapa } from '../ui';

const Linha = ({ rotulo, valor }: { rotulo: string; valor: string }) => (
  <div className="flex justify-between gap-4 border-b border-nevoa/15 py-2 text-sm last:border-0">
    <span className="text-slate-500">{rotulo}</span>
    <span className={`text-right font-medium ${valor ? 'text-atlantico' : 'text-nevoa'}`}>{valor || 'não informado'}</span>
  </div>
);

export function Revisao({ ficha, definicoes, voltar }: {
  ficha: Ficha;
  definicoes: DefinicaoDocumento[];
  voltar: () => void;
}) {
  const casal = temConjuge(ficha.estadoCivil);
  const e = ficha.endereco;
  return (
    <div>
      <TituloEtapa sobre="Etapa 4 · Revisão" titulo="Confira sua ficha" texto="Esta prévia fica no aparelho. Nenhum documento foi enviado. Ao fechar ou atualizar a página, as alterações serão perdidas." />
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
          {definicoes.map(d => <Linha key={d.tipo} rotulo={d.titulo} valor={d.obrigatorio ? 'necessário' : 'opcional'} />)}
        </motion.div>
      </div>

      <div className="mt-8"><Botao variante="discreto" aoClicar={voltar}><ArrowLeft size={16} /> Corrigir dados</Botao></div>
    </div>
  );
}
