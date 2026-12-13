import { getServerSupabase } from './supabase.js';
import { nomeCliente, whatsappBr } from './vendas.js';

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

export function filtroBusca(entrada: unknown) {
  const termo = seguro(entrada, 80).replace(/\s+/g, ' ');
  if (/^[+()\d .-]+$/.test(termo)) {
    const numero = whatsappBr(termo);
    if (!numero) return null;
    return { numero, padrao: '%' + numero.slice(2).split('').join('%') + '%' };
  }
  if (!/^[\p{L} .'-]+$/u.test(termo) || termo.replace(/[^\p{L}]/gu, '').length < 3) return null;
  return { numero: null, padrao: '%' + termo + '%' };
}

export async function buscarCadastros(filtro: NonNullable<ReturnType<typeof filtroBusca>>) {
  const db = getServerSupabase();
  // Projetar as folhas necessárias no PostgREST. Não carregar o JSON completo dos formulários.
  const f = 'content->formData->>';
  const [leads, fichas] = await Promise.all([
    db.from('leads').select('name,phone,email,created_at')
      .ilike(filtro.numero ? 'phone' : 'name', filtro.padrao).order('created_at', { ascending: false }).limit(12),
    db.from('applications').select('created_at,origem:content->>formType,tipo:content->formData->>personType,name:content->formData->>fullName,phone:content->formData->>phone,email:content->formData->>email,profissao:content->formData->>profession,nacionalidade:content->formData->>nationality')
      .in('content->>formType', tipos).ilike(f + (filtro.numero ? 'phone' : 'fullName'), filtro.padrao)
      .order('created_at', { ascending: false }).limit(12),
  ]);
  if (leads.error || fichas.error) throw new Error('Consulta indisponível');
  const selecionar = (lista: any[], crm: boolean) => lista.flatMap(d => {
    if (!crm && (!tipos.includes(d.origem) || (d.tipo && d.tipo !== 'PF'))) return [];
    const nome = nomeCliente(d.name);
    const whatsapp = whatsappBr(d.phone) || '';
    if (!nome || (filtro.numero && whatsapp !== filtro.numero)) return [];
    return [{ nome, whatsapp, origem: crm ? 'CRM' : d.origem, data: d.created_at, ...complementos(d) }];
  });
  return [...selecionar(fichas.data ?? [], false), ...selecionar(leads.data ?? [], true)];
}

// Só após a RPC validar código e convite. Repete a verificação de vínculo e estado
// na própria consulta. Nunca consulta o CRM nem devolve todo o JSON ao comprador.
export async function lerInicio(hash: string) {
  const { data, error } = await getServerSupabase().from('compra_vendas')
    .select('cliente_nome,cliente_whatsapp,inicio:dados->inicio,compra_convites!inner(id)')
    .eq('compra_convites.token_hash', hash).is('compra_convites.revogado_em', null)
    .gt('compra_convites.expira_em', new Date().toISOString()).eq('status', 'aguardando_cliente')
    .is('eliminacao_iniciada_em', null).is('dados_removidos_em', null).maybeSingle();
  if (error || !data?.inicio || typeof data.inicio !== 'object' || Array.isArray(data.inicio) || data.inicio.versao !== 1) return undefined;
  return { nome: nomeCliente(data.cliente_nome) || '', whatsapp: whatsappBr(data.cliente_whatsapp) || '', ...complementos(data.inicio) };
}
