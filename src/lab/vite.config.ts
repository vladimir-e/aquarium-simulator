import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  server: { allowedHosts: ['clarity.local', 'macbook.local'] },
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../../dist-lab', import.meta.url)),
    emptyOutDir: true,
  },
});
