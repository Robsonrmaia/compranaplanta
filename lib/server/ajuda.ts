/**
 * Assistente de preenchimento da proposta do Areias do Sul.
 * Só orienta: não lê nem grava a ficha, não envia nada e não preenche campos.
 * À IA vão apenas a dúvida do cliente (com números longos e e-mails trocados por marcadores)
 * e o nome do campo em que ele está, tirado de uma lista fechada. Nada é guardado no banco.
 */

export const MODELO_PADRAO = 'deepseek/deepseek-v4.1-flash';
export const MAX_PERGUNTA = 500;

export const REGRAS_AJUDA = {
  porIp: { limite: 15, janelaSeg: 60 * 60, bloqueioSeg: 15 * 60, bloqueioMaxSeg: 4 * 60 * 60 },
  global: { limite: 400, janelaSeg: 24 * 60 * 60, bloqueioSeg: 60 * 60, bloqueioMaxSeg: 24 * 60 * 60 },
};

const PESSOA: Record<string, string> = {
  nome: 'Nome', escolaridade: 'Escolaridade', estado: 'Estado civil', nacionalidade: 'Nacionalidade',
  naturalidade: 'Naturalidade', nascimento: 'Data de nascimento', regime: 'Regime de comunhão',
  rg: 'RG/RNE', orgaoEmissor: 'Órgão emissor', cpf: 'CPF', profissao: 'Profissão', renda: 'Renda mensal',
  empresa: 'Empresa', admissao: 'Tempo de admissão', banco: 'Banco', ag: 'Agência', conta: 'Conta',
  logradouro: 'Endereço residencial', numero: 'Número', complemento: 'Complemento', bairro: 'Bairro',
  cep: 'CEP', cidade: 'Cidade / Estado', telefone: 'Telefone residencial', whatsapp: 'Celular',
  email: 'E-mail particular',
};
const PARCELAS = ['Ato', '30 dias', '60 dias', '90 dias', '120 dias', 'Mensal', 'Mensal', 'Semestral', 'Anual', 'Única', 'Móvel', 'Financiamento'];
const COLUNAS: Record<string, string> = { '1': 'quantidade', '2': 'valor unitário', '4': 'data do 1º vencimento' };

/** Nome legível do campo, só para nomes conhecidos. Qualquer outro valor vira null. */
export function rotuloCampo(campo: unknown): string | null {
  if (typeof campo !== 'string' || campo.length > 40) return null;
  const fixos: Record<string, string> = {
    empreendimento: 'Empreendimento', torre: 'Torre', unidade: 'Unidade', imob: 'Imobiliária',
    gerente: 'Gerente', corretor: 'Corretor', hora: 'Melhor horário de contato', meio: 'Melhor meio de contato',
    destino: 'Endereço de correspondência', extrahora: 'Horário de contato (especificar)',
    extrameio: 'Meio de contato (especificar)', extradestino: 'Endereço de correspondência (especificar)',
    obs: 'Observações sobre a proposta', dia: 'Vencimento das parcelas', local: 'Local da proposta', data: 'Data da proposta',
  };
  if (fixos[campo]) return fixos[campo];
  const p = /^(titular|conjuge)\.([a-zA-Z]+)$/.exec(campo);
  if (p && PESSOA[p[2]]) return (p[1] === 'titular' ? '1º proponente' : '2º proponente / cônjuge') + ' · ' + PESSOA[p[2]];
  const r = /^r(\d{1,2})c([124])$/.exec(campo);
  if (r && Number(r[1]) < PARCELAS.length) return 'Condições de pagamento · ' + PARCELAS[Number(r[1])] + ' · ' + COLUNAS[r[2]];
  return null;
}

/** Tira da pergunta o que não precisa ir à IA: e-mails e sequências longas de números (CPF, RG, conta, telefone). */
export function protegerPergunta(texto: string): string {
  return texto
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[e-mail omitido]')
    .replace(/\d[\d.\-/\s]{5,}\d/g, m => (m.replace(/\D/g, '').length >= 6 ? '[número omitido]' : m))
    .replace(/\s+/g, ' ')
    .trim();
}

export function perguntaValida(texto: unknown): texto is string {
  return typeof texto === 'string' && texto.trim().length >= 3 && texto.length <= MAX_PERGUNTA;
}

export const INSTRUCOES = [
  'Você é o assistente da Sonho & Mar Imóveis, em Ilhéus (BA), e ajuda o cliente a preencher a proposta de compra e ficha cadastral do Residencial Areias do Sul.',
  'Responda em português do Brasil, com cordialidade e no máximo quatro frases curtas.',
  'Explique o que o campo pede, o formato esperado e onde o cliente costuma achar a informação (por exemplo, no RG, no contracheque ou na certidão de casamento).',
  'Nunca peça CPF, RG, dados bancários, renda ou outros dados pessoais, e não repita dados que apareçam na pergunta.',
  'Não invente preços, prazos, descontos, condições de pagamento ou regras da construtora. Para isso, oriente o cliente a falar com o corretor da Sonho & Mar.',
  'Não dê parecer jurídico. Em dúvidas sobre regime de bens ou situação legal, explique em termos gerais e sugira confirmar com o corretor.',
  'Você não preenche nem envia a ficha. O cliente decide o que escrever.',
].join(' ');

export function montarMensagens(pergunta: string, campo: string | null) {
  const contexto = campo ? 'Campo em que o cliente está: ' + campo + '.\n' : '';
  return [
    { role: 'system', content: INSTRUCOES },
    { role: 'user', content: contexto + 'Dúvida: ' + protegerPergunta(pergunta) },
  ];
}

/** Resposta em texto simples, curta, sem marcação. */
export function limparResposta(texto: unknown): string | null {
  if (typeof texto !== 'string') return null;
  const t = texto.replace(/[*_#`>]+/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return t ? t.slice(0, 1200) : null;
}
