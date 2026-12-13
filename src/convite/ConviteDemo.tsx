import { Convite, type Leitor } from './Convite';
import { CONVITE_DEMO, LEITURA_DEMO } from './demo';

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Demonstração: nada sai do navegador. Os arquivos escolhidos não são enviados; a leitura é simulada. */
const leitorDemo: Leitor = async (tipo) => { await esperar(2300 + Math.random() * 900); return LEITURA_DEMO[tipo]; };

export default function ConviteDemo() {
  return <Convite convite={CONVITE_DEMO} leitor={leitorDemo} enviar={() => esperar(1600)} demonstracao />;
}
