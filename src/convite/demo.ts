import type { ChaveCampo, DadosConvite, TipoDocumento } from './tipos';

/** Convite fictício da demonstração. Nada aqui é de cliente real. */
export const CONVITE_DEMO: DadosConvite = {
  primeiroNome: 'Mariana',
  empreendimento: 'Residencial Areias do Sul',
  unidade: 'Apartamento 302',
  construtora: 'Hughes',
  expiraEm: new Date(Date.now() + 6 * 864e5).toISOString(),
};

/** Leitura simulada: o que a IA devolveria de cada documento na demonstração. */
export const LEITURA_DEMO: Record<TipoDocumento, Partial<Record<ChaveCampo, string>>> = {
  foto_titular: { 'titular.rg': '12.345.678-90', 'titular.orgaoEmissor': 'SSP/BA', 'titular.nascimento': '1988-04-16', 'titular.nacionalidade': 'Brasileira' },
  residencia: { 'endereco.cep': '45654-000', 'endereco.logradouro': 'Avenida Lomanto Júnior', 'endereco.numero': '1200', 'endereco.bairro': 'Pontal', 'endereco.cidade': 'Ilhéus', 'endereco.uf': 'BA' },
  renda_titular: { 'titular.profissao': 'Arquiteta', 'titular.renda': '9.800,00' },
  foto_conjuge: { 'conjuge.rg': '98.765.432-10', 'conjuge.orgaoEmissor': 'SSP/BA', 'conjuge.nascimento': '1986-09-03', 'conjuge.nacionalidade': 'Brasileiro' },
  casamento: { regimeBens: 'Comunhão parcial de bens' },
  renda_conjuge: { 'conjuge.profissao': 'Engenheiro civil', 'conjuge.renda': '11.200,00' },
};
