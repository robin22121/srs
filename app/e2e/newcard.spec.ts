import type { Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { FEATURED_IDS, onIntro, passIntros, progress, rateHere, reviewLog, seedAndOpen } from './helpers';

// 새 카드 면(F-1~F-10): 소개 면 → '다음' → 확인(복습 면)에서 평가, 덮인 칸, 보스전 앞면 유지. 캡처는 test-results/card-*.png.

interface Seen { kind: 'intro' | 'check'; word: string }

/** 지금 항목을 읽고(소개 면 / 평가 면, 단어) 소개는 '다음', 평가 면은 '알아요'로 넘긴다. */
async function step(page: Page): Promise<Seen> {
  const kind = (await onIntro(page)) ? 'intro' : 'check';
  const word = await page.getByTestId('card-word').innerText();
  const before = await progress(page);
  await page.getByTestId(kind === 'intro' ? 'intro-next' : 'rate-know').click();
  await expect(page.getByTestId('study-progress')).not.toHaveText(before);
  return { kind, word };
}

test('기록 0인 사용자: 첫 3장은 era·glance·harvest 소개 면이고 바로 다음이 그 단어의 확인', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });

  // 소개 면 모양(F-1): 새 단어 · 그림 자리 · 단어 · 뜻 · 고리 · '다음' 한 개, 평가 줄·스와이프 코치·되돌리기 없음
  await expect(page.getByTestId('intro-scene')).toBeVisible();
  await expect(page.getByTestId('card-word')).toHaveText('era');
  await expect(page.getByTestId('intro-meaning')).not.toBeEmpty();
  await expect(page.getByTestId('intro-hook')).toBeVisible();
  await expect(page.getByTestId('intro-next')).toHaveText('다음');
  await expect(page.getByTestId('rate-know')).toHaveCount(0);
  await expect(page.getByTestId('rate-dunno')).toHaveCount(0);
  await expect(page.getByTestId('study-card')).toHaveCount(0);
  await expect(page.getByTestId('undo-rate')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/card-intro.png' });

  const seen: Seen[] = [];
  for (let i = 0; i < 6; i++) seen.push(await step(page));
  expect(seen).toEqual([
    { kind: 'intro', word: 'era' }, { kind: 'check', word: 'era' },
    { kind: 'intro', word: 'glance' }, { kind: 'check', word: 'glance' },
    { kind: 'intro', word: 'harvest' }, { kind: 'check', word: 'harvest' },
  ]);
  // 소개는 기록을 남기지 않고 확인만 기록한다 — 3장 확인 중 앞의 2건이 저장돼 있다(마지막은 쥐고 있음)
  await expect.poll(async () => (await reviewLog(page)).length).toBe(2);
});

test('일반 새 카드: 소개 뒤 다른 항목 5개 뒤에 확인이 나온다', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await seedAndOpen(page, FEATURED_IDS); // 대표 카드를 이미 배운 것으로 → 대표 고정 없음
  const seen: Seen[] = [];
  for (let i = 0; i < 7; i++) seen.push(await step(page));
  expect(seen.slice(0, 6).every((x) => x.kind === 'intro')).toBe(true);
  expect(new Set(seen.slice(0, 6).map((x) => x.word)).size).toBe(6);
  expect(seen[6]).toEqual({ kind: 'check', word: seen[0].word });
});

test('소개만 보고 나갔다 오면 기록 0행에 같은 카드가 소개부터', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await seedAndOpen(page, FEATURED_IDS);
  expect(await onIntro(page)).toBe(true);
  const word = await page.getByTestId('card-word').innerText();
  await page.getByTestId('intro-next').click(); // 소개를 넘기고(평가 없음)
  await page.goto('/settings?e2e=1');
  await expect(page.getByTestId('backup-export')).toBeVisible({ timeout: 30_000 });
  expect(await reviewLog(page)).toHaveLength(0);
  await page.goto('/study?e2e=1');
  expect(await onIntro(page)).toBe(true);
  await expect(page.getByTestId('card-word')).toHaveText(word);
  expect(await reviewLog(page)).toHaveLength(0);
});

/** era 확인(복습 면)까지 간다. */
async function toEraCheck(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });
  await passIntros(page);
  await expect(page.getByTestId('card-word')).toHaveText('era');
}

