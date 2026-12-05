import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

// W9 완료 확인: 상자를 바꾸면 장소 화면의 아이템 단계가 바뀐다(aria-label 스냅숏) + 보스전 한 판.
const dbg = <T,>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ([f, a]) => (window as unknown as { __srsDebug: Record<string, (...x: unknown[]) => unknown> }).__srsDebug[f as string](...(a as unknown[])),
    [fn, args] as const,
  ) as Promise<T>;

// 8차: 숲의 기본 보기는 '내 나무'(평가 기록이 있는 단어)라서, 평가 기록 없이 씨앗을 보려면 '전체'를 먼저 누른다.
async function showAll(page: Page) {
  await page.getByTestId('palace-view-all').click();
  await expect(page.locator('[data-testid^="palace-item-"]').first()).toBeVisible({ timeout: 30_000 });
}

test('장소: 상자(box)를 바꾸면 아이템 단계가 바뀐다', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/place?e2e=1');
  await expect(page.getByTestId('palace-view-all')).toBeVisible({ timeout: 30_000 });
  await showAll(page);
  const first = page.locator('[data-testid^="palace-item-"]').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  const noteId = (await first.getAttribute('data-testid'))!.replace('palace-item-', '');
  const cardId = `${noteId}:meaning_recall`;
  const item = () => page.getByTestId(`palace-item-${noteId}`);

  await expect(item()).toHaveAttribute('aria-label', /씨앗 · 1번 상자/);
  await page.screenshot({ path: 'test-results/palace-390.png' });

  const steps = [
    [2, 'review', '새싹 · 2번 상자'],
    [3, 'review', '어린나무 · 3번 상자'],
    [4, 'review', '큰 나무 · 4번 상자'],
    [1, 'review', '씨앗 · 1번 상자'],
    [1, 'easy_pool', '큰 나무 · 4번 상자'], // W5 결정: easy_pool 은 상자 4로 표시
  ] as const;
  for (const [box, state, label] of steps) {
    await dbg(page, 'seedUserCard', cardId, { box, state });
    await page.reload();
    await expect(page.getByTestId('palace-view-all')).toBeVisible({ timeout: 30_000 });
    await showAll(page);
    await expect(item()).toHaveAttribute('aria-label', new RegExp(label), { timeout: 30_000 });
    if (box === 3) await page.screenshot({ path: 'test-results/palace-390-sapling.png' });
    if (box === 4 && state === 'review') {
      await expect(page.getByTestId('palace-summary')).toContainText('큰 나무 1');
      await item().click();
      await expect(page.getByTestId('palace-sheet')).toBeVisible();
      await page.getByTestId('palace-reveal').click();
      await page.screenshot({ path: 'test-results/palace-390-sheet.png' });
    }
  }
});

test('보스전: 약한 카드 3장 → HP 3 → 한 장 몰랐다 → 승리, 같은 주 재방문은 같은 전투', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/boss?e2e=1');
  await expect(page.getByTestId('boss-none')).toBeVisible({ timeout: 30_000 });
  const ids = await dbg<string[]>(page, 'seedWeak', 3);
  expect(ids).toHaveLength(3);
  await page.reload();
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 3 / 3', { timeout: 30_000 });
  await page.screenshot({ path: 'test-results/boss-390.png' });

  const pos = page.getByTestId('boss-pos');
  await expect(pos).toHaveText('1 / 3');
  await page.getByTestId('rate-dunno').click(); // 몰랐다 → 연습이 뒤에 붙고 HP 그대로
  await expect(pos).toHaveText('2 / 4');
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 3 / 3');
  await page.getByTestId('rate-know').click();
  await expect(pos).toHaveText('3 / 4');
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 2 / 3');
  await page.getByTestId('rate-know').click();
  await expect(pos).toHaveText('4 / 4');
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 1 / 3');
  await page.screenshot({ path: 'test-results/boss-390-hit.png' });
  await expect(page.getByTestId('practice-badge')).toBeVisible();
  await page.getByTestId('rate-know').click(); // 연습
  await expect(page.getByTestId('boss-done')).toBeVisible();
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 0 / 3');
  await page.screenshot({ path: 'test-results/boss-390-done.png' });

  const logs = (await dbg<{ source: string }[]>(page, 'reviewLog')).filter((r) => r.source === 'boss');
  expect(logs).toHaveLength(3); // 연습은 기록 안 함
  const battles = await dbg<{ result: string; hp: number; completed_at: string | null }[]>(page, 'bossBattles');
  expect(battles).toHaveLength(1);
  expect(battles[0].hp).toBe(0);
  expect(battles[0].result).toMatch(/win|tried/);
  expect(battles[0].completed_at).not.toBeNull();

  await page.reload(); // 한 주에 한 번: 새 전투가 생기지 않고 끝난 화면
  await expect(page.getByTestId('boss-done')).toBeVisible({ timeout: 30_000 });
  expect(await dbg<unknown[]>(page, 'bossBattles')).toHaveLength(1);
});

test('장소 u1: 숲 스크린샷 390/1024', async ({ page }) => {
  test.setTimeout(120_000);
  for (const w of [390, 1024]) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    await page.goto('/place?e2e=1');
    await expect(page.getByTestId('palace-view-all')).toBeVisible({ timeout: 30_000 });
    await showAll(page);
    const ids = (await page.locator('[data-testid^="palace-item-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.replace('palace-item-', '')))).slice(0, 30);
    for (const [i, id] of ids.entries()) if (i % 5 !== 0) await dbg(page, 'seedUserCard', `${id}:meaning_recall`, { box: (i % 4) + 1, state: 'review' });
    await page.reload();
    await expect(page.getByTestId('palace-view-all')).toBeVisible({ timeout: 30_000 });
    await showAll(page);
    expect(await page.locator('[data-testid^="palace-item-"]').count()).toBeLessThanOrEqual(40);
    await page.screenshot({ path: `test-results/palace-u1-${w}.png` });
  }
});

test('장소: focus 가 첫 40그루 밖(61번째) 단어여도 그 묶음을 열고 그 나무를 고른다', async ({ page }) => {
  test.setTimeout(120_000);
  const db = new DatabaseSync(join(__dirname, '../assets/content/content.db'), { readOnly: true });
  const rows = db.prepare(`SELECT n.id AS id, n.fields_json AS f FROM note n JOIN deck d ON d.id = n.deck_id
    WHERE d.subject_id = 'en' AND d.name = '고1 필수' ORDER BY n.sort_key, n.id`).all() as unknown as { id: string; f: string }[];
  const row = rows[60];
  const word = (JSON.parse(row.f) as { word: string }).word;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/place?focus=${encodeURIComponent(row.id)}&e2e=1`);
  await expect(page.getByTestId('palace-sheet')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('palace-sheet')).toContainText(word);
  // 그 단어가 든 묶음(41–80)이 열렸다: 그 나무는 보이고 첫 묶음의 첫 나무는 안 그려진다
  await expect(page.getByTestId(`palace-item-${row.id}`)).toBeVisible();
  await expect(page.getByTestId(`palace-item-${rows[0].id}`)).toHaveCount(0);
});
