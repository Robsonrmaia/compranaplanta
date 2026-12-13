import { type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';

export type Aba = { id: string; rotulo: string };

/** Interior da pasta: abas de divisória à esquerda (computador) ou no topo (celular) e a folha creme. */
export function Pasta({ abas, atual, concluidas, aoIr, children }: {
  abas: Aba[]; atual: string; concluidas: Set<string>; aoIr: (id: string) => void; children: ReactNode;
}) {
  const posicao = abas.findIndex((a) => a.id === atual);
  return (
    <motion.div
      initial={{ opacity: 0, y: 30, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto w-full max-w-5xl"
    >
      <nav aria-label="Etapas" className="mb-4 flex gap-1.5 overflow-x-auto px-1 md:hidden">
        {abas.map((a, i) => (
          <button
            key={a.id}
            onClick={() => (i <= posicao || concluidas.has(a.id) ? aoIr(a.id) : undefined)}
            className={`flex-1 rounded-full px-3 py-1.5 text-[11px] font-medium whitespace-nowrap transition ${
              a.id === atual ? 'bg-areia text-atlantico' : concluidas.has(a.id) ? 'bg-creme/15 text-creme' : 'bg-creme/5 text-nevoa'
            }`}
          >
            {i + 1}. {a.rotulo}
          </button>
        ))}
      </nav>

      <div className="relative grid overflow-hidden rounded-[28px] shadow-[0_60px_120px_-40px_rgba(0,0,0,.65)] md:grid-cols-[230px_1fr]">
        <aside className="relative hidden flex-col gap-1 bg-[linear-gradient(180deg,#0a4670,#05385A)] p-5 pt-8 md:flex">
          <div className="grao absolute inset-0" />
          <div className="relative mb-6 px-3 text-[10px] uppercase tracking-[0.35em] text-areia/80">Sua pasta</div>
          {abas.map((a, i) => {
            const ativa = a.id === atual;
            const feita = concluidas.has(a.id);
            const liberada = i <= posicao || feita;
            return (
              <button
                key={a.id}
                onClick={() => liberada && aoIr(a.id)}
                disabled={!liberada}
                className={`relative flex items-center gap-3 rounded-l-2xl px-3 py-3 text-left text-sm transition ${
                  ativa ? 'text-atlantico' : liberada ? 'text-creme/85 hover:text-creme' : 'text-nevoa/60'
                }`}
              >
                {ativa && (
                  <motion.span
                    layoutId="aba-ativa"
                    className="papel absolute inset-0 -right-5 rounded-l-2xl"
                    transition={{ type: 'spring', stiffness: 260, damping: 30 }}
                  />
                )}
                <span className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-full border text-[11px] font-semibold ${
                  ativa ? 'border-atlantico/20 bg-atlantico text-creme' : feita ? 'border-areia/60 bg-areia/20 text-areia' : 'border-creme/20'
                }`}>
                  {feita && !ativa ? <Check size={13} /> : i + 1}
                </span>
                <span className="relative font-medium">{a.rotulo}</span>
              </button>
            );
          })}
        </aside>
        <section className="papel relative min-h-[560px] p-6 sm:p-9 md:p-12">{children}</section>
      </div>
    </motion.div>
  );
}
