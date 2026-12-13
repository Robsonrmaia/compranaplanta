/**
 * Vitrine pública da tela do cliente: só empreendimentos publicados e só imagens que já são públicas
 * no bucket "lancamentos" do próprio Supabase. Nenhum dado de cliente passa por aqui.
 */
export type Slide = { slug: string; nome: string; local: string; imagem: string };

const PREFIXO = '/storage/v1/object/public/lancamentos/';

export function imagemPermitida(url: unknown, supabaseUrl: string): string | null {
  if (typeof url !== 'string' || !url) return null;
  let alvo: URL;
  let base: URL;
  try {
    alvo = new URL(url);
    base = new URL(supabaseUrl);
  } catch {
    return null;
  }
  if (alvo.protocol !== 'https:' || alvo.host !== base.host) return null;
  if (!alvo.pathname.startsWith(PREFIXO) || alvo.pathname.includes('..')) return null;
  return `${alvo.origin}${alvo.pathname}`;
}

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function slidesDoLancamento(linha: { slug?: unknown; ficha?: any }, supabaseUrl: string, max = 2): Slide[] {
  const ficha = linha?.ficha && typeof linha.ficha === 'object' ? linha.ficha : {};
  const nome = texto(ficha.nome) || texto(linha.slug);
  const slug = texto(linha.slug);
  if (!nome || !slug) return [];
  const local = [texto(ficha.bairro), texto(ficha.cidade)].filter(Boolean).join(' · ');
  const candidatas = [ficha.heroImagem?.url, ...(Array.isArray(ficha.galeria) ? ficha.galeria.map((g: any) => g?.url) : [])];
  const vistas = new Set<string>();
  const slides: Slide[] = [];
  for (const c of candidatas) {
    const imagem = imagemPermitida(c, supabaseUrl);
    if (!imagem || vistas.has(imagem)) continue;
    vistas.add(imagem);
    slides.push({ slug, nome, local, imagem });
    if (slides.length >= max) break;
  }
  return slides;
}

/** Intercala empreendimentos (um de cada antes de repetir) para a troca não mostrar o mesmo duas vezes seguidas. */
export function montarVitrine(linhas: { slug?: unknown; ficha?: any }[], supabaseUrl: string, limite = 24): Slide[] {
  const grupos = linhas.map((l) => slidesDoLancamento(l, supabaseUrl)).filter((g) => g.length);
  const saida: Slide[] = [];
  for (let rodada = 0; saida.length < limite; rodada++) {
    let algum = false;
    for (const g of grupos) {
      if (g[rodada]) { saida.push(g[rodada]); algum = true; if (saida.length >= limite) break; }
    }
    if (!algum) break;
  }
  return saida;
}
