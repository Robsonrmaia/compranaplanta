export type EstadoCivil = '' | 'solteiro' | 'casado' | 'uniao_estavel' | 'divorciado' | 'viuvo';

export type Pessoa = {
  nome: string; cpf: string; rg: string; orgaoEmissor: string; nascimento: string;
  nacionalidade: string; profissao: string; renda: string; email: string; whatsapp: string;
};
export type Endereco = { cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };

export type Ficha = { titular: Pessoa; conjuge: Pessoa; estadoCivil: EstadoCivil; regimeBens: string; endereco: Endereco };

export type ChaveCampo = `titular.${keyof Pessoa}` | `conjuge.${keyof Pessoa}` | `endereco.${keyof Endereco}` | 'regimeBens';

export type TipoDocumento = 'foto_titular' | 'residencia' | 'renda_titular' | 'foto_conjuge' | 'casamento' | 'renda_conjuge';

export type InicioFicha = Pick<Pessoa, 'nome' | 'whatsapp' | 'email' | 'profissao' | 'nacionalidade'>;
export function fichaInicial(inicio?: InicioFicha) {
  const f = fichaVazia();
  if (inicio) {
    for (const chave of ['nome', 'whatsapp', 'email', 'profissao', 'nacionalidade'] as const) {
      if (typeof inicio[chave] === 'string') f.titular[chave] = inicio[chave];
    }
  }
  return f;
}

export type DadosConvite = {
  inicio?: InicioFicha;
  primeiroNome: string;
  empreendimento: string;
  unidade?: string;
  construtora?: string;
  expiraEm: string;
};

export const ESTADOS_CIVIS: { valor: EstadoCivil; rotulo: string }[] = [
  { valor: 'solteiro', rotulo: 'Solteiro(a)' },
  { valor: 'casado', rotulo: 'Casado(a)' },
  { valor: 'uniao_estavel', rotulo: 'União estável' },
  { valor: 'divorciado', rotulo: 'Divorciado(a)' },
  { valor: 'viuvo', rotulo: 'Viúvo(a)' },
];

export const temConjuge = (e: EstadoCivil) => e === 'casado' || e === 'uniao_estavel';

const pessoaVazia = (): Pessoa => ({ nome: '', cpf: '', rg: '', orgaoEmissor: '', nascimento: '', nacionalidade: '', profissao: '', renda: '', email: '', whatsapp: '' });

export const fichaVazia = (): Ficha => ({
  titular: pessoaVazia(),
  conjuge: pessoaVazia(),
  estadoCivil: '',
  regimeBens: '',
  endereco: { cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' },
});

export function lerCampo(f: Ficha, chave: ChaveCampo): string {
  if (chave === 'regimeBens') return f.regimeBens;
  const [grupo, campo] = chave.split('.') as ['titular' | 'conjuge' | 'endereco', string];
  return (f[grupo] as Record<string, string>)[campo] ?? '';
}

export function gravarCampo(f: Ficha, chave: ChaveCampo, valor: string): Ficha {
  if (chave === 'regimeBens') return { ...f, regimeBens: valor };
  const [grupo, campo] = chave.split('.') as ['titular' | 'conjuge' | 'endereco', string];
  return { ...f, [grupo]: { ...(f[grupo] as object), [campo]: valor } };
}
