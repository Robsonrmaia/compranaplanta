import { ehAreias } from './areias-nome.js';

/**
 * Mensagem pronta para a equipe copiar e mandar ao cliente, com o link (que já leva o código) e o
 * código por escrito, caso o aparelho do cliente abra o link sem ele. Usada no painel e pela Íris.
 */
export type DadosMensagem = {
  clienteNome: string;
  empreendimento: string;
  unidade?: string | null;
  link: string;
  codigo: string;
  expiraEm?: string | null;
};

export function dataCurta(iso: string | null | undefined) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Bahia' }).format(d);
}

export function mensagemConvite(m: DadosMensagem) {
  const primeiro = String(m.clienteNome || '').trim().split(/\s+/)[0] || '';
  const emp = String(m.empreendimento || '').trim();
  const alvo = emp ? `do ${emp}` : 'do empreendimento';
  const unidade = m.unidade ? `, unidade ${String(m.unidade).trim()}` : '';
  const assistente = ehAreias(emp) ? ' Lá você vai encontrar um assistente virtual que pode te ajudar no preenchimento.' : '';
  return [
    `Olá${primeiro ? ', ' + primeiro : ''}! Aqui é a Gisele, da Sonho & Mar Imóveis.`,
    '',
    `Você está recebendo a ficha de proposta de compra ${alvo}${unidade}.`,
    '',
    `É só abrir o link abaixo e preencher tudo o que for necessário.${assistente} Depois que você enviar, nós conferimos a ficha e, quando a construtora exigir, devolvemos para a sua assinatura digital.`,
    '',
    // Sem a data de validade (pedido do Robson em 21/12): o cliente não deve achar que pode deixar para o último dia.
    'Sua ficha:',
    m.link,
    '',
    `Se o código de acesso for pedido, é ${m.codigo}.`,
    '',
    'Qualquer dúvida, pode falar comigo a qualquer momento.',
    'Gisele Carneiro',
    'Sonho & Mar Imóveis',
  ].join('\n');
}
