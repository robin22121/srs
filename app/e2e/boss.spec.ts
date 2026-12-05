// 보스전 개편(§4 1·2·6·8·9·10): 단어 → 뜻 4지, 답 1번에 HP 1, 승패·다시 도전 시각표, 주 경계 마감, 깃발.
// 시각은 page.clock.setFixedTime(한국 시각)으로 고정한다(Date 만 고정, 타이머는 그대로).
import type { Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { expect, test } from './fixtures';

type LogRow = { card_id: string; source: string; layer: string; rating: number; hook_id: string | null; hints_used: number };
const dbg = <T,>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ([f, a]) => (window as unknown as { __srsDebug: Record<string, (...x: unknown[]) => unknown> }).__srsDebug[f as string](...(a as unknown[])),
    [fn, args] as const,
  ) as Promise<T>;

const content = new DatabaseSync(join(__dirname, '../assets/content/content.db'), { readOnly: true });
/** 단어 → 정답 보기(뜻 칸을 ", " 로 이은 것). */
const MEANING = new Map((content.prepare('SELECT fields_json FROM note').all() as { fields_json: string }[]).map((r) => {
  const f = JSON.parse(r.fields_json) as { word: string; meanings: string[] };
  return [f.word, f.meanings.join(', ')] as const;
}));

const at = (page: Page, kst: string) => page.clock.setFixedTime(new Date(`${kst}+09:00`));
const bossLogs = async (page: Page) => (await dbg<LogRow[]>(page, 'reviewLog')).filter((l) => l.source === 'boss');
const choiceTexts = (page: Page) => Promise.all([0, 1, 2, 3].map(async (i) => (await page.getByTestId(`boss-choice-${i}`).innerText()).trim()));

/** 지금 카드에 정답(또는 오답)을 누른다. 단어를 돌려준다. */
async function answer(page: Page, correct: boolean, opts: { dbl?: boolean } = {}): Promise<string> {
  await expect(page.getByTestId('boss-word')).toBeVisible({ timeout: 30_000 });
  const word = (await page.getByTestId('boss-word').innerText()).trim();
  const right = MEANING.get(word)!;
  const texts = await choiceTexts(page);
  expect(texts.filter((t) => t === right)).toHaveLength(1);
  const i = texts.findIndex((t) => (t === right) === correct);
  const btn = page.getByTestId(`boss-choice-${i}`);
  if (opts.dbl) await btn.dblclick(); else await btn.click();
  await expect(page.getByTestId('boss-feedback')).toBeVisible();
  return word;
}

/** '다음'(마지막이면 '결과 보기')을 누르고 다음 카드나 끝 화면을 기다린다. */
async function next(page: Page) {
  await page.getByTestId('boss-next').click();
  await expect(page.getByTestId('boss-feedback')).toHaveCount(0);
}

/** 한 판을 끝까지: 앞에서 nCorrect 장 맞히고 나머지 틀림. 틀린 단어를 돌려준다. */
async function playRound(page: Page, total: number, nCorrect: number): Promise<string[]> {
  const wrong: string[] = [];
  for (let i = 0; i < total; i++) {
    await expect(page.getByTestId('boss-hp')).toHaveText(`HP ${total - i} / ${total}`);
    const w = await answer(page, i < nCorrect);
    if (i >= nCorrect) wrong.push(w);
    await expect(page.getByTestId('boss-hp')).toHaveText(`HP ${total - i - 1} / ${total}`);
    await next(page);
  }
  return wrong;
}

async function openBoss(page: Page) {
  await page.goto('/boss?e2e=1');
  await expect(page.getByTestId('boss-hp').or(page.getByTestId('boss-none'))).toBeVisible({ timeout: 30_000 });
}

/** 빈 상태에서 보스전을 열어 디버그 훅을 깔고, 약한 카드 n장을 시드한 뒤 다시 연다. */
async function seedAndOpen(page: Page, n: number) {
  await openBoss(page);
  await expect(page.getByTestId('boss-none')).toBeVisible();
  await dbg(page, 'seedWeak', n);
  await openBoss(page);
}

async function wins(page: Page) {
  await page.goto('/place?e2e=1');
  await expect(page.getByTestId('palace-wins')).toBeVisible({ timeout: 30_000 });
  return { text: (await page.getByTestId('palace-wins').innerText()).trim(), flags: await page.getByTestId('palace-flag').count() };
}

