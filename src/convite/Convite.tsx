import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Lock } from 'lucide-react';
import { FundoVitrine, type Slide } from './FundoVitrine';
import { Capa } from './Capa';
import { Pasta, type Aba } from './Pasta';
import { Identificacao } from './etapas/Identificacao';
import { conferirAnexos } from '../../lib/documentos/triagem';
import { Documentos, type EstadoDocumento } from './etapas/Documentos';
import { Complementos } from './etapas/Complementos';
import { Revisao } from './etapas/Revisao';
import { Enviado } from './etapas/Enviado';
import { documentosNecessarios } from './rotulos';
import { fichaInicial, gravarCampo, lerCampo, type ChaveCampo, type DadosConvite, type Ficha, type TipoDocumento } from './tipos';
import { Logo } from './ui';

/** Quem lê os documentos. Na demonstração é simulado; no convite real fica travado até a rota de upload existir. */
export type Leitor = (tipo: TipoDocumento, arquivos: File[]) => Promise<Partial<Record<ChaveCampo, string>>>;

const ABAS: Aba[] = [
  { id: 'identificacao', rotulo: 'Identificação' },
  { id: 'documentos', rotulo: 'Documentos' },
  { id: 'ficha', rotulo: 'Sua ficha' },
  { id: 'envio', rotulo: 'Envio' },
];

