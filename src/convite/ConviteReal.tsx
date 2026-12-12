import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { MessageCircle, RotateCw } from 'lucide-react';
import { Convite, type Leitor } from './Convite';
import ConviteIndisponivel from './ConviteIndisponivel';
import { FundoVitrine } from './FundoVitrine';
import { Logo } from './ui';
import { abrirConvite, MENSAGEM_DOCUMENTOS_BLOQUEADOS, MENSAGEM_ENVIO_BLOQUEADO, tokenDoLink, type ResultadoAbertura } from './link';

/** Leitura e envio ficam travados até a rota de upload existir: nenhum arquivo nem dado sai do aparelho. */
const leitorBloqueado: Leitor = async () => { throw new Error(MENSAGEM_DOCUMENTOS_BLOQUEADOS); };
const enviarBloqueado = async () => { throw new Error(MENSAGEM_ENVIO_BLOQUEADO); };

function Aviso({ titulo, texto, children }: { titulo: string; texto: string; children?: ReactNode }) {
  return (
    <div className="relative grid min-h-[100svh] place-items-center px-6 text-center text-creme">
      <FundoVitrine slides={[]} />
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1 }} className="max-w-md">
        <Logo className="mx-auto w-32" />
        <div className="mx-auto my-6 h-px w-16 bg-gradient-to-r from-transparent via-areia/70 to-transparent" />
        <h1 className="font-display text-3xl">{titulo}</h1>
        <p className="mt-3 text-sm leading-relaxed text-nevoa">{texto}</p>
        {children}
      </motion.div>
    </div>
  );
}

export default function ConviteReal() {
  const [resultado, setResultado] = useState<ResultadoAbertura | 'carregando'>('carregando');
  const [tentativa, setTentativa] = useState(0);
  const pedido = useRef<number | null>(null);

  useEffect(() => {
    // Uma abertura por tentativa (o StrictMode do React roda o efeito duas vezes em desenvolvimento).
    if (pedido.current === tentativa) return;
    pedido.current = tentativa;
    const token = tokenDoLink(window.location.hash);
    if (!token) { setResultado({ tipo: 'indisponivel' }); return; }
    setResultado('carregando');
    abrirConvite(token).then(setResultado);
  }, [tentativa]);

  if (resultado === 'carregando') {
    return <div className="grid min-h-[100svh] place-items-center bg-atlantico text-sm text-nevoa">Abrindo seu convite…</div>;
  }
  if (resultado.tipo === 'indisponivel') return <ConviteIndisponivel />;
  if (resultado.tipo === 'erro') {
    return (
      <Aviso titulo="Não foi possível abrir agora" texto="Pode ser a conexão ou muitas tentativas seguidas. Aguarde um instante e tente de novo.">
        <button type="button" onClick={() => setTentativa((t) => t + 1)}
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-areia px-5 py-2.5 text-sm font-semibold text-atlantico">
          <RotateCw size={15} /> Tentar de novo
        </button>
      </Aviso>
    );
  }
  if (resultado.jaEnviado) {
    return (
      <Aviso titulo={`Recebemos sua ficha, ${resultado.convite.primeiroNome}`} texto="A Sonho & Mar já está cuidando da sua proposta. Se precisar mudar algo, fale com a gente.">
        <a href="https://wa.me/5573998167532" target="_blank" rel="noopener noreferrer"
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-areia px-5 py-2.5 text-sm font-semibold text-atlantico">
          <MessageCircle size={15} /> Falar com a Sonho &amp; Mar
        </a>
      </Aviso>
    );
  }
  return (
    <Convite convite={resultado.convite} leitor={leitorBloqueado} enviar={enviarBloqueado}
      aviso="Nesta etapa você pode conferir o convite e preencher a ficha. O envio de documentos e da ficha será liberado em breve; por enquanto nada sai do seu aparelho." />
  );
}