test('복습 면: 덮인 칸을 안 열고 알아요 → 평가 3(처음 보는 카드 최대 3), 힌트 0', async ({ page }) => {
  await toEraCheck(page);
  await expect(page.getByTestId('cover-scene')).toBeVisible();
  await expect(page.getByTestId('cover-hint1')).toBeVisible();
  await expect(page.getByTestId('card-scene')).toHaveCount(0);
  await expect(page.getByTestId('hint1')).toHaveCount(0);
  await expect(page.getByTestId('hint-btn')).toBeVisible(); // 힌트 사다리 버튼은 그대로
  await page.screenshot({ path: 'test-results/card-review-covered.png' });
  await rateHere(page, true);
  await passIntros(page); // 다음 소개의 '다음'이 저장
  await expect.poll(async () => (await reviewLog(page)).length).toBe(1);
  expect((await reviewLog(page))[0]).toMatchObject({ rating: 3, hints_used: 0 });
});

test('복습 면: 칸 하나 열고 알아요 → 평가 2, 힌트 1', async ({ page }) => {
  await toEraCheck(page);
  await page.getByTestId('cover-scene').click();
  await expect(page.getByTestId('card-scene')).toBeVisible();
  await expect(page.getByTestId('cover-scene')).toHaveCount(0);
  await rateHere(page, true);
  await passIntros(page);
  await expect.poll(async () => (await reviewLog(page)).length).toBe(1);
  expect((await reviewLog(page))[0]).toMatchObject({ rating: 2, hints_used: 1 });
});

test('복습 면: 칸 둘 + 힌트 사다리도 열면 힌트 2로 잘리고, 칸만 열고 몰랐다 → 평가 1', async ({ page }) => {
  await toEraCheck(page);
  await page.getByTestId('cover-scene').click();
  await page.getByTestId('cover-hint1').click();
  await expect(page.getByTestId('card-scene')).toBeVisible();
  await expect(page.getByTestId('hint1')).toBeVisible();
  await page.screenshot({ path: 'test-results/card-review-opened.png' });
  await page.getByTestId('hint-btn').click(); // 사다리 1단계까지 더하면 3 → 2로 잘림
  await rateHere(page, true);
  await passIntros(page); // glance 소개 → glance 확인
  await expect.poll(async () => (await reviewLog(page)).length).toBe(1);
  expect((await reviewLog(page))[0]).toMatchObject({ rating: 2, hints_used: 2 });
  await expect(page.getByTestId('cover-scene')).toHaveCount(0); // glance: 장면이 뜻 노출로 걸러져 그 칸이 없다
  await page.getByTestId('cover-hint1').click();
  await rateHere(page, false);
  await passIntros(page);
  await expect.poll(async () => (await reviewLog(page)).length).toBe(2);
  expect((await reviewLog(page))[1]).toMatchObject({ rating: 1 });
});

test('보스전 앞면은 변경 전과 같다: 장면이 덮이지 않고 보인다', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/boss?e2e=1');
  await expect(page.getByTestId('boss-none')).toBeVisible({ timeout: 30_000 });
  const ids = await page.evaluate(() => (window as unknown as { __srsDebug: { seedWeak: (n: number) => string[] } }).__srsDebug.seedWeak(3));
  await page.reload();
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 3 / 3', { timeout: 30_000 });
  const db = new DatabaseSync(join(__dirname, '../assets/content/content.db'), { readOnly: true });
  const scenes = new Map(ids.map((id) => {
    const note = db.prepare('SELECT fields_json FROM note WHERE id = ?').get(id.split(':').slice(0, 3).join(':')) as { fields_json: string };
    const f = JSON.parse(note.fields_json) as { word: string; scene: string | null };
    return [f.word, f.scene] as const;
  }));
  const word = await page.getByTestId('card-word').innerText();
  await expect(page.getByTestId('cover-scene')).toHaveCount(0);
  await expect(page.getByTestId('cover-hint1')).toHaveCount(0);
  await expect(page.getByTestId('card-scene')).toHaveCount(scenes.get(word) ? 1 : 0);
  expect([...scenes.values()].some((s) => !!s)).toBe(true);
});
