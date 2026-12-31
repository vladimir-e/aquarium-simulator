import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { grownTanks } from './src/lab/grow/plugin.js';

export default defineConfig({
  plugins: [react(), grownTanks()],
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'happy-dom',
    // The invariants suite runs tanks for weeks inside hooks, and CI is several times slower than a dev machine.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json', 'json-summary'],
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.test.tsx',
        'src/**/index.ts',
        'src/ui/**/*',
        'src/lab/**/*',
        // Verification cases, not library source: `npm run validate` runs them, in a CI job of its own.
        'src/cli/validate/stories.ts',
      ],
    },
  },
});
