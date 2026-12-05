import { expect, test } from '@playwright/test';

// 같은 어근 칸(roots) 화면 확인: 실제 카드 데이터에는 아직 roots 가 없으므로
// ?e2e=1 일 때만 window.__srsFieldsPatch 로 en:w:participate 에 roots 를 덮어써 뒷면을 캡처한다.

const ID = 'en:w:participate:meaning_recall';
const roots = [
  { root: 'part', gloss: '부분', words: [{ word: 'partial', meaning: '부분적인' }, { word: 'particle', meaning: '입자' }, { word: 'depart', meaning: '떠나다' }] },
  { root: 'cip', gloss: '잡다', words: [{ word: 'capture', meaning: '붙잡다' }, { word: 'receive', meaning: '받다' }] },
];

test('뒷면 어근 고리 아래에 같은 어근 블록', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((r) => {
    (window as unknown as { __srsFieldsPatch: unknown }).__srsFieldsPatch = { 'en:w:participate': { roots: r } };
  }, roots);
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  // participate 카드를 오늘 복습 대상으로 시드한 뒤 다시 연다
  await page.evaluate((id) => (window as unknown as { __srsDebug: { seedUserCard: (i: string, p: object) => void } }).__srsDebug.seedUserCard(id, {}), ID);
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toHaveText('participate', { timeout: 30_000 });
  await page.getByTestId('reveal-btn').click();
  await page.getByTestId('hook-more').click();
  await expect(page.getByTestId('roots-block')).toBeVisible();
  await expect(page.getByText('part(부분)')).toBeVisible();
  await page.waitForTimeout(1000); // 뒤집기 애니메이션 끝
  await page.screenshot({ path: 'test-results/roots-card.png' });
});
