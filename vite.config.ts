import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// A demonstração do convite (/convite/demonstracao) existe só fora da produção: local e previews.
const demoConvite = process.env.VERCEL_ENV !== 'production';

// O worker procura o idioma pelo nome fixo, também no servidor de desenvolvimento.
const arquivo = 'ocr/por.traineddata.gz';
const idioma = readFileSync('node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz');

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'portugues-local',
    buildStart() {
      if (!this.meta.watchMode) this.emitFile({ type: 'asset', fileName: arquivo, source: idioma });
    },
    configureServer(server) {
      server.middlewares.use('/' + arquivo, (_req, res) => {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(idioma);
      });
    },
  }],
  define: { __DEMO_CONVITE__: JSON.stringify(demoConvite) },
  server: { port: 3000 },
});
