/**
 * Empreendimentos vêm da Central de Lançamentos (tabelas lancamentos e lancamento_unidades,
 * no mesmo projeto Supabase do CRM). Este app só LÊ essas tabelas.
 */
export type Empreendimento = {
  id: string;
  slug: string;
  status: string;
  nome: string;
  construtora: string;
  cidade: string;
  bairro: string;
  fase: string;
  previsaoEntrega: string;
  /** null quando a tabela de unidades não pôde ser lida (diferente de zero unidades). */
  unidades: number | null;
  unidadesDisponiveis: number | null;
};

const texto = (v: unknown, max = 160) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export const normalizarEmpreendimento = (linha: any, unidades: { disponivel: boolean | null }[] | null = []): Empreendimento => {
  const ficha = linha?.ficha && typeof linha.ficha === 'object' ? linha.ficha : {};
  return {
    id: String(linha?.id || ''),
    slug: texto(linha?.slug, 120),
    status: texto(linha?.status, 40),
    nome: texto(ficha.nome) || texto(linha?.slug, 120),
    construtora: texto(ficha.construtora),
    cidade: texto(ficha.cidade, 80),
    bairro: texto(ficha.bairro, 80),
    fase: texto(ficha.fase, 60),
    previsaoEntrega: texto(ficha.previsaoEntrega, 60),
    unidades: unidades ? unidades.length : null,
    unidadesDisponiveis: unidades ? unidades.filter((u) => u.disponivel !== false).length : null,
  };
};

export const ordenarEmpreendimentos = (lista: Empreendimento[]) => [...lista].sort((a, b) => {
  const pa = a.status === 'publicado' ? 0 : 1;
  const pb = b.status === 'publicado' ? 0 : 1;
  return pa - pb || a.nome.localeCompare(b.nome, 'pt-BR');
});
