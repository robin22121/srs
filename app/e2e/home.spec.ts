import { expect, test } from './fixtures';

test('웹 빌드 홈에 제목이 보인다', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '오늘 할 양' })).toBeVisible();
});