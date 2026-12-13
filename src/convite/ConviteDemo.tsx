import { Convite } from './Convite';
import { CONVITE_DEMO } from './demo';

export default function ConviteDemo() {
  return <Convite convite={CONVITE_DEMO} demonstracao aviso="Demonstração. Use somente dados fictícios. Não há envio." />;
}