export function Convite({ convite, leitor, enviar, demonstracao, aviso }: {
  convite: DadosConvite; leitor: Leitor; enviar: (ficha: Ficha) => Promise<void>; demonstracao?: boolean; aviso?: string;
}) {
  const reduzir = useReducedMotion();
  const [slides, setSlides] = useState<Slide[]>([]);
  const [fase, setFase] = useState<'capa' | 'abrindo' | 'pasta' | 'enviado'>('capa');
  const [etapa, setEtapa] = useState('identificacao');
  const [concluidas, setConcluidas] = useState<Set<string>>(new Set());
  const [ficha, setFicha] = useState<Ficha>(() => fichaInicial(convite.inicio));
  const [lidos, setLidos] = useState<Set<ChaveCampo>>(new Set());
  const [documentos, setDocumentos] = useState<Partial<Record<TipoDocumento, EstadoDocumento>>>({});

  useEffect(() => {
    let ativo = true;
    fetch('/api/vitrine', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (ativo && Array.isArray(d?.slides)) setSlides(d.slides); })
      .catch(() => undefined);
    return () => { ativo = false; };
  }, []);

  const definicoes = useMemo(() => documentosNecessarios(ficha.estadoCivil, ficha.conjuge.nome), [ficha.estadoCivil, ficha.conjuge.nome]);

  const fichaAtual = useRef(ficha);
  fichaAtual.current = ficha;

  const ir = (id: string) => {
    // Só marca a etapa como concluída quando o cliente avança.
    if (ABAS.findIndex((a) => a.id === id) > ABAS.findIndex((a) => a.id === etapa)) setConcluidas((c) => new Set(c).add(etapa));
    setEtapa(id);
    window.scrollTo({ top: 0, behavior: reduzir ? 'auto' : 'smooth' });
  };

  const alterarCampo = (chave: ChaveCampo, valor: string) => {
    setFicha((f) => gravarCampo(f, chave, valor));
    setLidos((l) => { if (!l.has(chave)) return l; const n = new Set(l); n.delete(chave); return n; });
  };

  const versoes = useRef<Partial<Record<TipoDocumento, number>>>({});
  const receberDocumento = async (tipo: TipoDocumento, arquivos: File[]) => {
    if (!demonstracao) return;
    const versao = (versoes.current[tipo] ?? 0) + 1;
    versoes.current[tipo] = versao;
    setDocumentos((d) => ({ ...d, [tipo]: { estado: 'lendo', arquivos: [], preenchidos: [] } }));
    try {
      const erro = await conferirAnexos(arquivos);
      if (versoes.current[tipo] !== versao) return;
      if (erro) throw new Error(erro);
      const lido = await leitor(tipo, arquivos);
      if (versoes.current[tipo] !== versao) return;
      // Nunca sobrescreve o que o cliente já digitou.
      let nova = fichaAtual.current;
      const preenchidos: ChaveCampo[] = [];
      for (const [chave, valor] of Object.entries(lido) as [ChaveCampo, string][]) {
        if (!valor || lerCampo(nova, chave).trim()) continue;
        nova = gravarCampo(nova, chave, valor);
        preenchidos.push(chave);
      }
      fichaAtual.current = nova;
      setFicha(nova);
      setLidos((l) => new Set([...l, ...preenchidos]));
      setDocumentos((d) => ({ ...d, [tipo]: { estado: 'lido', arquivos, preenchidos } }));
    } catch (e: any) {
      if (versoes.current[tipo] !== versao) return;
      setDocumentos((d) => ({ ...d, [tipo]: { estado: 'erro', arquivos: [], preenchidos: [], mensagem: e?.message } }));
    }
  };

  const transicao = { duration: reduzir ? 0 : 0.55, ease: [0.16, 1, 0.3, 1] as const };

  return (
    <div className="relative min-h-[100svh] text-creme">
      <FundoVitrine slides={slides} />

      <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-8 sm:pt-7">
        <AnimatePresence>
          {fase !== 'capa' && fase !== 'abrindo' && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }}>
              <Logo className="w-24 sm:w-28" />
            </motion.div>
          )}
        </AnimatePresence>
        <div className="ml-auto flex items-center gap-2 rounded-full border border-creme/15 bg-creme/5 px-3 py-1.5 text-[11px] text-creme/80 backdrop-blur">
          <Lock size={12} className="text-areia" /> Convite pessoal
          {demonstracao && <span className="ml-1 rounded-full bg-areia/25 px-2 text-[10px] text-areia">demonstração</span>}
        </div>
      </header>

      <AnimatePresence mode="wait">
        {(fase === 'capa' || fase === 'abrindo') && (
          <motion.main key="capa" exit={{ opacity: 0 }} className="relative -mt-14">
            <Capa convite={convite} abrindo={fase === 'abrindo'} aoAbrir={() => setFase('abrindo')} aoAberta={() => setFase('pasta')} />
          </motion.main>
        )}

        {(fase === 'pasta' || fase === 'enviado') && (
          <motion.main key="pasta" className="relative px-3 pb-16 pt-6 sm:px-6 sm:pt-10">
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }} className="mx-auto mb-6 max-w-5xl px-2 sm:mb-8">
              <div className="text-[11px] uppercase tracking-[0.35em] text-areia">{convite.empreendimento}{convite.unidade ? ` · ${convite.unidade}` : ''}</div>
              <h1 className="mt-2 font-display text-3xl text-creme sm:text-4xl">
                Olá, <span className="texto-ouro italic">{convite.primeiroNome}</span>. Esta é a sua pasta.
              </h1>
              {aviso && fase === 'pasta' && (
                <p role="note" className="mt-4 max-w-2xl rounded-2xl border border-areia/30 bg-creme/10 px-4 py-3 text-sm leading-relaxed text-creme/90 backdrop-blur">{aviso}</p>
              )}
            </motion.div>

            <Pasta abas={ABAS} atual={fase === 'enviado' ? 'envio' : etapa} concluidas={fase === 'enviado' ? new Set(ABAS.map((a) => a.id)) : concluidas} aoIr={(id) => fase === 'pasta' && ir(id)}>
              <AnimatePresence mode="wait">
                <motion.div
                  key={fase === 'enviado' ? 'enviado' : etapa}
                  initial={{ opacity: 0, x: 24, filter: 'blur(4px)' }}
                  animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, x: -24, filter: 'blur(4px)' }}
                  transition={transicao}
                  className="text-[#0f2433]"
                >
                  {fase === 'enviado' ? (
                    <Enviado primeiroNome={convite.primeiroNome} empreendimento={convite.empreendimento} />
                  ) : etapa === 'identificacao' ? (
                    <Identificacao ficha={ficha} alterar={setFicha} avancar={() => ir('documentos')} />
                  ) : etapa === 'documentos' ? (
                    <Documentos demonstracao={!!demonstracao} definicoes={definicoes} documentos={documentos} nomeConjuge={ficha.conjuge.nome}
                      aoEnviar={receberDocumento} voltar={() => ir('identificacao')} avancar={() => ir('ficha')} />
                  ) : etapa === 'ficha' ? (
                    <Complementos ficha={ficha} lidos={lidos} alterarCampo={alterarCampo} voltar={() => ir('documentos')} avancar={() => ir('envio')} />
                  ) : (
                    <Revisao ficha={ficha} definicoes={definicoes} documentos={documentos} voltar={() => ir('ficha')}
                      enviar={async () => { await enviar(ficha); setFase('enviado'); window.scrollTo({ top: 0 }); }} />
                  )}
                </motion.div>
              </AnimatePresence>
            </Pasta>
          </motion.main>
        )}
      </AnimatePresence>

      <footer className="relative z-10 px-5 pb-6 text-center text-[11px] leading-relaxed text-creme/50">
        Sonho &amp; Mar Imóveis · CRECI/BA J-3487 · Ilhéus, Bahia<br />
        Seus dados são usados só para a sua proposta de compra e ficam protegidos (LGPD).
      </footer>
    </div>
  );
}
