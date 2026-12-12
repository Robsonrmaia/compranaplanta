import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';

export type Slide = { slug: string; nome: string; local: string; imagem: string };

const TROCA_MS = 7000;

/**
 * Fundo azul Atlântico com os empreendimentos passando quase transparentes, em fade e zoom lento.
 * Parallax pelo ponteiro no computador e pela rolagem no celular. Respeita "reduzir movimento".
 */
export function FundoVitrine({ slides }: { slides: Slide[] }) {
  const reduzir = useReducedMotion();
  const [indice, setIndice] = useState(0);
  const atual = slides.length ? slides[indice % slides.length] : null;

  useEffect(() => {
    if (slides.length < 2 || reduzir) return;
    const timer = window.setInterval(() => {
      setIndice((i) => {
        const proximo = (i + 1) % slides.length;
        const pre = new Image();
        pre.decoding = 'async';
        pre.src = slides[(proximo + 1) % slides.length].imagem;
        return proximo;
      });
    }, TROCA_MS);
    return () => window.clearInterval(timer);
  }, [slides, reduzir]);

  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 40, damping: 18 });
  const sy = useSpring(py, { stiffness: 40, damping: 18 });
  const { scrollY } = useScroll();
  const rolagem = useTransform(scrollY, [0, 1200], [0, -140]);
  const x = useTransform(sx, (v) => v * -28);
  // Com "reduzir movimento" o fundo fica parado também na rolagem.
  const y = useTransform([sy, rolagem], ([a, b]: number[]) => (reduzir ? 0 : a * -28 + b));
  const xOrbe = useTransform(sx, (v) => v * 46);
  const yOrbe = useTransform(sy, (v) => v * 46);

  useEffect(() => {
    if (reduzir) return;
    const mover = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      px.set(e.clientX / window.innerWidth - 0.5);
      py.set(e.clientY / window.innerHeight - 0.5);
    };
    window.addEventListener('pointermove', mover, { passive: true });
    return () => window.removeEventListener('pointermove', mover);
  }, [px, py, reduzir]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-atlantico">
      <motion.div style={{ x, y }} className="absolute -inset-[8%]">
        <AnimatePresence initial={false}>
          {atual && (
            <motion.img
              key={atual.imagem}
              src={atual.imagem}
              alt=""
              decoding="async"
              initial={{ opacity: 0, scale: 1.12 }}
              animate={{ opacity: 0.22, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ opacity: { duration: 2.4, ease: 'easeInOut' }, scale: { duration: reduzir ? 0 : 10, ease: 'linear' } }}
              className="absolute inset-0 h-full w-full object-cover mix-blend-luminosity"
            />
          )}
        </AnimatePresence>
      </motion.div>

      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_0%,rgba(29,124,140,.35),transparent_60%),linear-gradient(180deg,rgba(5,56,90,.55)_0%,rgba(5,56,90,.35)_40%,rgba(3,36,58,.92)_100%)]" />

      <motion.div style={{ x: xOrbe, y: yOrbe }} className="absolute inset-0">
        <motion.div
          className="absolute -left-24 top-[12%] h-[42vmax] w-[42vmax] rounded-full bg-mare/25 blur-[90px]"
          animate={reduzir ? undefined : { x: [0, 60, -20, 0], y: [0, 40, 80, 0] }}
          transition={{ duration: 26, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute -right-32 bottom-[-10%] h-[38vmax] w-[38vmax] rounded-full bg-areia/15 blur-[110px]"
          animate={reduzir ? undefined : { x: [0, -50, 30, 0], y: [0, -60, -20, 0] }}
          transition={{ duration: 32, repeat: Infinity, ease: 'easeInOut' }}
        />
      </motion.div>

      <div className="grao absolute inset-0" />

      <div className="absolute bottom-6 left-6 hidden md:block">
        <AnimatePresence mode="wait">
          {atual && (
            <motion.div
              key={atual.slug + atual.imagem}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 1.2 }}
              className="text-creme/45"
            >
              <div className="font-display text-lg italic">{atual.nome}</div>
              {atual.local && <div className="text-[10px] uppercase tracking-[0.3em]">{atual.local}</div>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
