/**
 * Registro de erros sem dados pessoais. Mensagens do Postgres/PostgREST podem trazer valores
 * entre aspas ("invalid input syntax ... \"Maria\""), números de telefone ou tokens: tudo isso sai.
 */
export const mensagemSegura = (erro: any): string => {
  const codigo = String(erro?.code || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 12);
  const msg = String(erro?.message || 'erro')
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '"…"')
    .replace(/\([^)]*\)=\([^)]*\)/g, '(…)=(…)')
    .replace(/[A-Za-z0-9+/_=-]{24,}/g, '…')
    .replace(/\d{4,}/g, '#')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 200);
  return codigo ? `${codigo} ${msg}` : msg;
};

export const logErro = (contexto: string, erro?: any) => {
  console.error(`[${contexto}]`, erro === undefined ? '' : mensagemSegura(erro));
};
