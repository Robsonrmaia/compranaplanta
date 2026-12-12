import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// A demonstração do convite (/convite/demonstracao) existe só fora da produção: local e previews.
const demoConvite = process.env.VERCEL_ENV !== 'production';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __DEMO_CONVITE__: JSON.stringify(demoConvite) },
  server: { port: 3000 },
});
