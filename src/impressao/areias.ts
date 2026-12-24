import { ESTADOS_CIVIS, fichaInicial, temConjuge, type Ficha, type DadosConvite } from '../convite/tipos';
import { ehAreias } from '../convite/areias-nome';

export { ehAreias };

type Acesso = { token: string; codigo: string };

/** Chave do sessionStorage que leva o convite validado para public/areias-do-sul.html na mesma aba. */
export const CHAVE_AREIAS = 'areias-convite';

/** Campos da ficha do Areias (nomes do formulário em public/areias-do-sul.html) a partir da ficha geral. */
export function camposAreias(ficha: Ficha, convite: DadosConvite) {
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
  return campos;
}

/**
 * Convite do Areias: depois do código, vai direto para a ficha própria, na mesma aba, já validada e com o
 * que se sabe do cliente (nome, WhatsApp, unidade e, se autorizado, o cadastro anterior).
 * O sessionStorage é desta aba e some ao fechá-la; a página apaga a chave quando a ficha é enviada.
 */
export function irParaAreias(convite: DadosConvite, acesso: Acesso) {
  const campos = camposAreias(fichaInicial(convite.inicio), convite);
  try {
    sessionStorage.setItem(CHAVE_AREIAS, JSON.stringify({ campos, acesso, rascunho: convite.rascunho }));
  } catch {
    return false;
  }
  window.location.replace('/areias-do-sul.html#convite');
  return true;
}

export function abrirAreias(ficha: Ficha, convite: DadosConvite, acesso?: Acesso) {
  const aba = window.open('/areias-do-sul.html#convite', '_blank');
  if (!aba) {
    window.alert('Permita abrir uma nova aba para continuar com a proposta.');
    return;
  }
  const origem = window.location.origin;
  function pronto(evento: MessageEvent) {
    if (!aba || evento.origin !== origem || evento.source !== aba || evento.data !== 'areias-pronta') return;
    window.removeEventListener('message', pronto);
    aba.postMessage({ tipo: 'areias-ficha', campos: camposAreias(ficha, convite), acesso }, origem);
  }
  window.addEventListener('message', pronto);
  window.setTimeout(() => window.removeEventListener('message', pronto), 30000);
}
