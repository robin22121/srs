import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// 11번: 빈칸 카드는 보기 4개 중 눌러 고른다(틀리면 '알아요' 막힘). 9번: 뒷면 맨 아래 파생어 '더 보기'.
// 빈칸 카드는 뜻 카드 상자 2 이상이면 열린다 — evolve 의 뜻 카드를 상자 2(먼 복습)로, 빈칸 카드는 오늘 복습으로 시드한다.

type Dbg = { seedUserCard: (id: string, p: object) => void };
const seed = (page: Page, id: string, p: object) =>
  page.evaluate(([i, q]) => (window as unknown as { __srsDebug: Dbg }).__srsDebug.seedUserCard(i as string, q as object), [id, p] as const);

async function openCloze(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });
  await seed(page, 'en:w:evolve:meaning_recall', { box: 2, due: new Date(Date.now() + 30 * 86_400_000).toISOString() });
  await seed(page, 'en:w:evolve:example_cloze', {});
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('choice-option').first()).toBeVisible({ timeout: 30_000 });
}

test('빈칸 카드: 보기 4개 중 틀린 보기를 누르면 뒤집히고 "알아요"가 막힌다', async ({ page }) => {
  await openCloze(page);
  const opts = page.getByTestId('choice-option');
  await expect(opts).toHaveCount(4);
  const texts = await opts.allInnerTexts();
  expect(new Set(texts).size).toBe(4);
  expect(texts).toContain('evolve');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/cloze-choices.png' });
  await opts.filter({ hasNotText: /^evolve$/ }).first().click();
  await expect(page.getByTestId('choice-result')).toContainText('아쉬워요', { timeout: 10_000 });
  await expect(page.getByTestId('rate-know')).toBeDisabled();
  await expect(page.getByTestId('rate-dunno')).toBeEnabled();
});

test('빈칸 카드: 정답을 누르면 "맞았어요"이고 "알아요"가 열려 있다', async ({ page }) => {
  await openCloze(page);
  await page.getByTestId('choice-option').filter({ hasText: /^evolve$/ }).click();
  await expect(page.getByTestId('choice-result')).toContainText('맞았어요', { timeout: 10_000 });
  await expect(page.getByTestId('rate-know')).toBeEnabled();
});

test('뒷면 맨 아래 파생어 "더 보기"를 누르면 같은 가족 단어가 펼쳐진다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    (window as unknown as { __srsFieldsPatch: unknown }).__srsFieldsPatch = {
      'en:w:participate': { derived: ['participation (명) 참여', 'participant (명) 참가자'] },
    };
  });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });
  await seed(page, 'en:w:participate:meaning_recall', {});
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toHaveText('participate', { timeout: 30_000 });
  await page.getByTestId('reveal-btn').click();
  await expect(page.getByTestId('derived-list')).toHaveCount(0);
  await page.getByTestId('derived-more').scrollIntoViewIfNeeded();
  await page.getByTestId('derived-more').click();
  await expect(page.getByTestId('derived-list')).toBeVisible();
  await expect(page.getByText('participation (명) 참여')).toBeVisible();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'test-results/derived-open.png' });
});
