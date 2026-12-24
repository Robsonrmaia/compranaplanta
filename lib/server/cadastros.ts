import { createHmac } from 'node:crypto';
import { getServerSupabase } from './supabase.js';
import { nomeCliente, whatsappBr } from './vendas.js';
import { cpfValido, soDigitos } from '../shared/cpf.js';

const tipos = ['LOCADOR', 'LOCATARIO', 'COMPRADOR'];
const seguro = (valor: unknown, limite: number) =>
  typeof valor === 'string' && valor.length <= limite && !/[<>\x00-\x1f]/.test(valor) ? valor.trim() : '';

export function complementos(d: any) {
  const email = seguro(d?.email, 200);
  return {
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    profissao: seguro(d?.profissao, 100),
    nacionalidade: seguro(d?.nacionalidade, 60),
  };
}

// CPF: formatado (000.000.000-00), com a palavra "CPF" na frente, ou 11 dígitos que não parecem
// celular (DDD + 9). Celulares com 11 dígitos continuam sendo buscados como telefone.
export function cpfDaBusca(termo: string) {
  const semPrefixo = termo.replace(/^cpf[:\s]*/i, '');
  const d = soDigitos(semPrefixo);
  const formatado = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(semPrefixo.trim());
  const explicito = semPrefixo !== termo;
  if (d.length !== 11 || !cpfValido(d) || !/^[\d .-]+$/.test(semPrefixo)) return null;
  if (formatado || explicito || d[2] !== '9') return d;
  return null;
}

