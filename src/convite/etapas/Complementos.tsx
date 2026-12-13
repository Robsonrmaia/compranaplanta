import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { mascararCpf } from '../../../lib/shared/cpf';
import { lerCampo, temConjuge, type ChaveCampo, type Ficha } from '../tipos';
import { rotuloCampo } from '../rotulos';
import { Botao, Campo, TituloEtapa } from '../ui';

type Def = { chave: ChaveCampo; tipo?: string; inputMode?: 'text' | 'numeric' | 'email' | 'tel'; largura?: string; auto?: string };

const pessoa = (p: 'titular' | 'conjuge'): Def[] => [
  { chave: `${p}.nome`, largura: 'sm:col-span-2', auto: p === 'titular' ? 'name' : 'off' },
  { chave: `${p}.cpf`, inputMode: 'numeric' },
  { chave: `${p}.rg` },
  { chave: `${p}.orgaoEmissor` },
  { chave: `${p}.nascimento`, tipo: 'date' },
  { chave: `${p}.nacionalidade` },
  { chave: `${p}.profissao` },
  { chave: `${p}.renda`, inputMode: 'numeric' },
  { chave: `${p}.email`, tipo: 'email', inputMode: 'email', auto: p === 'titular' ? 'email' : 'off' },
  { chave: `${p}.whatsapp`, tipo: 'tel', inputMode: 'tel', auto: p === 'titular' ? 'tel' : 'off' },
];

const endereco: Def[] = [
  { chave: 'endereco.cep', inputMode: 'numeric', auto: 'postal-code' },
  { chave: 'endereco.logradouro', largura: 'sm:col-span-2', auto: 'address-line1' },
  { chave: 'endereco.numero' },
  { chave: 'endereco.complemento', auto: 'address-line2' },
  { chave: 'endereco.bairro' },
  { chave: 'endereco.cidade', auto: 'address-level2' },
  { chave: 'endereco.uf', auto: 'address-level1' },
];

export function Complementos({ ficha, lidos, alterarCampo, voltar, avancar }: {
  ficha: Ficha; lidos: Set<ChaveCampo>; alterarCampo: (chave: ChaveCampo, valor: string) => void; voltar: () => void; avancar: () => void;
}) {
  const casal = temConjuge(ficha.estadoCivil);
  const blocos: { titulo: string; campos: Def[] }[] = [
    { titulo: 'Seus dados', campos: pessoa('titular') },
    { titulo: 'Endereço', campos: endereco },
    ...(casal ? [{ titulo: ficha.estadoCivil === 'casado' ? 'Cônjuge' : 'Companheiro(a)', campos: [...pessoa('conjuge'), ...(ficha.estadoCivil === 'casado' ? [{ chave: 'regimeBens' as ChaveCampo, largura: 'sm:col-span-2' }] : [])] }] : []),
  ];
  const totalLidos = lidos.size;

  return (
    <div>
      <TituloEtapa
        sobre="Etapa 3 · Sua ficha"
        titulo="Confira e complete"
        texto={totalLidos
          ? <>Preenchemos <strong className="text-atlantico">{totalLidos} campos</strong> a partir dos seus documentos. Eles aparecem marcados em dourado.</>
          : 'Preencha os dados abaixo. Para usar a leitura local, volte à etapa Documentos.'}
      />
      <div className="space-y-9">
        {blocos.map((b, ib) => (
          <motion.section key={b.titulo} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 * ib }}>
            <div className="mb-4 flex items-center gap-3">
              <h3 className="font-display text-xl text-atlantico">{b.titulo}</h3>
              <div className="h-px flex-1 bg-gradient-to-r from-areia/50 to-transparent" />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {b.campos.map((d) => {
                const valor = lerCampo(ficha, d.chave);
                return (
                  <Campo
                    key={d.chave}
                    className={d.largura}
                    rotulo={rotuloCampo(d.chave)}
                    valor={valor}
                    tipo={d.tipo}
                    inputMode={d.inputMode}
                    autoComplete={d.auto}
                    lido={lidos.has(d.chave)}
                    aoMudar={(v) => alterarCampo(d.chave, d.chave.endsWith('.cpf') ? mascararCpf(v) : v)}
                  />
                );
              })}
            </div>
          </motion.section>
        ))}
      </div>
      <div className="mt-10 flex items-center justify-between">
        <Botao variante="discreto" aoClicar={voltar}><ArrowLeft size={16} /> Voltar</Botao>
        <Botao aoClicar={avancar}>Revisar e enviar <ArrowRight size={16} /></Botao>
      </div>
    </div>
  );
}

