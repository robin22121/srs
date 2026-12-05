// 공용 test: 앱의 자동 재시도(src/db/autoRetry.ts 가 남기는 콘솔 경고)를 테스트마다 세어
// annotation(type 'auto-retry')으로 남기고, 1회 이상이면 표준 출력에 한 줄 쓴다(실행 뒤 'auto-retry' 로 찾아 합산).
import { expect, test as base } from '@playwright/test';

const AUTO_RETRY_TEXT = '[srs] auto-retry: Sync operation timeout';

export const test = base.extend<{ autoRetryCount: void }>({
  autoRetryCount: [async ({ page }, use, testInfo) => {
    let n = 0;
    page.on('console', (msg) => { if (msg.text().includes(AUTO_RETRY_TEXT)) n++; });
    await use();
    testInfo.annotations.push({ type: 'auto-retry', description: String(n) });
    if (n > 0) console.log(`[auto-retry] ${n}회 — ${testInfo.title} (시도 ${testInfo.retry + 1})`);
  }, { auto: true }],
});

export { expect };
