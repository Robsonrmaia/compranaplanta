import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Heart } from 'lucide-react';
import { cpfValido, mascararCpf, soDigitos } from '../../../lib/shared/cpf';
import { ESTADOS_CIVIS, temConjuge, type Ficha } from '../tipos';
import { Botao, Campo, TituloEtapa } from '../ui';

const nomeCompleto = (n: string) => n.trim().split(/\s+/).filter((p) => p.length > 1).length >= 2;

export function Identificacao({ ficha, alterar, avancar }: {
  ficha: Ficha; alterar: (f: Ficha) => void; avancar: () => void;
}) {
  const [tentou, setTentou] = useState(false);
  const casal = temConjuge(ficha.estadoCivil);
  const t = ficha.titular;
  const c = ficha.conjuge;

  const erros = {
    nome: !nomeCompleto(t.nome) ? 'Escreva o nome completo, como no documento.' : '',
    cpf: !cpfValido(t.cpf) ? 'Confira o CPF.' : '',
    estadoCivil: !ficha.estadoCivil ? 'Escolha uma opção.' : '',
    nomeConjuge: casal && !nomeCompleto(c.nome) ? 'Escreva o nome completo.' : '',
    cpfConjuge: casal && !cpfValido(c.cpf) ? 'Confira o CPF.' : casal && soDigitos(c.cpf) === soDigitos(t.cpf) ? 'O CPF precisa ser diferente do seu.' : '',
  };
  const ok = Object.values(erros).every((e) => !e);

  const seguir = () => { setTentou(true); if (ok) avancar(); };
  const mostrar = (campo: keyof typeof erros, valor: string) => (tentou || soDigitos(valor).length >= 11 ? erros[campo] : '');

  return (
    <div>
      <TituloEtapa
        sobre="Etapa 1 · Identificação"
        titulo="Vamos começar por você"
        texto="Confira os dados já preenchidos, corrija o que mudou e complete as informações que faltam."
      />
      <div className="grid gap-5 sm:grid-cols-[1.6fr_1fr]">
        <Campo rotulo="Nome completo" valor={t.nome} autoComplete="name" autoFocus
          aoMudar={(v) => alterar({ ...ficha, titular: { ...t, nome: v } })} erro={tentou ? erros.nome : ''} />
        <Campo rotulo="CPF" valor={t.cpf} inputMode="numeric" placeholder="000.000.000-00"
          aoMudar={(v) => alterar({ ...ficha, titular: { ...t, cpf: mascararCpf(v) } })} erro={mostrar('cpf', t.cpf)} />
      </div>

      <fieldset className="mt-8">
        <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-oceano">Estado civil</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {ESTADOS_CIVIS.map((e) => (
            <motion.button
              key={e.valor}
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => alterar({ ...ficha, estadoCivil: e.valor })}
              className={`rounded-full border px-4 py-2 text-sm transition ${
                ficha.estadoCivil === e.valor
                  ? 'border-atlantico bg-atlantico text-creme shadow-[0_8px_20px_-10px_rgba(5,56,90,.7)]'
                  : 'border-nevoa/35 bg-white/70 text-[#0f2433] hover:border-mare'
              }`}
            >
              {e.rotulo}
            </motion.button>
          ))}
        </div>
        {tentou && erros.estadoCivil && <p className="mt-2 text-xs text-red-600">{erros.estadoCivil}</p>}
      </fieldset>

      <AnimatePresence initial={false}>
        {casal && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-8 rounded-2xl border border-areia/35 bg-white/50 p-5 sm:p-6">
              <div className="mb-4 flex items-center gap-2 text-sm font-medium text-atlantico">
                <Heart size={15} className="text-areia" /> {ficha.estadoCivil === 'casado' ? 'Cônjuge' : 'Companheiro(a)'}
              </div>
              <div className="grid gap-5 sm:grid-cols-[1.6fr_1fr]">
                <Campo rotulo="Nome completo" valor={c.nome}
                  aoMudar={(v) => alterar({ ...ficha, conjuge: { ...c, nome: v } })} erro={tentou ? erros.nomeConjuge : ''} />
                <Campo rotulo="CPF" valor={c.cpf} inputMode="numeric" placeholder="000.000.000-00"
                  aoMudar={(v) => alterar({ ...ficha, conjuge: { ...c, cpf: mascararCpf(v) } })} erro={mostrar('cpfConjuge', c.cpf)} />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-10 flex justify-end">
        <Botao aoClicar={seguir}>Continuar <ArrowRight size={16} /></Botao>
      </div>
    </div>
  );
}
