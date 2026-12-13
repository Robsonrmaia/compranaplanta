import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { MessageCircle } from 'lucide-react';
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
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const atualizar = () => setHash(window.location.hash);
    window.addEventListener('hashchange', atualizar);
    return () => window.removeEventListener('hashchange', atualizar);
  }, []);
  const token = tokenDoLink(hash);
  return token ? <Verificar key={token} token={token} /> : <ConviteIndisponivel />;
}

function Verificar({ token }: { token: string }) {
  const [resultado, setResultado] = useState<ResultadoAbertura | null>(null);
  const [codigo, setCodigo] = useState('');
  const [aguardando, setAguardando] = useState(false);

  if (resultado?.tipo !== 'aberto') {
    return (
      <Aviso titulo="Abra sua ficha" texto="Digite o código de 8 dígitos informado separadamente pela equipe da Sonho & Mar.">
        <form className="mt-6 space-y-4" onSubmit={async (evento) => {
          evento.preventDefault();
          if (aguardando || codigo.length !== 8) return;
          setAguardando(true);
          setResultado(null);
          const resposta = await abrirConvite(token, codigo);
          setCodigo('');
          setResultado(resposta);
          setAguardando(false);
        }}>
          <input type="text" inputMode="numeric" maxLength={8} autoComplete="off" required
            aria-label="Código de acesso" placeholder="00000000" disabled={aguardando}
            className="w-full max-w-64 rounded-xl bg-creme px-3 py-3 text-center font-mono text-2xl tracking-widest text-atlantico"
            value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/[^0-9]/g, ''))} />
          {resultado && <p role="alert" className="text-sm text-areia">
            {resultado.tipo === 'indisponivel'
              ? 'Não foi possível validar o convite. Confira o código ou peça um novo link à equipe.'
              : 'Não foi possível abrir agora. Aguarde alguns minutos e tente novamente.'}
          </p>}
          <button disabled={aguardando || codigo.length !== 8}
            className="mx-auto block rounded-full bg-areia px-6 py-3 text-sm font-semibold text-atlantico disabled:opacity-50">
            {aguardando ? 'Conferindo…' : 'Abrir minha ficha'}
          </button>
          <p className="text-xs text-nevoa">Está sem o código? Fale com o corretor que enviou o convite.</p>
        </form>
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
