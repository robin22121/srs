import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

// 8차: 숲 보기(내 나무·전체)·넘기기·찾기·단어 창(닫기·고리 바꾸기).
const dbg = <T,>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ([f, a]) => (window as unknown as { __srsDebug: Record<string, (...x: unknown[]) => unknown> }).__srsDebug[f as string](...(a as unknown[])),
    [fn, args] as const,
  ) as Promise<T>;

async function showAll(page: Page) {
  await page.getByTestId('palace-view-all').click();
  await expect(page.locator('[data-testid^="palace-item-"]').first()).toBeVisible({ timeout: 30_000 });
}

const contentRows = () => {
  const db = new DatabaseSync(join(__dirname, '../assets/content/content.db'), { readOnly: true });
  return db.prepare(`SELECT n.id AS id, n.fields_json AS f FROM note n JOIN deck d ON d.id = n.deck_id
    WHERE d.subject_id = 'en' AND d.name = '고1 필수' ORDER BY n.sort_key, n.id`).all() as unknown as { id: string; f: string }[];
};

test('숲 8차: 빈 숲 → 전체 18묶음 → 찾기(영어·우리말) → 창 닫기 두 방법 · 320 폭', async ({ page }) => {
  test.setTimeout(120_000);
  const row = contentRows()[60];
  const fields = JSON.parse(row.f) as { word: string; meanings: string[] };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/place?e2e=1');
  await expect(page.getByTestId('palace-empty')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('palace-empty')).toContainText('아직 심은 나무가 없어요');
  await expect(page.getByTestId('palace-empty-start')).toHaveText('학습 시작');
  await expect(page.getByTestId('palace-counts')).toContainText('내 나무 0');
  await expect(page.getByTestId('palace-view-known')).toHaveCount(0); // 이미 아는 단어 0개면 전환을 그리지 않는다
  await page.screenshot({ path: 'test-results/palace-empty.png' });

  await showAll(page);
  await expect(page.getByTestId('palace-page')).toHaveText('1 / 18');
  await page.getByTestId('palace-next').click();
  await expect(page.getByTestId('palace-page')).toHaveText('2 / 18');
  await page.getByTestId('palace-prev').click();
  await expect(page.getByTestId('palace-page')).toHaveText('1 / 18');

  // 61번째 이후 단어를 영어 앞부분으로 찾기
  await page.getByTestId('palace-search').fill(fields.word.slice(0, 3));
  await expect(page.getByTestId(`palace-search-item-${row.id}`)).toBeVisible();
  await page.screenshot({ path: 'test-results/palace-search.png' });
  await page.getByTestId(`palace-search-item-${row.id}`).click();
  await expect(page.getByTestId('palace-sheet')).toContainText(fields.word);
  await expect(page.getByTestId('palace-page')).toHaveText('2 / 18');
  await expect(page.getByTestId('palace-search-results')).toHaveCount(0);

  // 닫기 ×
  await page.getByTestId('palace-sheet-close').click();
  await expect(page.getByTestId('palace-sheet')).toHaveCount(0);
  // 다시 열어 숲의 빈 곳으로 닫기
  await page.getByTestId(`palace-item-${row.id}`).click();
  await expect(page.getByTestId('palace-sheet')).toBeVisible();
  // 창에 가리지 않는 숲의 왼쪽 가장자리 빈 곳을 누른다
  const stage = (await page.getByTestId('palace-stage').boundingBox())!;
  const sheet = (await page.getByTestId('palace-sheet').boundingBox())!;
  const top = Math.max(stage.y, 0), bottom = Math.min(stage.y + stage.height, sheet.y);
  expect(bottom - top).toBeGreaterThan(20);
  await page.mouse.click(stage.x + 6, (top + bottom) / 2);
  await expect(page.getByTestId('palace-sheet')).toHaveCount(0);

  // 우리말 뜻으로 찾기: 결과 행에는 뜻이 보이지 않는다
  const meaning = fields.meanings[0];
  await page.getByTestId('palace-search').fill(meaning);
  await expect(page.getByTestId(`palace-search-item-${row.id}`)).toBeVisible();
  await expect(page.getByTestId(`palace-search-item-${row.id}`)).not.toContainText(meaning);
  await expect(page.getByTestId(`palace-search-item-${row.id}`)).toContainText('아직 안 배운 단어');
  await page.getByTestId('palace-search').fill('');
  await expect(page.getByTestId('palace-search-results')).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId('palace-counts')).toBeVisible();
  await page.screenshot({ path: 'test-results/palace-320.png' });
});

test('숲 8차: 학습 5장 뒤 내 나무 5그루 · 고리 바꾸기가 카드에 저장된다', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings?e2e=1');
  await expect(page.getByTestId('perday-value')).toHaveText('20장', { timeout: 30_000 });
  for (let i = 0; i < 3; i++) await page.getByTestId('perday-minus').click();
  await expect(page.getByTestId('perday-value')).toHaveText('5장');
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  for (let i = 1; i <= 5; i++) {
    await expect(page.getByTestId('study-progress')).toHaveText(new RegExp(`^${i} / `));
    await page.getByTestId('rate-know').click();
  }
  await expect(page.getByTestId('study-done')).toBeVisible();
  await page.getByTestId('done-forest').click();
  await expect(page.getByTestId('palace-counts')).toContainText('내 나무 5', { timeout: 30_000 });
  if (await page.getByTestId('palace-sheet').count()) await page.getByTestId('palace-sheet-close').click();
  await expect(page.locator('[data-testid^="palace-item-"]')).toHaveCount(5);
  await expect(page.getByTestId('palace-page')).toHaveCount(0); // 한 묶음이면 넘기기 줄 없음
  await page.screenshot({ path: 'test-results/palace-mine.png' });

  const first = page.locator('[data-testid^="palace-item-"]').first();
  const noteId = (await first.getAttribute('data-testid'))!.replace('palace-item-', '');
  await first.click();
  await page.getByTestId('palace-reveal').click();
  const hooks = page.locator('[data-testid^="palace-hook-"]');
  expect(await hooks.count()).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: 'test-results/palace-hooks.png' });
  const target = hooks.nth(1);
  const hookId = (await target.getAttribute('data-testid'))!.replace('palace-hook-', '');
  await target.click();
  await expect(target).toContainText('내 고리');
  const cards = await dbg<{ card_id: string; chosen_hook_id: string | null }[]>(page, 'userCards');
  const mine = cards.filter((c) => c.card_id.startsWith(`${noteId}:`));
  expect(mine.length).toBeGreaterThan(0);
  for (const c of mine) expect(c.chosen_hook_id).toBe(hookId);
});
