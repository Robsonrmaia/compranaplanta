import { useEffect } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import type { DadosConvite } from './tipos';
import { Botao, Logo } from './ui';

const dataValidade = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Bahia' });

/** Capa da pasta: inclina com o ponteiro e abre em 3D ao tocar em "Abrir minha pasta". */
export function Capa({ convite, abrindo, aoAbrir, aoAberta }: {
  convite: DadosConvite; abrindo: boolean; aoAbrir: () => void; aoAberta: () => void;
}) {
  const reduzir = useReducedMotion();
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rx = useSpring(useTransform(my, (v) => v * -9), { stiffness: 90, damping: 16 });
  const ry = useSpring(useTransform(mx, (v) => v * 11), { stiffness: 90, damping: 16 });
  const luzX = useTransform(mx, (v) => `${50 + v * 60}%`);
  const luzY = useTransform(my, (v) => `${40 + v * 60}%`);
  const luz = useTransform([luzX, luzY], ([a, b]: string[]) => `radial-gradient(60% 50% at ${a} ${b}, rgba(255,255,255,.16), transparent 70%)`);

  useEffect(() => {
    if (reduzir) return;
    const mover = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      mx.set(e.clientX / window.innerWidth - 0.5);
      my.set(e.clientY / window.innerHeight - 0.5);
    };
    window.addEventListener('pointermove', mover, { passive: true });
    return () => window.removeEventListener('pointermove', mover);
  }, [mx, my, reduzir]);

  return (
    <section className="flex min-h-[100svh] flex-col items-center justify-center px-5 py-10">
      <motion.p
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: abrindo ? 0 : 1, y: 0 }}
        transition={{ delay: 0.2, duration: 0.8 }}
        className="mb-6 text-center text-[11px] uppercase tracking-[0.45em] text-areia/90"
      >
        Convite exclusivo
      </motion.p>

      <div style={{ perspective: 1600 }} className="w-full max-w-[400px]">
        <motion.div
          initial={{ opacity: 0, y: 40, rotateX: 14 }}
          animate={abrindo
            ? { rotateY: -112, opacity: 0, x: -40, transition: { duration: reduzir ? 0.2 : 1.1, ease: [0.7, 0, 0.3, 1] } }
            : { opacity: 1, y: 0, rotateX: 0, transition: { duration: 1.2, ease: [0.16, 1, 0.3, 1] } }}
          onAnimationComplete={() => { if (abrindo) aoAberta(); }}
          style={{ rotateX: abrindo ? undefined : rx, rotateY: abrindo ? undefined : ry, transformOrigin: 'left center', transformStyle: 'preserve-3d' }}
          className="relative aspect-[3/4] w-full overflow-hidden rounded-[28px] border border-areia/40 bg-[linear-gradient(155deg,#0b4d78_0%,#05385A_45%,#03263d_100%)] shadow-[0_50px_90px_-30px_rgba(0,0,0,.7),inset_0_1px_0_rgba(255,255,255,.08)]"
        >
          <motion.div style={{ background: luz }} className="absolute inset-0" />
          <div className="grao absolute inset-0" />
          <div className="absolute inset-3 rounded-[22px] border border-areia/25" />
          <div className="absolute left-0 top-[18%] h-24 w-1.5 rounded-r-full bg-areia/50" />

          <div className="relative flex h-full flex-col items-center justify-between px-8 pb-9 pt-12 text-center">
            <motion.div initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.5, duration: 1 }}>
              <Logo className="mx-auto w-36 drop-shadow-[0_6px_18px_rgba(0,0,0,.35)]" />
            </motion.div>

            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.8, duration: 1 }}>
              <div className="text-[10px] uppercase tracking-[0.42em] text-areia">Pasta do comprador</div>
              <div className="mx-auto my-4 h-px w-16 bg-gradient-to-r from-transparent via-areia/70 to-transparent" />
              <div className="font-display text-[2rem] leading-tight text-creme">{convite.empreendimento}</div>
              {convite.unidade && <div className="mt-1 text-sm text-nevoa">{convite.unidade}</div>}
            </motion.div>

            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.1, duration: 1 }} className="space-y-1">
              <div className="text-[11px] uppercase tracking-[0.25em] text-nevoa">Preparada para</div>
              <div className="texto-ouro font-display text-2xl italic">{convite.primeiroNome}</div>
            </motion.div>
          </div>
        </motion.div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: abrindo ? 0 : 1, y: 0 }}
        transition={{ delay: 1.3, duration: 0.8 }}
        className="mt-9 flex flex-col items-center gap-4"
      >
        <Botao variante="ouro" aoClicar={aoAbrir} desativado={abrindo}>
          Abrir minha pasta <ArrowRight size={16} />
        </Botao>
        <p className="flex items-center gap-2 text-center text-xs text-nevoa">
          <ShieldCheck size={14} className="text-areia" />
          Convite pessoal, sem senha, válido até {dataValidade(convite.expiraEm)}
        </p>
      </motion.div>
    </section>
  );
}