test('보스전 시각표: 월 패 → 화 03:59 불가 → 화 04:00 다시 도전(0장은 기회 유지) → 화 패 → 화 23:00 불가 → 수 승 → 깃발 1', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await at(page, '2026-12-07T20:00:00'); // 월
  await seedAndOpen(page, 10);
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 10 / 10');
  await expect(page.getByTestId('boss-pos')).toHaveText('1 / 10');
  await expect(page.getByTestId('boss-choice-3')).toBeVisible();
  // 스와이프·힌트·연습·되돌리기 없음
  for (const id of ['rate-know', 'rate-dunno', 'hint-btn', 'reveal-btn', 'undo-rate', 'practice-badge']) await expect(page.getByTestId(id)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/boss-question.png' });

  // 1장째 오답(두 번 눌러도 기록 1건) → 정답 강조
  const wrong: string[] = [await answer(page, false, { dbl: true })];
  await expect(page.getByTestId('boss-correct-mark')).toHaveCount(1);
  await expect(page.getByTestId('boss-feedback')).toContainText(MEANING.get(wrong[0])!);
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 9 / 10');
  await page.screenshot({ path: 'test-results/boss-wrong.png' });
  expect(await bossLogs(page)).toHaveLength(1);
  await next(page);
  for (let i = 1; i < 10; i++) {
    const w = await answer(page, i <= 5); // 정답 5장
    if (i > 5) wrong.push(w);
    await expect(page.getByTestId('boss-hp')).toHaveText(`HP ${9 - i} / 10`);
    await next(page);
  }
  await expect(page.getByTestId('boss-lost')).toBeVisible();
  await expect(page.getByTestId('boss-end-title')).toHaveText('보스가 버텼어요');
  await expect(page.getByTestId('boss-score')).toHaveText('맞힌 카드 5 / 10');
  const items = (await page.getByTestId('boss-wrong-item').allInnerTexts()).map((t) => t.trim());
  expect(items).toHaveLength(5);
  for (const w of wrong) expect(items.filter((t) => t.startsWith(`${w} `) && t.endsWith(MEANING.get(w)!))).toHaveLength(1);
  await expect(page.getByTestId('boss-retry-msg')).toHaveText('내일 다시 도전할 수 있어요');
  await expect(page.getByTestId('boss-retry')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/boss-lost.png' });
  const logs = await bossLogs(page);
  expect(logs).toHaveLength(10);
  expect(logs.every((l) => l.layer === 'choice' && l.hook_id === null && l.hints_used === 0 && (l.rating === 3 || l.rating === 1))).toBe(true);
  expect(await wins(page)).toEqual({ text: '이긴 주 0개', flags: 0 }); // 패 +0

  await at(page, '2026-12-08T03:59:00'); // 화 03:59 = 아직 월요일 학습일
  await openBoss(page);
  await expect(page.getByTestId('boss-lost')).toBeVisible();
  await expect(page.getByTestId('boss-retry')).toHaveCount(0);
  await expect(page.getByTestId('boss-retry-msg')).toHaveText('내일 다시 도전할 수 있어요');
  await page.screenshot({ path: 'test-results/boss-lost-sameday.png' });

  await at(page, '2026-12-08T04:00:00'); // 화 04:00
  await dbg(page, 'seedWeak', 2, 10); // 약한 카드가 더 생겨도 다시 도전 묶음은 그대로
  await openBoss(page);
  await expect(page.getByTestId('boss-retry')).toBeVisible();
  await page.getByTestId('boss-retry').click();
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 10 / 10');
  await openBoss(page); // 버튼만 누르고 0장 → 기회 유지
  await expect(page.getByTestId('boss-retry')).toBeVisible();
  await page.getByTestId('boss-retry').click();
  await playRound(page, 10, 4);
  await expect(page.getByTestId('boss-lost')).toBeVisible();
  await expect(page.getByTestId('boss-score')).toHaveText('맞힌 카드 4 / 10');
  await expect(page.getByTestId('boss-retry-msg')).toHaveText('내일 다시 도전할 수 있어요');
  const battles = await dbg<{ card_ids_json: string; result: string | null }[]>(page, 'bossBattles');
  expect(battles).toHaveLength(1);
  expect(JSON.parse(battles[0].card_ids_json)).toHaveLength(10);
  expect(battles[0].result).toBe('tried');

  await at(page, '2026-12-08T23:00:00');
  await openBoss(page);
  await expect(page.getByTestId('boss-lost')).toBeVisible();
  await expect(page.getByTestId('boss-retry')).toHaveCount(0);

  await at(page, '2026-12-09T20:00:00'); // 수
  await openBoss(page);
  await page.getByTestId('boss-retry').click();
  await playRound(page, 10, 6);
  await expect(page.getByTestId('boss-won')).toBeVisible();
  await expect(page.getByTestId('boss-end-title')).toHaveText('보스를 물리쳤어요');
  await expect(page.getByTestId('boss-confetti')).toBeVisible();
  // 시계가 고정이라 애니메이션(Date.now 기준)이 멈춰 있다 → 시계를 0.7초 넘겨 떨어지는 중간을 찍고, 2.5초 넘기면 사라진다
  const wonAt = Date.parse('2026-12-09T20:00:00+09:00');
  await page.clock.setFixedTime(new Date(wonAt + 700));
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/boss-won.png' });
  await page.clock.setFixedTime(new Date(wonAt + 2500));
  await expect(page.getByTestId('boss-confetti')).toHaveCount(0);
  expect(await bossLogs(page)).toHaveLength(30);

  for (const t of ['2026-12-10T12:00:00', '2026-12-13T23:00:00']) { // 그 주 내내 버튼 없음
    await at(page, t);
    await openBoss(page);
    await expect(page.getByTestId('boss-won')).toBeVisible();
    await expect(page.getByTestId('boss-retry')).toHaveCount(0);
    await expect(page.getByTestId('boss-confetti')).toHaveCount(0);
  }
  const won = await dbg<{ result: string | null }[]>(page, 'bossBattles');
  expect(won.map((b) => b.result)).toEqual(['win']);
  expect(await wins(page)).toEqual({ text: '이긴 주 1개', flags: 1 }); // 재도전 승 정확히 +1
  await page.screenshot({ path: 'test-results/palace-flags.png' });
  await page.reload();
  await expect(page.getByTestId('palace-wins')).toHaveText('이긴 주 1개', { timeout: 30_000 }); // 다시 열어도 그대로
  await expect(page.getByTestId('palace-flag')).toHaveCount(1);
});

test('보스전: 10장 중 3장 풀고 나갔다 오면 7장 남고 보기가 같다', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await at(page, '2026-12-08T20:00:00');
  await seedAndOpen(page, 10);
  for (let i = 0; i < 3; i++) { await answer(page, i !== 1); await next(page); }
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 7 / 10');
  await expect(page.getByTestId('boss-pos')).toHaveText('4 / 10');
  const word = (await page.getByTestId('boss-word').innerText()).trim();
  const choices = await choiceTexts(page);
  await openBoss(page);
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 7 / 10');
  await expect(page.getByTestId('boss-pos')).toHaveText('4 / 10');
  await expect(page.getByTestId('boss-word')).toHaveText(word);
  expect(await choiceTexts(page)).toEqual(choices);
  const battles = await dbg<{ hp: number; result: string | null }[]>(page, 'bossBattles');
  expect(battles[0]).toMatchObject({ hp: 7, result: null });
});

