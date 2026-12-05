import { expect, test } from '@playwright/test';

// 3차 G-1~G-3: 처음 켜면 수준 고르기 → 건너뛰고 바로 시작 → 학습 첫 카드가 뜬다. (?e2e=1 없이 연다 — 평가까지는 하지 않는다)
test('처음 실행 → 수준 고르기 → 건너뛰기 → 학습 첫 카드', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('home-first-run')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('home-hero')).toHaveCount(0);
  await expect(page.getByTestId('home-start')).toHaveCount(0);
  await expect(page.getByTestId('home-diagnosis')).toHaveCount(0);
  await expect(page.getByTestId('home-boss')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/first-run-home.png' });
  await page.getByTestId('home-first-run').click();
  await page.getByTestId('diag-level-en:s2').click();
  await expect(page.getByText('고2 핵심에서 시작해요')).toBeVisible();
  await page.getByTestId('diag-skip').click();
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });
});
