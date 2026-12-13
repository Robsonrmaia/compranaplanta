import { inspecionarDocumento } from './inspecao.js';
// Serviço interno sem rota pública. A inspeção completa é obrigatória, inclusive em homologação.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { conferirAnexos, MAX_POR_ITEM } from '../documentos/triagem.js';
import { cpfValido, soDigitos } from '../shared/cpf.js';
import { ESTADOS_CIVIS, fichaVazia, temConjuge, type Ficha } from '../../src/convite/tipos.js';
import { BUCKET_DOCUMENTOS } from './eliminacao.js';
import { hashConvite, codigoValido, tokenComFormatoValido } from './convites.js';
import { ehUuid, nomeCliente, whatsappBr } from './vendas.js';

const tipos = ['rg','cnh','cpf','comprovante_residencia','certidao_estado_civil','comprovante_renda'] as const;
export type Anexo = { pessoa: 'comprador' | 'conjuge'; tipo: typeof tipos[number]; arquivo: Blob };
type Entrada = { token: string; codigo: string; confirmado: boolean; ficha: Ficha; anexos: Anexo[] };
type Inspecionar = (arquivo: Blob) => Promise<'limpo' | 'recusado' | 'indisponivel'>;
type Resultado = 'recebido' | 'invalido' | 'indisponivel' | 'pendente' | 'recusado';

function estrutura(dado: unknown, modelo: object): boolean {
  if (!dado || typeof dado !== 'object' || Object.getPrototypeOf(dado) !== Object.prototype
    || Object.keys(dado).length !== Object.keys(modelo).length) return false;
  return Object.entries(modelo).every(([k, v]) => {
    const campo = (dado as Record<string, unknown>)[k];
    return Object.hasOwn(dado, k) && (typeof v === 'string'
      ? typeof campo === 'string' && campo.length <= 160 && !/[<>\x00-\x1f\x7f]/.test(campo)
      : estrutura(campo, v));
  });
}

export function validarFicha(f: Ficha) {
  if (!estrutura(f, fichaVazia()) || !ESTADOS_CIVIS.some(e => e.valor === f.estadoCivil)) return null;
  const casal = temConjuge(f.estadoCivil);
  for (const p of casal ? [f.titular, f.conjuge] : [f.titular]) {
    if (!nomeCliente(p.nome)?.includes(' ') || !/^[0-9.-]+$/.test(p.cpf) || !cpfValido(p.cpf)
      || (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email))
      || (p.whatsapp && (!/^[+()\d .-]+$/.test(p.whatsapp) || !whatsappBr(p.whatsapp)))) return null;
    if (p.nascimento && (!/^\d{4}-\d{2}-\d{2}$/.test(p.nascimento) || p.nascimento < '1900-01-01'
      || !(Date.parse(p.nascimento) <= Date.now()) || !new Date(p.nascimento).toISOString().startsWith(p.nascimento))) return null;
  }
  if (casal && soDigitos(f.titular.cpf) === soDigitos(f.conjuge.cpf)) return null;
  return { ...f, conjuge: casal ? f.conjuge : fichaVazia().conjuge, regimeBens: f.estadoCivil === 'casado' ? f.regimeBens : '' };
}

async function loteValido(anexos: Anexo[], f: Ficha) {
  if (!Array.isArray(anexos) || !anexos.length || anexos.length > 36) return false;
  const grupos = new Map<string, Blob[]>();
  let bytes = 0;
  for (const a of anexos) {
    if (!a || !(a.arquivo instanceof Blob) || !tipos.includes(a.tipo)
      || !['comprador','conjuge'].includes(a.pessoa) || (a.pessoa === 'conjuge' && !temConjuge(f.estadoCivil))) return false;
    bytes += a.arquivo.size;
    const grupo = a.pessoa + ':' + (['rg','cnh'].includes(a.tipo) ? 'foto' : a.tipo);
    const lista = grupos.get(grupo) ?? [];
    lista.push(a.arquivo);
    if (lista.length > MAX_POR_ITEM || bytes > 48 * 1024 ** 2) return false;
    grupos.set(grupo, lista);
  }
  if (!grupos.has('comprador:foto') || !grupos.has('comprador:comprovante_residencia')
    || (temConjuge(f.estadoCivil) && !grupos.has('conjuge:foto'))
    || (f.estadoCivil === 'casado' && !anexos.some(a => a.tipo === 'certidao_estado_civil'))) return false;
  for (const grupo of grupos.values()) if (await conferirAnexos(grupo)) return false;
  return true;
}

export async function receber(db: SupabaseClient, entrada: Entrada, inspecionar: Inspecionar = inspecionarDocumento): Promise<Resultado> {
  const { token, codigo, confirmado, anexos } = entrada;
  if (!tokenComFormatoValido(token) || !codigoValido(codigo) || confirmado !== true) return 'invalido';
  const ficha = validarFicha(entrada.ficha);
  if (!ficha || !await loteValido(anexos, ficha)) return 'invalido';
  const p_hash = hashConvite(token, codigo);
  const p_chave = randomUUID();
  const p_itens = anexos.map(({ pessoa, tipo, arquivo }) => ({ pessoa, tipo, mime: arquivo.type, tamanho: arquivo.size }));
  try {
    const { data, error } = await db.rpc('compra_reservar_envio', { p_hash, p_chave, p_itens });
    if (error) return 'pendente';
    if (data === null) return 'indisponivel';
    const venda = data.venda;
    if (!ehUuid(venda) || !Array.isArray(data.itens) || data.itens.length !== anexos.length) return 'pendente';
    const caminhos: string[] = data.itens.map((i: { caminho: string }) => i.caminho);
    if (new Set(caminhos).size !== caminhos.length || caminhos.some(c => typeof c !== 'string'
      || !c.startsWith(venda + '/') || !ehUuid(c.slice(37,73)) || !/^\.(jpg|png|pdf|webp|heic)$/.test(c.slice(73)))) return 'pendente';

    const resolver = async (p_acao: string) => {
      const r = await db.rpc('compra_resolver_envio', { p_venda: venda, p_chave, p_acao, p_hash,
        p_ficha: p_acao === 'confirmar' ? ficha : null });
      if (r.error) throw new Error('Resultado incerto');
      return r.data;
    };
    const gravados: string[] = [];
    const storage = db.storage.from(BUCKET_DOCUMENTOS);
    async function cancelar(motivo: Resultado): Promise<Resultado> {
      const estado = await resolver('cancelar');
      if (estado === 'recebido') return 'recebido';
      if (estado !== 'limpar') return 'pendente';
      if (gravados.length && (await storage.remove(gravados)).error) return 'pendente';
      return await resolver('liberar') === 'liberado' ? motivo : 'pendente';
    }
    for (const { arquivo } of anexos) {
      const laudo = await inspecionar(arquivo).catch(() => 'indisponivel');
      if (laudo !== 'limpo') return await cancelar(laudo === 'recusado' ? 'recusado' : 'indisponivel');
    }
    for (const [i, { arquivo }] of anexos.entries()) {
      // Se a resposta do Storage se perder, o objeto ainda pode chegar. Manter a reserva para conciliação.
      const r = await storage.upload(caminhos[i], await arquivo.arrayBuffer(), { contentType: arquivo.type, upsert: false });
      if (r.error || r.data?.path !== caminhos[i]) return 'pendente';
      gravados.push(caminhos[i]);
    }
    const estado = await resolver('confirmar').catch(() => null);
    if (estado === 'recebido') return 'recebido';
    // A segunda RPC distingue perda de resposta após commit de recusa definitiva.
    return await cancelar('indisponivel');
  } catch { return 'pendente'; }
}
