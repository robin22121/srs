import { expect, test } from '@playwright/test';

// W11: 개발자 메뉴(/dev)가 열리고 표·CSV 내보내기 버튼이 동작한다.
test('개발자 메뉴: 유지율 표와 CSV 내보내기', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev?e2e=1');
  await expect(page.getByText('기법별 유지율', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('dev-technique')).toBeVisible();
  await expect(page.getByTestId('dev-low')).toBeAttached();
  const download = page.waitForEvent('download');
  await page.getByTestId('dev-export-csv').click();
  expect((await download).suggestedFilename()).toMatch(/^srs-regen-targets-.*\.csv$/);
  await expect(page.getByTestId('dev-msg')).toContainText('내보냈어요');
});
