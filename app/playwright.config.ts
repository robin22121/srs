import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://localhost:8081' },
  webServer: {
    command: 'npm run serve:dist',
    url: 'http://localhost:8081',
    reuseExistingServer: false,
  },
});