import { ESTADOS_CIVIS, lerCampo, temConjuge, type ChaveCampo, type Ficha } from '../convite/tipos.js';
import { rotuloCampo } from '../convite/rotulos.js';

export type Venda = { empreendimento: string; unidade: string; pagamento: string };
export type Modelo = 'reserva' | 'cadastro';
type Campo = ChaveCampo | keyof Venda | 'estadoCivil';
type Linha = [Campo, number, string?];
type Secao = [string, Linha[]];
const negocio: Secao = ['Imóvel', [['empreendimento', 8], ['unidade', 4]]];
const contato: Linha[] = [['titular.email', 8], ['titular.whatsapp', 4]];
const titular: Linha[] = [['titular.nome', 8], ['titular.cpf', 4]];
const modelos: Record<Modelo, Secao[]> = {
  reserva: [negocio, ['Interessado', [...titular, ...contato]]],
  cadastro: [
    ['Dados da compra', [...negocio[1], ['pagamento', 12]]],
    ['Comprador', [...titular, ['titular.rg', 4], ['titular.orgaoEmissor', 4], ['titular.nascimento', 4],
      ['titular.nacionalidade', 4], ['titular.profissao', 4], ['estadoCivil', 4], ...contato]],
    ['Endereço residencial', [['endereco.logradouro', 7], ['endereco.numero', 2], ['endereco.complemento', 3],
      ['endereco.bairro', 4], ['endereco.cidade', 4], ['endereco.uf', 1], ['endereco.cep', 3]]],
  ],
};
const casal: Secao = ['Cônjuge ou companheiro(a)', [
  ['conjuge.nome', 8], ['conjuge.cpf', 4], ['regimeBens', 8], ['conjuge.nascimento', 4, 'Nascimento'],
]];
const nomes = { empreendimento: 'Empreendimento', unidade: 'Unidade', pagamento: 'Condição de pagamento', estadoCivil: 'Estado civil' };

function campo(f: Ficha, v: Venda, chave: Campo) {
  switch (chave) {
    case 'estadoCivil': return [nomes.estadoCivil, ESTADOS_CIVIS.find(e => e.valor === f.estadoCivil)?.rotulo ?? ''];
    case 'empreendimento': case 'unidade': case 'pagamento': return [nomes[chave], v[chave]];
    default: {
      const valor = lerCampo(f, chave);
      return [rotuloCampo(chave), chave.endsWith('.nascimento') ? valor.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3/$2/$1') : valor];
    }
  }
}

// Seleciona somente campos declarados pelo modelo. A ausência de um dado nunca autoriza inferi-lo.
export function montarFicha(f: Ficha, v: Venda, modelo: Modelo) {
  const secoes = [...modelos[modelo]];
  if (modelo === 'cadastro' && temConjuge(f.estadoCivil)) secoes.push(casal);
  const faltas: string[] = [];
  const blocos = secoes.map(([titulo, linhas]) => ({
    titulo, campos: linhas.map(([chave, largura, apelido]) => {
      const [nome, bruto] = campo(f, v, chave);
      const rotulo = apelido ?? nome;
      const valor = bruto?.trim() || '';
      const falta = !valor && chave !== 'endereco.complemento';
      if (falta) faltas.push(titulo + ' · ' + rotulo);
      return { chave, rotulo, valor, largura, falta };
    }),
  }));
  return { blocos, faltas };
}
