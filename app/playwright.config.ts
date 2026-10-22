import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { baseURL: 'http://localhost:8081' },
  webServer: {
    command: 'npm run serve:dist',
    url: 'http://localhost:8081',
    reuseExistingServer: false,
  },
});