import { defineConfig } from '@playwright/test';

const PORT = 3037;
const isCI = process.env.CI !== undefined;

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../dist-lab-e2e',
  fullyParallel: true,
  reporter: 'list',
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: isCI ? 20_000 : 5_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: isCI ? undefined : 'chrome',
    viewport: { width: 1180, height: 820 },
  },
  webServer: {
    command: `npm run lab:build && npx vite preview --config src/lab/vite.config.ts --port ${PORT} --strictPort`,
    cwd: '../..',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
