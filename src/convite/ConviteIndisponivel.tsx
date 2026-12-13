import { motion } from 'motion/react';
import { MessageCircle } from 'lucide-react';
import { FundoVitrine } from './FundoVitrine';
import { Logo } from './ui';

/** Convite inexistente, expirado ou revogado. Não diz qual dos três, para não confirmar links. */
export default function ConviteIndisponivel() {
  return (
    <div className="relative grid min-h-[100svh] place-items-center px-6 text-center text-creme">
      <FundoVitrine slides={[]} />
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1 }} className="max-w-md">
        <Logo className="mx-auto w-32" />
        <div className="mx-auto my-6 h-px w-16 bg-gradient-to-r from-transparent via-areia/70 to-transparent" />
        <h1 className="font-display text-3xl">Este convite não está disponível</h1>
        <p className="mt-3 text-sm leading-relaxed text-nevoa">
          Ele pode ter expirado ou já ter sido usado. Fale com a gente que enviamos um novo em instantes.
        </p>
        <a href="https://wa.me/5573998167532" target="_blank" rel="noopener noreferrer"
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-areia px-5 py-2.5 text-sm font-semibold text-atlantico">
          <MessageCircle size={15} /> Pedir um novo convite
        </a>
      </motion.div>
    </div>
  );
}