export function filtroBusca(entrada: unknown) {
  const termo = seguro(entrada, 80).replace(/\s+/g, ' ');
  const cpf = cpfDaBusca(termo);
  if (cpf) return { numero: null, cpf, padrao: '%' + cpf.split('').join('%') + '%' };
  if (/^[+()\d .-]+$/.test(termo)) {
    const numero = whatsappBr(termo);
    if (!numero) return null;
    return { numero, cpf: null, padrao: '%' + numero.slice(2).split('').join('%') + '%' };
  }
  if (!/^[\p{L} .'-]+$/u.test(termo) || termo.replace(/[^\p{L}]/gu, '').length < 3) return null;
  return { numero: null, cpf: null, padrao: '%' + termo + '%' };
}

// Dados da ficha de compra que um cadastro anterior (locador, locatário ou comprador PF) pode trazer.
// Só vão para a venda com a autorização registrada pela equipe, e o comprador confere tudo no convite.
export type Extras = {
  cpf: string; rg: string; estadoCivil: string;
  endereco: { cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };
  conjuge: { nome: string; cpf: string; rg: string; profissao: string; nacionalidade: string; whatsapp: string; email: string };
};

const ESTADOS: [RegExp, string][] = [
  [/^solte/, 'solteiro'], [/^casad/, 'casado'], [/^uniao/, 'uniao_estavel'], [/^divorc/, 'divorciado'], [/^viuv/, 'viuvo'],
];
const semAcento = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
function estadoCivil(v: unknown) {
  const t = semAcento(seguro(v, 40));
  if (['solteiro', 'casado', 'uniao_estavel', 'divorciado', 'viuvo'].includes(t)) return t;
  return ESTADOS.find(([re]) => re.test(t))?.[1] ?? '';
}
const cpfOk = (v: unknown) => { const d = soDigitos(seguro(v, 20)); return cpfValido(d) ? d : ''; };
const rgOk = (v: unknown) => { const t = seguro(v, 30); return /^[\p{L}\d .\/-]{3,30}$/u.test(t) ? t : ''; };
const cepOk = (v: unknown) => { const d = soDigitos(seguro(v, 12)); return d.length === 8 ? d.slice(0, 5) + '-' + d.slice(5) : ''; };
const ufOk = (v: unknown) => { const t = seguro(v, 2).toUpperCase(); return /^[A-Z]{2}$/.test(t) ? t : ''; };
const emailOk = (v: unknown) => complementos({ email: v }).email;

/** Limpa os extras vindos de um cadastro ou guardados na venda. Nada fora desta lista passa. */
export function limparExtras(d: any): Extras {
  const e = d?.endereco ?? {}, c = d?.conjuge ?? {};
  const conjugeCpf = cpfOk(c.cpf);
  return {
    cpf: cpfOk(d?.cpf), rg: rgOk(d?.rg), estadoCivil: estadoCivil(d?.estadoCivil),
    endereco: {
      cep: cepOk(e.cep), logradouro: seguro(e.logradouro, 160), numero: seguro(e.numero, 20), complemento: seguro(e.complemento, 80),
      bairro: seguro(e.bairro, 80), cidade: seguro(e.cidade, 80), uf: ufOk(e.uf),
    },
    conjuge: {
      nome: nomeCliente(c.nome) || '', cpf: conjugeCpf && conjugeCpf !== cpfOk(d?.cpf) ? conjugeCpf : '', rg: rgOk(c.rg),
      profissao: seguro(c.profissao, 100), nacionalidade: seguro(c.nacionalidade, 60),
      whatsapp: whatsappBr(c.whatsapp) || '', email: emailOk(c.email),
    },
  };
}

/** Lista curta do que o cadastro traz, para a equipe conferir sem ver os números. */
export function resumoExtras(x: Extras) {
  return [
    x.cpf && 'CPF final ' + x.cpf.slice(-2), x.rg && 'RG', x.estadoCivil && 'estado civil',
    Object.values(x.endereco).some(Boolean) && 'endereço', x.conjuge.nome && 'cônjuge',
  ].filter((v): v is string => Boolean(v));
}

const temExtras = (x: Extras) => resumoExtras(x).length > 0;

function extrasDoFormulario(d: any): Extras {
  // Locador usa personal*, locatário usa current*. Endereço antigo em um só texto vai para o logradouro.
  const rua = d.rua ?? d.ruaAtual, textoUnico = d.endereco ?? d.enderecoAtual;
  return limparExtras({
    cpf: d.cpf, rg: d.rg, estadoCivil: d.estado,
    endereco: rua ? {
      logradouro: rua, numero: d.numero ?? d.numeroAtual, complemento: d.complemento ?? d.complementoAtual,
      bairro: d.bairro ?? d.bairroAtual, cidade: d.cidade ?? d.cidadeAtual, uf: d.uf ?? d.ufAtual, cep: d.cep ?? d.cepAtual,
    } : { logradouro: textoUnico },
    conjuge: { nome: d.conjNome, cpf: d.conjCpf, rg: d.conjRg, profissao: d.conjProfissao, nacionalidade: d.conjNacionalidade,
      whatsapp: d.conjTelefone, email: d.conjEmail },
  });
}

export async function buscarCadastros(filtro: NonNullable<ReturnType<typeof filtroBusca>>) {
  const db = getServerSupabase();
  // Projetar as folhas necessárias no PostgREST. Não carregar o JSON completo dos formulários.
  const f = 'content->formData->>';
  const campos: Record<string, string> = {
    origem: 'content->>formType', tipo: 'personType', name: 'fullName', phone: 'phone', email: 'email', profissao: 'profession',
    nacionalidade: 'nationality', cpf: 'cpf', rg: 'rg', estado: 'maritalStatus',
    rua: 'personalStreet', numero: 'personalNumber', complemento: 'personalComplement', bairro: 'personalNeighborhood',
    cidade: 'personalCity', uf: 'personalState', cep: 'personalZip', endereco: 'personalAddress',
    ruaAtual: 'currentStreet', numeroAtual: 'currentNumber', complementoAtual: 'currentComplement', bairroAtual: 'currentNeighborhood',
    cidadeAtual: 'currentCity', ufAtual: 'currentState', cepAtual: 'currentZip', enderecoAtual: 'currentAddress',
    conjNome: 'spouseName', conjCpf: 'spouseCpf', conjRg: 'spouseRg', conjProfissao: 'spouseProfession',
    conjNacionalidade: 'spouseNationality', conjTelefone: 'spousePhone', conjEmail: 'spouseEmail',
  };
  const projecao = ['created_at', ...Object.entries(campos).map(([a, c]) => a + ':' + (c.startsWith('content->') ? c : f + c))].join(',');
  const coluna = filtro.cpf ? 'cpf' : filtro.numero ? 'phone' : 'fullName';
  const [leads, fichas] = await Promise.all([
    // O CRM não guarda CPF: a busca por CPF só olha as fichas de cadastro.
    filtro.cpf ? Promise.resolve({ data: [], error: null }) :
      db.from('leads').select('name,phone,email,created_at')
        .ilike(filtro.numero ? 'phone' : 'name', filtro.padrao).order('created_at', { ascending: false }).limit(12),
    db.from('applications').select(projecao)
      .in('content->>formType', tipos).ilike(f + coluna, filtro.padrao)
      .order('created_at', { ascending: false }).limit(12),
  ]);
  if (leads.error || fichas.error) throw new Error('Consulta indisponível');
  const selecionar = (lista: any[], crm: boolean) => lista.flatMap(d => {
    if (!crm && (!tipos.includes(d.origem) || (d.tipo && d.tipo !== 'PF'))) return [];
    const nome = nomeCliente(d.name);
    const whatsapp = whatsappBr(d.phone) || '';
    if (!nome || (filtro.numero && whatsapp !== filtro.numero)) return [];
    const extras = crm ? undefined : extrasDoFormulario(d);
    if (filtro.cpf && extras?.cpf !== filtro.cpf) return [];
    return [{ nome, whatsapp, origem: crm ? 'CRM' : d.origem, data: d.created_at, ...complementos(d),
      ...(extras && temExtras(extras) && { extras }) }];
  });
  return [...selecionar(fichas.data ?? [], false), ...selecionar(leads.data ?? [], true)];
}

export type Cadastro = Awaited<ReturnType<typeof buscarCadastros>>[number];

/** Referência estável de um resultado: a seleção e a venda conferem que é o mesmo cadastro. */
export function referenciaCadastro(r: Cadastro) {
  return createHmac('sha256', process.env.COMPRA_SESSION_SECRET!).update('cadastro:v1|' + JSON.stringify(r)).digest('hex');
}

/** Refaz a busca no servidor e devolve o cadastro escolhido, ou null se mudou ou sumiu. */
export async function cadastroPorReferencia(termo: unknown, referencia: unknown) {
  const filtro = filtroBusca(termo);
  if (!filtro || typeof referencia !== 'string' || !/^[a-f0-9]{64}$/.test(referencia)) return null;
  return (await buscarCadastros(filtro)).find(r => referenciaCadastro(r) === referencia) ?? null;
}

export const mesmoNome = (a: string, b: string) => semAcento(a).replace(/\s+/g, ' ') === semAcento(b).replace(/\s+/g, ' ');

// Só após a RPC validar código e convite. Repete a verificação de vínculo e estado
// na própria consulta. Nunca consulta o CRM nem devolve todo o JSON ao comprador.
export async function lerInicio(hash: string) {
  return (await lerConvite(hash)).inicio;
}

/** Início da ficha e um código opaco da venda: o rascunho do navegador é dela, mesmo que o link seja trocado. */
export async function lerConvite(hash: string) {
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .select('id,cliente_nome,cliente_whatsapp,inicio:dados->inicio,compra_convites!inner(id)')
    .eq('compra_convites.token_hash', hash).is('compra_convites.revogado_em', null)
    .gt('compra_convites.expira_em', new Date().toISOString()).eq('status', 'aguardando_cliente')
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).maybeSingle();
  const segredo = process.env.COMPRA_CONVITE_SECRET?.trim();
  const rascunho = !error && data?.id && segredo ? createHmac('sha256', segredo).update('rascunho|' + data.id).digest('hex').slice(0, 32) : undefined;
  const inicio = data?.inicio;
  if (error || !inicio || typeof inicio !== 'object' || Array.isArray(inicio) || (inicio.versao !== 1 && inicio.versao !== 2)) return { rascunho };
  const base = { nome: nomeCliente(data.cliente_nome) || '', whatsapp: whatsappBr(data.cliente_whatsapp) || '', ...complementos(inicio) };
  // Versão 2: dados de um cadastro anterior, guardados com a autorização registrada pela equipe.
  if (inicio.versao !== 2 || !inicio.cadastro || typeof inicio.cadastro !== 'object') return { rascunho, inicio: base };
  const x = limparExtras(inicio.cadastro);
  return { rascunho, inicio: temExtras(x) ? { ...base, ...x, cadastroAnterior: true as const } : base };
}
