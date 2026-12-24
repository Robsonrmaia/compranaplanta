import { mascararCpf } from '../../lib/shared/cpf';
export type EstadoCivil = '' | 'solteiro' | 'casado' | 'uniao_estavel' | 'divorciado' | 'viuvo';

export type Pessoa = {
  nome: string; cpf: string; rg: string; orgaoEmissor: string; nascimento: string;
  nacionalidade: string; profissao: string; renda: string; email: string; whatsapp: string;
};
export type Endereco = { cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };

export type Ficha = { titular: Pessoa; conjuge: Pessoa; estadoCivil: EstadoCivil; regimeBens: string; endereco: Endereco };

export type ChaveCampo = `titular.${keyof Pessoa}` | `conjuge.${keyof Pessoa}` | `endereco.${keyof Endereco}` | 'regimeBens';

export type TipoDocumento = 'foto_titular' | 'residencia' | 'renda_titular' | 'foto_conjuge' | 'casamento' | 'renda_conjuge';

export type InicioFicha = Pick<Pessoa, 'nome' | 'whatsapp' | 'email' | 'profissao' | 'nacionalidade'> & {
  /** Só quando a equipe usou um cadastro anterior com autorização. O servidor já limpou cada valor. */
  cadastroAnterior?: true;
  cpf?: string; rg?: string; estadoCivil?: string;
  endereco?: Partial<Endereco>;
  conjuge?: Partial<Pick<Pessoa, 'nome' | 'cpf' | 'rg' | 'profissao' | 'nacionalidade' | 'whatsapp' | 'email'>>;
};

const texto = (v: unknown) => (typeof v === 'string' ? v : '');

export function fichaInicial(inicio?: InicioFicha) {
  const f = fichaVazia();
  if (!inicio) return f;
  for (const chave of ['nome', 'whatsapp', 'email', 'profissao', 'nacionalidade'] as const) {
    if (typeof inicio[chave] === 'string') f.titular[chave] = inicio[chave];
  }
  if (inicio.cadastroAnterior !== true) return f;
  f.titular.cpf = mascararCpf(texto(inicio.cpf));
  f.titular.rg = texto(inicio.rg);
  const estado = ESTADOS_CIVIS.find(e => e.valor === inicio.estadoCivil);
  if (estado) f.estadoCivil = estado.valor;
  for (const chave of Object.keys(f.endereco) as (keyof Endereco)[]) f.endereco[chave] = texto(inicio.endereco?.[chave]);
  if (temConjuge(f.estadoCivil)) {
    for (const chave of ['nome', 'rg', 'profissao', 'nacionalidade', 'whatsapp', 'email'] as const) f.conjuge[chave] = texto(inicio.conjuge?.[chave]);
    f.conjuge.cpf = mascararCpf(texto(inicio.conjuge?.cpf));
  }
  return f;
}

export type DadosConvite = {
  /** Código opaco da venda, para o rascunho da ficha do Areias não misturar pessoas. */
  rascunho?: string;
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
