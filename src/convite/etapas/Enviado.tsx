import { motion } from 'motion/react';
import { MessageCircle } from 'lucide-react';

export function Enviado({ primeiroNome, empreendimento }: { primeiroNome: string; empreendimento: string }) {
  return (
    <div className="flex min-h-[460px] flex-col items-center justify-center text-center">
      <motion.svg width="92" height="92" viewBox="0 0 92 92" initial="a" animate="b">
        <motion.circle cx="46" cy="46" r="42" fill="none" stroke="#CFAC6A" strokeWidth="2"
          variants={{ a: { pathLength: 0 }, b: { pathLength: 1 } }} transition={{ duration: 1, ease: 'easeInOut' }} />
        <motion.path d="M29 47 l11 11 l23 -25" fill="none" stroke="#05385A" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
          variants={{ a: { pathLength: 0 }, b: { pathLength: 1 } }} transition={{ delay: 0.8, duration: 0.6, ease: 'easeOut' }} />
      </motion.svg>
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2, duration: 0.8 }}>
        <div className="mt-6 text-[11px] uppercase tracking-[0.35em] text-areia">Pasta enviada</div>
        <h2 className="mt-3 font-display text-4xl text-atlantico">Obrigado, {primeiroNome}.</h2>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-slate-600">
          Recebemos seus dados para o {empreendimento}. Nossa equipe confere tudo e segue com a construtora.
          Se faltar algo, avisamos você por aqui.
        </p>
        <a href="https://wa.me/5573998167532" target="_blank" rel="noopener noreferrer"
          className="mt-7 inline-flex items-center gap-2 rounded-full border border-atlantico/15 px-5 py-2.5 text-sm font-medium text-atlantico hover:bg-atlantico/5">
          <MessageCircle size={15} /> Falar com a Sonho &amp; Mar
        </a>
      </motion.div>
    </div>
  );
}
