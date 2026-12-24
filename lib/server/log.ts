/**
 * Registro de erros sem dados pessoais. Nunca grava a mensagem original da exceção (pode trazer
 * nome, telefone, e-mail, documento ou token) e não depende de expressões regulares para limpar
 * texto: registra só um contexto da lista fechada abaixo, um código validado e um identificador
 * de diagnóstico, que a resposta da API também devolve para cruzar com o log.
 */
import { randomBytes } from 'node:crypto';

export const CONTEXTOS = [
  'auth configuracao', 'auth limitador', 'auth zerar contador',
  'convite limitador', 'convite abrir',
  'empreendimentos lancamentos', 'empreendimentos unidades',
  'vendas unidades', 'vendas listar', 'vendas criar', 'vendas criar sem retorno', 'vendas consultar envio',
  'vendas novo link', 'vendas cancelar link',
  'ajuda limitador', 'ajuda ia', 'aviso ficha', 'iris limitador', 'iris consulta',
  'assinatura envio', 'assinatura retorno', 'assinatura aprovar',
  'rota' | 'assinatura aviso' | 'clicksign',
] as const;
export type Contexto = (typeof CONTEXTOS)[number];

/** SQLSTATE (5 caracteres), código do PostgREST (PGRST000) ou nada. Qualquer outra coisa vira "outro". */
export const codigoSeguro = (erro: unknown): string => {
  const c = (erro as any)?.code;
  if (c === undefined || c === null || c === '') return 'sem_codigo';
  const s = String(c);
  return /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(s) ? s : 'outro';
};

export const novoDiagnostico = () => randomBytes(6).toString('hex');

/** Registra e devolve o identificador de diagnóstico. */
export const logErro = (contexto: Contexto, erro?: unknown): string => {
  const diagnostico = novoDiagnostico();
  const ctx: string = (CONTEXTOS as readonly string[]).includes(contexto) ? contexto : 'outro';
  console.error(JSON.stringify({ ctx, codigo: erro === undefined ? 'sem_erro' : codigoSeguro(erro), diagnostico }));
  return diagnostico;
};
