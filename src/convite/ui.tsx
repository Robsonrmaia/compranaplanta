import { type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Sparkles } from 'lucide-react';

export function Logo({ className = '' }: { className?: string }) {
  return <img src="/marca/logo-sonho-e-mar-branco.png" alt="Sonho & Mar Imóveis" className={className} draggable={false} />;
}

export function Campo(props: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  tipo?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'numeric' | 'email' | 'tel';
  placeholder?: string;
  lido?: boolean;
  erro?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className={`block ${props.className || ''}`}>
      <span className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-oceano">{props.rotulo}</span>
        {props.lido && (
          <motion.span
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            className="inline-flex items-center gap-1 rounded-full bg-areia/15 px-2 py-0.5 text-[10px] font-medium text-[#8a6a2c]"
          >
            <Sparkles size={10} /> lido do documento
          </motion.span>
        )}
      </span>
      <input
        type={props.tipo || 'text'}
        value={props.valor}
        onChange={(e) => props.aoMudar(e.target.value)}
        autoComplete={props.autoComplete}
        inputMode={props.inputMode}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        aria-invalid={props.erro ? true : undefined}
        className={`mt-1.5 w-full rounded-xl border px-4 py-3 text-[15px] text-[#0f2433] outline-none transition-colors duration-700 placeholder:text-nevoa/70 focus:ring-4 ${
          props.erro ? 'border-red-300 bg-white/85 focus:border-red-400 focus:ring-red-100'
            : props.lido ? 'border-areia/50 bg-[#fbf3e2] focus:border-mare focus:ring-mare/15'
            : 'border-nevoa/30 bg-white/85 focus:border-mare focus:ring-mare/15'
        }`}
      />
      {props.erro && <span className="mt-1 block text-xs text-red-600">{props.erro}</span>}
    </label>
  );
}

export function Botao({ children, aoClicar, desativado, variante = 'primario', tipo = 'button' }: {
  children: ReactNode; aoClicar?: () => void; desativado?: boolean; variante?: 'primario' | 'ouro' | 'discreto'; tipo?: 'button' | 'submit';
}) {
  const estilos = {
    primario: 'bg-atlantico text-creme hover:bg-oceano shadow-[0_12px_30px_-12px_rgba(5,56,90,.6)]',
    ouro: 'brilho-ouro bg-gradient-to-r from-[#b8914a] via-areia to-[#e3c78e] text-atlantico shadow-[0_14px_34px_-12px_rgba(207,172,106,.7)]',
    discreto: 'bg-transparent text-oceano hover:bg-oceano/5',
  }[variante];
  return (
    <motion.button
      type={tipo}
      onClick={aoClicar}
      disabled={desativado}
      whileHover={desativado ? undefined : { y: -1 }}
      whileTap={desativado ? undefined : { scale: 0.98 }}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${estilos}`}
    >
      {children}
    </motion.button>
  );
}

export function TituloEtapa({ sobre, titulo, texto }: { sobre: string; titulo: string; texto?: ReactNode }) {
  return (
    <div className="mb-7">
      <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-areia">{sobre}</div>
      <h2 className="mt-2 font-display text-3xl leading-tight text-atlantico md:text-[2.1rem]">{titulo}</h2>
      {texto && <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-slate-600">{texto}</p>}
    </div>
  );
}