test('보스전: 한 장도 안 푼 주는 열 때마다 다시 고르고, 한 장이라도 풀면 묶음 그대로', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await at(page, '2026-12-08T20:00:00');
  await seedAndOpen(page, 5);
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 5 / 5');
  await dbg(page, 'seedWeak', 2, 5);
  await openBoss(page);
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 7 / 7');
  await answer(page, true);
  await dbg(page, 'seedWeak', 2, 7);
  await openBoss(page);
  await expect(page.getByTestId('boss-hp')).toHaveText('HP 6 / 7');
});

test('보스전: 묶음 5장 미만이면 "이번 주 보스가 아직 없어요"', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await at(page, '2026-12-08T20:00:00');
  await seedAndOpen(page, 4);
  await expect(page.getByTestId('boss-none')).toContainText('이번 주 보스가 아직 없어요');
  expect(await dbg<unknown[]>(page, 'bossBattles')).toHaveLength(0);
});

test('보스전: 일요일(그 주 마지막 학습일)에 지면 "다음 주 보스를 기다려요"', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await at(page, '2026-12-13T20:00:00'); // 일
  await seedAndOpen(page, 5);
  await playRound(page, 5, 2);
  await expect(page.getByTestId('boss-lost')).toBeVisible();
  await expect(page.getByTestId('boss-retry-msg')).toHaveText('다음 주 보스를 기다려요');
  await expect(page.getByTestId('boss-retry')).toHaveCount(0);
  await at(page, '2026-12-14T03:30:00'); // 월 새벽 = 아직 일요일 학습일
  await openBoss(page);
  await expect(page.getByTestId('boss-retry-msg')).toHaveText('다음 주 보스를 기다려요');
});

test.describe('기기 시간대 America/Los_Angeles', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('보스전: 월 03:58 에 시작한 판의 04:00 답은 저장하지 않고 "주가 바뀌었어요"', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await at(page, '2026-12-14T03:58:00');
    await seedAndOpen(page, 5);
    await answer(page, true);
    await next(page);
    expect(await bossLogs(page)).toHaveLength(1);
    await at(page, '2026-12-14T04:00:00');
    await page.getByTestId('boss-choice-0').click();
    await expect(page.getByTestId('boss-week-changed')).toContainText('주가 바뀌었어요');
    expect(await bossLogs(page)).toHaveLength(1);
    const battles = await dbg<{ week_id: string }[]>(page, 'bossBattles');
    expect(battles.map((b) => b.week_id)).toEqual(['2026-W50']);
    await page.getByTestId('boss-reopen').click(); // 새 주 보스
    await expect(page.getByTestId('boss-hp')).toHaveText('HP 5 / 5', { timeout: 30_000 });
    expect((await dbg<{ week_id: string }[]>(page, 'bossBattles')).map((b) => b.week_id)).toEqual(['2026-W50', '2026-W51']);
  });
});

test('보스전: "동작 줄이기"면 이겨도 색종이가 없다', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await at(page, '2026-12-08T20:00:00');
  await seedAndOpen(page, 5);
  await playRound(page, 5, 3); // 5장 묶음은 3장부터 승리
  await expect(page.getByTestId('boss-won')).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByTestId('boss-confetti')).toHaveCount(0);
  expect(await wins(page)).toEqual({ text: '이긴 주 1개', flags: 1 });
});
