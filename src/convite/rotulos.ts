import type { ChaveCampo, Endereco, Pessoa, TipoDocumento } from './tipos';

export const ROTULO_PESSOA: Record<keyof Pessoa, string> = {
  nome: 'Nome completo', cpf: 'CPF', rg: 'RG', orgaoEmissor: 'Órgão emissor', nascimento: 'Data de nascimento',
  nacionalidade: 'Nacionalidade', profissao: 'Profissão', renda: 'Renda mensal (R$)', email: 'E-mail', whatsapp: 'WhatsApp',
};
export const ROTULO_ENDERECO: Record<keyof Endereco, string> = {
  cep: 'CEP', logradouro: 'Rua / Avenida', numero: 'Número', complemento: 'Complemento', bairro: 'Bairro', cidade: 'Cidade', uf: 'UF',
};

export function rotuloCampo(chave: ChaveCampo): string {
  if (chave === 'regimeBens') return 'Regime de bens';
  const [grupo, campo] = chave.split('.');
  if (grupo === 'endereco') return ROTULO_ENDERECO[campo as keyof Endereco];
  return ROTULO_PESSOA[campo as keyof Pessoa];
}

export type DefinicaoDocumento = { tipo: TipoDocumento; titulo: string; dica: string; obrigatorio: boolean; dono: 'titular' | 'conjuge' };

export function documentosNecessarios(estadoCivil: string, nomeConjuge: string): DefinicaoDocumento[] {
  const lista: DefinicaoDocumento[] = [
    { tipo: 'foto_titular', titulo: 'Documento com foto', dica: 'RG ou CNH, frente e verso. Uma foto do celular serve.', obrigatorio: true, dono: 'titular' },
    { tipo: 'residencia', titulo: 'Comprovante de residência', dica: 'Conta de luz, água, internet ou telefone dos últimos 3 meses.', obrigatorio: true, dono: 'titular' },
    { tipo: 'renda_titular', titulo: 'Comprovante de renda', dica: 'Últimos 3 contracheques ou extratos. Use somente se precisar comprovar renda.', obrigatorio: false, dono: 'titular' },
  ];
  if (estadoCivil === 'casado' || estadoCivil === 'uniao_estavel') {
    const quem = nomeConjuge.trim().split(/\s+/)[0] || 'cônjuge';
    lista.push(
      { tipo: 'foto_conjuge', titulo: `Documento com foto de ${quem}`, dica: 'RG ou CNH, frente e verso.', obrigatorio: true, dono: 'conjuge' },
      estadoCivil === 'casado'
        ? { tipo: 'casamento', titulo: 'Certidão de casamento', dica: 'Se houver pacto antenupcial, guarde-o junto.', obrigatorio: true, dono: 'conjuge' }
        : { tipo: 'casamento', titulo: 'Declaração de união estável', dica: 'Separe a escritura ou declaração, se houver.', obrigatorio: false, dono: 'conjuge' },
      { tipo: 'renda_conjuge', titulo: `Comprovante de renda de ${quem}`, dica: 'Só se a renda for somar na compra.', obrigatorio: false, dono: 'conjuge' },
    );
  }
  return lista;
}
