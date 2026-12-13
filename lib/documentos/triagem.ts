// Filtro preliminar. A futura rota deve repetir a triagem com os bytes recebidos
// e exigir inspeção completa antes de encaminhar qualquer arquivo para leitura.
export const MAX_ARQUIVO = 8 * 1024 * 1024;
export const MAX_POR_ITEM = 6;
const formatos = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
export const ACEITOS = formatos.join(',');

function identificar(bytes: Uint8Array) {
  const texto = (inicio: number, fim: number) => String.fromCharCode(...bytes.subarray(inicio, fim));
  if (texto(0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (texto(0, 8) === '\x89PNG\r\n\x1a\n' && texto(12, 16) === 'IHDR') return 'image/png';
  if (texto(0, 4) === 'RIFF' && texto(8, 12) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(texto(12, 16))) return 'image/webp';
  if (texto(4, 8) === 'ftyp' && ['heic', 'heix'].includes(texto(8, 12))) return 'image/heic';
  if (/^%PDF-(1\.[0-7]|2\.0)$/.test(texto(0, 8))) return 'application/pdf';
  return null;
}

export async function conferirAnexos(arquivos: readonly Blob[]): Promise<string | null> {
  if (!arquivos.length || arquivos.length > MAX_POR_ITEM) return 'Selecione de 1 a 6 arquivos por item.';
  for (const a of arquivos) {
    if (!a.size) return 'Há um arquivo vazio. Escolha outro.';
    if (a.size > MAX_ARQUIVO) return 'Cada arquivo pode ter até 8 MB.';
    if (!formatos.includes(a.type)) return 'Escolha uma imagem JPG, PNG, WebP, HEIC ou um PDF.';
  }
  for (const a of arquivos) {
    try {
      const inicio = new Uint8Array(await a.slice(0, 32).arrayBuffer());
      if (inicio.length < 32 || identificar(inicio) !== a.type) return 'O conteúdo não corresponde ao formato indicado. Escolha outro arquivo.';
    } catch {
      return 'Não foi possível ler o arquivo. Selecione-o novamente.';
    }
  }
  return null;
}
