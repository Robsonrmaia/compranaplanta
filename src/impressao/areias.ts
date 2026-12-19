import { ESTADOS_CIVIS, temConjuge, type Ficha, type DadosConvite } from '../convite/tipos';

export function ehAreias(nome: string) {
  return /^(residencial\s+)?areias do sul$/i.test(nome.trim());
}

export function abrirAreias(ficha: Ficha, convite: DadosConvite, acesso?: {token: string; codigo: string}) {
  const aba = window.open('/areias-do-sul.html#convite', '_blank');
  if (!aba) {
    window.alert('Permita abrir uma nova aba para continuar com a proposta.');
    return;
  }
  const origem = window.location.origin;
  function pronto(evento: MessageEvent) {
    if (!aba || evento.origin !== origem || evento.source !== aba || evento.data !== 'areias-pronta') return;
    window.removeEventListener('message', pronto);
    const campos: Record<string, string> = {
      unidade: convite.unidade ?? '',
      'titular.estado': ESTADOS_CIVIS.find(e => e.valor === ficha.estadoCivil)?.rotulo ?? '',
    };
    function incluir(prefixo: string, dados: Record<string, string>) {
      for (const [chave, valor] of Object.entries(dados)) campos[prefixo + '.' + chave] = valor;
    }
    incluir('titular', ficha.titular);
    incluir('titular', ficha.endereco);
    campos['titular.cidade'] = [ficha.endereco.cidade, ficha.endereco.uf].filter(Boolean).join(' / ');
    if (temConjuge(ficha.estadoCivil)) {
      incluir('conjuge', ficha.conjuge);
      campos['titular.regime'] = ficha.regimeBens;
    }
    aba.postMessage({ tipo: 'areias-ficha', campos, acesso }, origem);
  }
  window.addEventListener('message', pronto);
  window.setTimeout(() => window.removeEventListener('message', pronto), 30000);
}
