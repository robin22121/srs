import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  // 웹용 expo-sqlite 의 동기 호출은 작업 스레드 답을 횟수(100만 번)로만 기다려 새로고침 직후 가끔 'Sync operation timeout' 이 난다(95회 중 4회, 2026-12-05). 웹 전용 현상이라 재시도 1회. 앱이 한 번 자동 재시도한다(2026-12-05).
  retries: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { baseURL: 'http://localhost:8081' },
  webServer: {
    command: 'npm run serve:dist',
    url: 'http://localhost:8081',
    reuseExistingServer: false,
  },
});