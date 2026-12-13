import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Worker } from 'tesseract.js';

async function iniciar(signal: AbortSignal) {
  const { createWorker, OEM } = await import('tesseract.js');
  signal.throwIfAborted();
  return createWorker('por', OEM.LSTM_ONLY, {
    langPath: '/ocr', workerPath, corePath, workerBlobURL: false, cacheMethod: 'none', errorHandler: () => {},
  });
}

function tela(w: number, h: number) {
  if (!(w > 0 && h > 0 && w * h <= 50_000_000)) throw new Error();
  const escala = Math.min(1, 2200 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * escala);
  canvas.height = Math.round(h * escala);
  return canvas;
}

export async function textoLocal(arquivos: File[], signal: AbortSignal) {
  let worker: Worker | undefined;
  let paginas = 0;
  const trechos: string[] = [];
  const encerrar = () => { void worker?.terminate(); worker = undefined; };
  signal.addEventListener('abort', encerrar);
  const reconhecer = async (canvas: HTMLCanvasElement) => {
    signal.throwIfAborted();
    worker ??= await iniciar(signal);
    signal.throwIfAborted();
    const { data } = await worker.recognize(canvas);
    trechos.push(data.text.slice(0, 16000));
  };
  try {
    for (const arquivo of arquivos) {
      signal.throwIfAborted();
      if (arquivo.type !== 'application/pdf') {
        if (++paginas > 6) throw new RangeError();
        const img = await createImageBitmap(arquivo);
        try {
          const canvas = tela(img.width, img.height);
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = 'white';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          await reconhecer(canvas);
        } finally { img.close(); }
        continue;
      }
      const pdf = await import('pdfjs-dist');
      pdf.GlobalWorkerOptions.workerSrc = pdfWorker;
      const tarefa = pdf.getDocument({
        data: new Uint8Array(await arquivo.arrayBuffer()), useWasm: false,
        maxImageSize: 20_000_000, enableXfa: false, stopAtErrors: true, useWorkerFetch: false,
      });
      tarefa.onPassword = () => { void tarefa.destroy(); };
      const cancelar = () => { void tarefa.destroy(); };
      signal.addEventListener('abort', cancelar);
      try {
        const doc = await tarefa.promise;
        paginas += doc.numPages;
        if (paginas > 6) throw new RangeError();
        for (let i = 1; i <= doc.numPages; i++) {
          signal.throwIfAborted();
          const page = await doc.getPage(i);
          const conteudo = await page.getTextContent();
          const texto = conteudo.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
          if (texto.length >= 24) trechos.push(texto.slice(0, 16000));
          else {
            const { width, height } = page.getViewport({ scale: 1 });
            const scale = Math.min(2.5, 2200 / Math.max(width, height));
            const viewport = page.getViewport({ scale });
            const canvas = tela(viewport.width, viewport.height);
            await page.render({ canvas, viewport }).promise;
            await reconhecer(canvas);
          }
          page.cleanup();
        }
      } finally {
        signal.removeEventListener('abort', cancelar);
        await tarefa.destroy();
      }
    }
    return trechos.join('\n\n');
  } finally {
    signal.removeEventListener('abort', encerrar);
    encerrar();
  }
}
