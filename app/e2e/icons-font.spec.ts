import { expect, test } from './fixtures';
import { passIntros } from './helpers';

// 글꼴(Pretendard 3종)·그림 아이콘·발음기호 표시. 진동·알림은 웹에서 아무 일도 안 하므로 여기서는 확인하지 않는다.
// 캡처: test-results/icons-font.png(학습 화면), test-results/card-ipa.png(뒷면).

test('웹: Pretendard 와 아이콘 글꼴이 실제로 불러와지고, 소개 면에 발음기호가 보인다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('intro-ipa')).toHaveText('/ɛrə/');
  await passIntros(page);
  await expect(page.getByTestId('rate-dunno')).toBeVisible();

  // 글꼴: 단어(ExtraBold)·평가 줄 글꼴이 Pretendard 이름으로 적용되고, 파일이 실제로 불러와졌다
  const wordFont = await page.getByTestId('rate-dunno').locator('div').last().evaluate((el) => getComputedStyle(el).fontFamily);
  expect(wordFont).toContain('Pretendard-ExtraBold');
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      extra: document.fonts.check('16px Pretendard-ExtraBold'),
      regular: document.fonts.check('16px Pretendard-Regular'),
      icons: [...document.fonts].some((f) => /ionicons/i.test(f.family) && f.status === 'loaded'),
    };
  });
  expect(loaded).toEqual({ extra: true, regular: true, icons: true });

  // 아이콘: 평가 줄에 글자 화살표 대신 아이콘이 있고, 글자에는 ← → 가 없다
  await expect(page.getByTestId('rate-dunno')).not.toContainText('←');
  await expect(page.getByTestId('rate-know')).not.toContainText('→');
  const icon = page.getByTestId('rate-know').locator('[style*="ionicons" i]');
  await expect(icon).toHaveCount(1);
  await expect(icon).toBeVisible();
  await page.screenshot({ path: 'test-results/icons-font.png' });

  // 뒷면: 단어 옆 발음기호
  if (await page.getByTestId('reveal-btn').count()) await page.getByTestId('reveal-btn').click();
  else await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('card-ipa')).toBeVisible();
  await expect(page.getByTestId('card-ipa')).toHaveText('/ɛrə/');
  await page.waitForTimeout(800); // 뒤집는 움직임이 끝난 뒤 캡처
  await page.screenshot({ path: 'test-results/card-ipa.png' });
});
