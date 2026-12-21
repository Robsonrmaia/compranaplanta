// Dados principais da proposta do Areias do Sul. A ficha pública (public/areias-do-sul.html) tem a
// mesma lista para avisar antes do envio; o servidor confere de novo, porque a página pode ser burlada.
// Mude as duas juntas.

const ROTULOS: Record<string, string> = {
  nome: 'nome completo', estado: 'estado civil', nacionalidade: 'nacionalidade', nascimento: 'data de nascimento',
  rg: 'RG', orgaoEmissor: 'órgão emissor', cpf: 'CPF', profissao: 'profissão', renda: 'renda mensal',
  logradouro: 'endereço', numero: 'número', bairro: 'bairro', cep: 'CEP', cidade: 'cidade/estado',
  whatsapp: 'celular', email: 'e-mail', regime: 'regime de comunhão',
};
export const OBRIGATORIOS_TITULAR = ['nome', 'estado', 'nacionalidade', 'nascimento', 'rg', 'orgaoEmissor', 'cpf', 'profissao',
  'renda', 'logradouro', 'numero', 'bairro', 'cep', 'cidade', 'whatsapp', 'email'];
// O 2º proponente também assina a proposta no ClickSign, por isso celular e e-mail são obrigatórios.
export const OBRIGATORIOS_CONJUGE = ['nome', 'nascimento', 'rg', 'orgaoEmissor', 'cpf', 'profissao', 'whatsapp', 'email'];

/** Casado(a) ou em união estável: o 2º proponente e o regime passam a ser obrigatórios. */
export const casalAreias = (estado: unknown) => /casad|uni[aã]o/i.test(String(estado ?? ''));

const vazio = (v: unknown) => typeof v !== 'string' || !v.trim();

/** O 2º proponente assina junto: obrigatório quando casado(a)/união estável ou quando alguém começou a preenchê-lo. */
export const temSegundo = (f: Record<string, unknown>) =>
  casalAreias(f['titular.estado']) || ['nome', 'cpf', 'rg', 'nascimento', 'whatsapp', 'email'].some(c => !vazio(f['conjuge.' + c]));

/** Lista, em português, o que falta para a proposta poder ser enviada. Vazia = pode enviar. */
export function pendenciasAreias(f: Record<string, unknown>, opcoes: { semValores?: boolean } = {}): string[] {
  const faltam: string[] = [];
  if (vazio(f.unidade)) faltam.push('unidade');
  for (const c of OBRIGATORIOS_TITULAR) if (vazio(f['titular.' + c])) faltam.push('1º proponente: ' + ROTULOS[c]);
  if (!vazio(f['titular.email']) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f['titular.email']).trim())) faltam.push('1º proponente: e-mail válido');
  if (casalAreias(f['titular.estado']) && vazio(f['titular.regime'])) faltam.push('1º proponente: ' + ROTULOS.regime);
  if (temSegundo(f)) for (const c of OBRIGATORIOS_CONJUGE) if (vazio(f['conjuge.' + c])) faltam.push('2º proponente: ' + ROTULOS[c]);
  // O cliente envia sem valores (opção semValores); a equipe define a parte 04 antes da assinatura.
  if (!opcoes.semValores && !Array.from({ length: 12 }, (_, i) => f['r' + i + 'c2']).some(v => !vazio(v))) faltam.push('condições de pagamento (a equipe define pela Íris)');
  return faltam;
}
