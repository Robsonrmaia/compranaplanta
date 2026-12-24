// Conferência de coerência da proposta do Areias do Sul, depois dos dados obrigatórios.
// Só regras objetivas (dígitos do CPF, datas, contradições claras). A mesma lista está na ficha
// pública (public/areias-do-sul.html), que avisa antes do envio; o servidor confere de novo.
// Mude as duas juntas.
import { cpfValido, soDigitos } from '../shared/cpf.js';
import { celularValido } from '../shared/celular.js';
import { casalAreias, temSegundo } from './areias-obrigatorios.js';

export type Ponto = { campo: string; texto: string };

const DINHEIRO = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/;
const txt = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const preenchido = (v: unknown) => txt(v) !== '';

/** Data AAAA-MM-DD válida, em UTC. null se não for uma data real. */
export function dataReal(v: unknown): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(txt(v));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

/** Idade completa na data de referência. */
export function idade(nascimento: Date, em: Date): number {
  let a = em.getUTCFullYear() - nascimento.getUTCFullYear();
  if (em.getUTCMonth() < nascimento.getUTCMonth() ||
      (em.getUTCMonth() === nascimento.getUTCMonth() && em.getUTCDate() < nascimento.getUTCDate())) a--;
  return a;
}

const nomeNormal = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const LINHAS = ['Ato', '30 dias', '60 dias', '90 dias', '120 dias', 'Mensal 1', 'Mensal 2', 'Semestral', 'Anual', 'Única', 'Móvel', 'Financiamento'];

/**
 * Pontos a corrigir antes do envio. Vazia = coerente.
 * `referencia` é a data usada para idade e vencimentos quando a proposta não traz data (padrão: hoje).
 */
export function conferenciaAreias(f: Record<string, unknown>, referencia: Date = new Date()): Ponto[] {
  const p: Ponto[] = [];
  const add = (campo: string, texto: string) => p.push({ campo, texto });
  const pessoas: [string, string][] = [['titular', '1º proponente'], ...(temSegundo(f) ? [['conjuge', '2º proponente'] as [string, string]] : [])];
  const dataProposta = dataReal(f.data);
  // Dia na Bahia (UTC-3): uma ficha enviada às 22h ainda é do mesmo dia.
  const local = new Date(referencia.getTime() - 3 * 3600_000);
  const hoje = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  const base = dataProposta ?? hoje;
  if (preenchido(f.data) && (!dataProposta || Math.abs(dataProposta.getTime() - hoje.getTime()) > 366 * 86400_000)) add('data', 'Data da proposta: confira o ano');

  for (const [pre, rot] of pessoas) {
    const nome = txt(f[pre + '.nome']);
    if (nome && nome.split(/\s+/).length < 2) add(pre + '.nome', rot + ': escreva o nome completo, com sobrenome, como no documento');
    const cpf = txt(f[pre + '.cpf']);
    if (cpf && !cpfValido(cpf)) add(pre + '.cpf', rot + ': CPF inválido, confira os dígitos');
    const nasc = f[pre + '.nascimento'];
    if (preenchido(nasc)) {
      const d = dataReal(nasc);
      if (!d) add(pre + '.nascimento', rot + ': data de nascimento inválida');
      else {
        const anos = idade(d, base);
        if (anos < 18) add(pre + '.nascimento', rot + ': a data de nascimento indica menos de 18 anos');
        else if (anos > 110) add(pre + '.nascimento', rot + ': confira o ano de nascimento');
      }
    }
    const cel = txt(f[pre + '.whatsapp']);
    if (cel && !celularValido(cel)) add(pre + '.whatsapp', rot + ': celular com DDD e 9 na frente, por exemplo (73) 98888-0001');
    const email = txt(f[pre + '.email']);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) add(pre + '.email', rot + ': e-mail inválido');
    const cep = txt(f[pre + '.cep']);
    if (cep && soDigitos(cep).length !== 8) add(pre + '.cep', rot + ': CEP deve ter 8 dígitos');
    const renda = txt(f[pre + '.renda']).replace(/^R\$\s*/i, '');
    if (renda && (!DINHEIRO.test(renda) || Number(renda.replaceAll('.', '').replace(',', '.')) <= 0)) add(pre + '.renda', rot + ': renda mensal em reais, por exemplo 5.000,00');
  }

  const c1 = soDigitos(txt(f['titular.cpf'])), c2 = soDigitos(txt(f['conjuge.cpf']));
  if (c1 && c1 === c2) add('conjuge.cpf', '2º proponente: o CPF é igual ao do 1º proponente');
  const n1 = nomeNormal(txt(f['titular.nome'])), n2 = nomeNormal(txt(f['conjuge.nome']));
  if (n1 && n1 === n2) add('conjuge.nome', '2º proponente: o nome é igual ao do 1º proponente');
  if (preenchido(f['titular.regime']) && !casalAreias(f['titular.estado'])) {
    add('titular.regime', '1º proponente: regime de comunhão marcado, mas o estado civil não é casado(a) nem união estável');
  }

  let anterior: Date | null = null, anteriorLinha = '';
  for (let i = 0; i < 12; i++) {
    const bruto = f['r' + i + 'c4'];
    if (!preenchido(bruto)) continue;
    const d = dataReal(bruto);
    if (!d) { add('r' + i + 'c4', 'Parcelas: data do 1º vencimento inválida em ' + LINHAS[i]); continue; }
    if (d < base) add('r' + i + 'c4', 'Parcelas: o 1º vencimento de ' + LINHAS[i] + ' é anterior à data da proposta');
    if (i <= 4 && anterior && d < anterior) add('r' + i + 'c4', 'Parcelas: o vencimento de ' + LINHAS[i] + ' vem antes do de ' + anteriorLinha);
    if (i <= 4) { anterior = d; anteriorLinha = LINHAS[i]; }
  }
  return p;
}
