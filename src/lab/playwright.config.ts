import { defineConfig } from '@playwright/test';

const PORT = 3037;

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../dist-lab-e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    viewport: { width: 1180, height: 820 },
  },
  webServer: {
    command: `npm run lab -- --port ${PORT} --strictPort`,
    cwd: '../..',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
});
