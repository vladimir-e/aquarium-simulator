import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { grownTanks } from './grow/plugin.js';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react(), grownTanks()],
  worker: { format: 'es' },
  server: { allowedHosts: ['clarity.local', 'macbook.local'] },
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../../dist-lab', import.meta.url)),
    emptyOutDir: true,
  },
});
