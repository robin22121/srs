import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// W8 완료 확인: 학습 시작 → 10장 평가 → review_log 10행, hints_used·rating 매핑 정확.
// 이어서 '몰랐다' 카드가 회차 끝 연습으로 다시 나오고, 연습은 review_log 를 쓰지 않는지 확인한다.

interface LogRow { card_id: string; rating: number; hints_used: number; response_ms: number; source: string; hook_id: string | null; layer: string }

const reviewLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { __srsDebug: { reviewLog: () => unknown[] } }).__srsDebug.reviewLog()) as Promise<LogRow[]>;

/** 엔진 규칙(§2.3)을 테스트 쪽에서 독립적으로 적은 것. 이 스펙의 카드는 모두 처음 보는 카드라 Easy(4)가 없다. */
const expected = (knew: boolean, hints: number, _ms: number) => (!knew ? 1 : hints > 0 ? 2 : 3);

// 카드 i 의 계획: 힌트 수, 알았다 여부
const used: number[] = []; // 카드별 실제로 연 힌트 수
const plan = Array.from({ length: 10 }, (_, i) => ({ hints: i % 3, knew: i % 4 !== 1 }));

/** 특정 카드를 첫 장으로: 오늘 복습 대상으로 시드한 뒤 학습 화면을 다시 연다. */
async function openWithCard(page: Page, cardId: string, word: string) {
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  await page.evaluate((id) => (window as unknown as { __srsDebug: { seedUserCard: (i: string, p: object) => void } }).__srsDebug.seedUserCard(id, {}), cardId);
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toHaveText(word, { timeout: 30_000 });
}

async function progress(page: Page) {
  return (await page.getByTestId('study-progress').innerText()).trim();
}

test('웹 마우스 끌기: 왼쪽=몰랐다, 오른쪽=알았다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  const card = page.getByTestId('study-card');
  await expect(card).toBeVisible({ timeout: 30_000 });
  const drag = async (dx: number) => {
    const b = (await card.boundingBox())!;
    const x = b.x + b.width / 2, y = b.y + b.height / 3;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let k = 1; k <= 10; k++) await page.mouse.move(x + (dx * k) / 10, y);
    await page.mouse.up();
  };
  await drag(-180);
  await expect(page.getByTestId('study-progress')).toHaveText(/^2 \/ /);
  await drag(180);
  await expect(page.getByTestId('study-progress')).toHaveText(/^3 \/ /);
  await drag(180); // 방금 한 평가는 다음 평가 때 저장되므로 세 번째 평가로 앞의 두 건을 확인
  await expect(page.getByTestId('study-progress')).toHaveText(/^4 \/ /);
  await expect.poll(async () => (await reviewLog(page)).map((r) => r.rating)).toEqual([1, 3]); // 처음 보는 카드는 빨라도 Easy 없음
});

test('힌트 사다리: evolve 는 1단계 뒤 "정답 보기"', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // evolve: 힌트 단계 1 (blank)
  await openWithCard(page, 'en:w:evolve:meaning_recall', 'evolve');
  await expect(page.getByTestId('card-scene')).toBeVisible();
  // evolve 의 기본 고리는 시각화(h2)이고 첫 번째 고리(어근 h1)가 아니므로 실마리 줄은 그리지 않는다
  await expect(page.getByTestId('hint1')).toHaveCount(0);
  await expect(page.getByTestId('hint2')).toHaveCount(0);
  await expect(page.getByTestId('hint-btn')).toHaveText('힌트 보기');
  await expect(page.getByTestId('reveal-btn')).toBeVisible();
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint2')).toBeVisible();
  await expect(page.getByTestId('hint-btn')).toHaveText('정답 보기');
  await expect(page.getByTestId('reveal-btn')).toHaveCount(0);
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('card-meaning')).toBeVisible();

});

test('힌트 사다리: unique 는 2단계 뒤 "정답 보기", 뒷면에 뉘앙스 박스', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWithCard(page, 'en:w:unique:meaning_recall', 'unique');
  await expect(page.getByTestId('hint-btn')).toHaveText('힌트 보기');
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint2')).toBeVisible();
  await expect(page.getByTestId('hint3')).toHaveCount(0);
  await expect(page.getByTestId('hint-btn')).toHaveText('힌트 하나 더');
  await expect(page.getByTestId('reveal-btn')).toBeVisible();
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint3')).toBeVisible();
  await expect(page.getByTestId('hint-btn')).toHaveText('정답 보기');
  await expect(page.getByTestId('reveal-btn')).toHaveCount(0);
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('card-meaning')).toBeVisible();
  await expect(page.getByTestId('nuance-box')).toBeVisible();
});

test('평가 기록: 힌트 사용=Hard, 힌트 없이 알아요=Good/Easy, 모르겠어요=Again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWithCard(page, 'en:w:evolve:meaning_recall', 'evolve');
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint2')).toBeVisible();
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^2 \/ /);
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^3 \/ /);
  await page.getByTestId('rate-dunno').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^4 \/ /);
  await page.getByTestId('rate-know').click(); // 세 번째 평가까지 저장되게 하는 4번째 평가
  await expect.poll(async () => (await reviewLog(page)).length).toBe(3);
  const rows = await reviewLog(page);
  expect(rows).toHaveLength(3);
  rows.forEach((r) => expect([1, 2, 3, 4]).toContain(r.rating));
  expect(rows[0]).toMatchObject({ rating: 2, hints_used: 1 });
  expect([3, 4]).toContain(rows[1].rating);
  expect(rows[1].hints_used).toBe(0);
  expect(rows[2]).toMatchObject({ rating: 1, hints_used: 0 });
});

test('하단 화살표 탭으로 평가, 코치는 ?e2e=1 에서 안 보임', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('swipe-coach')).toHaveCount(0);
  await expect(page.getByTestId('rate-dunno')).toContainText('← 모르겠어요');
  await expect(page.getByTestId('rate-know')).toContainText('알아요 →');
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^2 \/ /);
  expect(await reviewLog(page)).toHaveLength(0); // 방금 평가는 쥐고 있다가 다음 평가 때 저장
  await page.getByTestId('rate-know').click();
  await expect.poll(async () => (await reviewLog(page)).length).toBe(1);
  await expect(page.getByTestId('swipe-coach')).toHaveCount(0);
});

test('스와이프 코치: 처음 3회차만 보이고 첫 평가 뒤 사라진다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('swipe-coach')).toBeVisible();
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^2 \/ /);
  await expect(page.getByTestId('swipe-coach')).toHaveCount(0);
  for (let entry = 2; entry <= 3; entry++) {
    await page.reload();
    await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('swipe-coach')).toBeVisible();
  }
  await page.reload(); // 4회차
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('swipe-coach')).toHaveCount(0);
});


test('학습 10장 → review_log 10행, 몰랐다 카드는 끝에 연습(기록 안 함)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  const total = Number((await progress(page)).split('/')[1]);
  expect(total).toBeGreaterThanOrEqual(10);

  for (const [i, p] of plan.entries()) {
    await expect(page.getByTestId('study-progress')).toHaveText(`${i + 1} / ${total + plan.slice(0, i).filter((x) => !x.knew).length}`);
    // 카드마다 힌트 단계 수가 다르다(hints[] 길이). 남은 단계가 없으면(버튼이 "정답 보기") 멈춘다.
    await expect(page.getByTestId('card-word')).toBeVisible();
    let opened = 0;
    for (let h = 0; h < p.hints; h++) {
      if ((await page.getByTestId('hint-btn').innerText()).trim() === '정답 보기') break;
      await page.getByTestId('hint-btn').click();
      opened++;
    }
    for (let h = 1; h <= opened; h++) await expect(page.getByTestId(`hint${h + 1}`)).toBeVisible();
    used.push(opened);
    if (i === 2) await page.screenshot({ path: 'test-results/study-front-hints.png' });
    if (i === 4) {
      // 정답 보고 두 번째 고리 고르기 → chosen hook 이 기록된다
      // 남은 단계가 없으면 reveal-btn 이 없고 hint-btn 이 "정답 보기"다
      if (await page.getByTestId('reveal-btn').count()) await page.getByTestId('reveal-btn').click();
      else await page.getByTestId('hint-btn').click();
      await expect(page.getByTestId('hook-option')).toHaveCount(1); // 처음엔 고른 고리 하나만
      await expect(page.getByTestId('hook-option').nth(0)).toContainText('내 고리');
      await page.getByTestId('hook-more').click();
      await page.getByTestId('hook-option').nth(1).click();
      await expect(page.getByTestId('hook-option').nth(1)).toContainText('내 고리'); // 강조만 옮겨 가고 자리는 그대로
      await expect(page.getByTestId('hook-option').nth(0)).not.toContainText('내 고리');
      await page.screenshot({ path: 'test-results/study-back.png' });
    }
    await page.getByTestId(p.knew ? 'rate-know' : 'rate-dunno').click();
  }

  // 10번째 평가는 다음 평가 때 저장된다
  await expect.poll(async () => (await reviewLog(page)).length).toBe(9);
  await page.getByTestId('rate-know').click();
  await expect.poll(async () => (await reviewLog(page)).length).toBe(10);
  const rows = await reviewLog(page);
  rows.forEach((r, i) => {
    const p = plan[i];
    expect(r.source).toBe('study');
    expect(r.hints_used).toBe(used[i]);
    expect(r.rating).toBe(expected(p.knew, used[i], r.response_ms));
    expect(r.response_ms).toBeGreaterThanOrEqual(0);
  });
  expect(new Set(rows.map((r) => r.card_id)).size).toBe(10);
  expect(rows[4].hook_id).toMatch(/#h\d+$/);

  // 남은 본 회차 카드는 모두 알았다 → 그 뒤 연습 카드(몰랐다 했던 것)가 나온다
  const againIds = rows.filter((r) => r.rating === 1).map((r) => r.card_id);
  for (let i = 11; i < total; i++) {
    await expect(page.getByTestId('study-progress')).toHaveText(new RegExp(`^${i + 1} / `));
    await page.getByTestId('rate-know').click();
  }
  await expect.poll(async () => (await reviewLog(page)).length).toBe(total - 1); // 마지막 본 회차 평가는 아직 쥐고 있다
  for (let k = 0; k < againIds.length; k++) {
    await expect(page.getByTestId('study-progress')).toHaveText(`${total + k + 1} / ${total + againIds.length}`);
    await expect(page.getByTestId('practice-badge')).toBeVisible();
    await page.getByTestId('rate-dunno').click();
  }
  await expect(page.getByTestId('study-done')).toBeVisible();
  expect((await reviewLog(page)).length).toBe(total);
  for (const id of ['done-count', 'done-missed', 'done-tomorrow', 'done-forest', 'done-home']) await expect(page.getByTestId(id)).toBeVisible();
});

test('되돌리기: 평가 → 되돌리기 → 같은 단어가 앞면 → 화면을 떠나도 기록 0건', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('undo-rate')).toHaveCount(0);
  const word = await page.getByTestId('card-word').innerText();
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^2 \/ /);
  await expect(page.getByTestId('undo-rate')).toBeVisible();
  await page.screenshot({ path: 'test-results/study-undo.png' });
  await page.getByTestId('undo-rate').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^1 \/ /);
  await expect(page.getByTestId('card-word')).toHaveText(word);
  await expect(page.getByTestId('undo-rate')).toHaveCount(0);
  await page.goto('/settings?e2e=1'); // 화면 떠남
  await expect(page.getByTestId('backup-export')).toBeVisible({ timeout: 30_000 });
  expect(await reviewLog(page)).toHaveLength(0);
});

test('되돌리지 않고 화면을 떠나면 마지막 평가가 저장된다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^2 \/ /);
  expect(await reviewLog(page)).toHaveLength(0);
  await page.goto('/settings?e2e=1'); // 페이지 떠남(pagehide)
  await expect(page.getByTestId('backup-export')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await reviewLog(page)).length).toBe(1);
});

/** 하루 새 카드를 5장으로 줄이고 학습을 시작해, 마지막 카드 앞(앞면)까지 간다. 마지막 카드의 단어를 돌려준다. */
async function toLastCard(page: Page, seedEvolve = false) {
  await page.goto('/settings?e2e=1');
  await expect(page.getByTestId('perday-value')).toHaveText('20장', { timeout: 30_000 });
  for (let i = 0; i < 3; i++) await page.getByTestId('perday-minus').click();
  await expect(page.getByTestId('perday-value')).toHaveText('5장');
  if (seedEvolve) {
    await page.evaluate(() => (window as unknown as { __srsDebug: { seedUserCard: (i: string, p: object) => void } }).__srsDebug.seedUserCard('en:w:evolve:meaning_recall', {}));
  }
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  const total = Number((await progress(page)).split('/')[1]);
  for (let i = 1; i < total; i++) {
    await expect(page.getByTestId('study-progress')).toHaveText(new RegExp(`^${i} / `));
    await page.getByTestId('rate-know').click();
  }
  await expect(page.getByTestId('study-progress')).toHaveText(new RegExp(`^${total} / `));
  return page.getByTestId('card-word').innerText();
}

test('완료 화면: 마지막 카드 평가 → 완료 화면 → 되돌리기 → 같은 단어가 앞면', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const word = await toLastCard(page);
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-done')).toBeVisible();
  for (const id of ['done-count', 'done-missed', 'done-tomorrow', 'done-forest', 'done-home', 'done-grown']) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.getByTestId('done-count')).toHaveText('5장');
  await expect(page.getByTestId('done-missed')).toHaveText('모두 기억하고 있어요');
  await expect(page.getByTestId('done-tomorrow')).toHaveText(/^내일 [1-9]\d*장쯤 만나요$/);
  await expect(page.getByTestId('undo-rate')).toBeVisible();
  await page.screenshot({ path: 'test-results/study-done.png' });
  await page.getByTestId('undo-rate').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^5 \/ 5$/);
  await expect(page.getByTestId('card-word')).toHaveText(word);
});

test('완료 화면: 홈으로 → 홈의 오늘 할 일 끝', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await toLastCard(page);
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-done')).toBeVisible();
  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('home-hero')).toContainText('오늘 할 일 끝', { timeout: 30_000 });
});

test('완료 화면: 상자가 올라간 단어가 있으면 내 숲 보러 가기가 그 단어를 연다', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const word = await toLastCard(page, true);
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-done')).toBeVisible();
  await expect(page.getByTestId('done-grown')).toContainText('evolve');
  await expect(page.getByTestId('done-forest')).toHaveText('내 숲 보러 가기');
  await page.getByTestId('done-forest').click();
  await expect(page.getByTestId('palace-sheet')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('palace-sheet')).toContainText('evolve');
  expect(word).toBeTruthy();
});

// 7차 N3: 완료 화면의 '내일 N장쯤' = 시계를 다음 학습일(한국 새벽 4시 경계)로 돌린 홈의 장수.
// setFixedTime 은 Date 만 고정하고 타이머는 그대로 돌린다(DB 작업 스레드 대기와 충돌하지 않게).
test('완료 화면: 내일 N장쯤 = 다음 학습일 아침·저녁의 홈 장수', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-07T22:00:00+09:00'));
  await toLastCard(page);
  await page.getByTestId('rate-dunno').click(); // 마지막 카드 몰랐다 → 연습 카드
  await expect(page.getByTestId('practice-badge')).toBeVisible();
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-done')).toBeVisible();
  await expect(page.getByTestId('done-missed')).toHaveText('1장은 곧 다시 만나요');
  const m = /^내일 (\d+)장쯤 만나요$/.exec((await page.getByTestId('done-tomorrow').innerText()).trim());
  expect(m).not.toBeNull();
  const n = Number(m![1]);
  expect(n).toBe(1 + 5); // 몰랐던 1장 + 새 카드 5장
  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('home-hero')).toContainText('오늘 할 일 끝', { timeout: 30_000 });
  for (const t of ['2026-12-08T08:00:00+09:00', '2026-12-08T23:00:00+09:00', '2026-12-09T03:30:00+09:00']) {
    await page.clock.setFixedTime(new Date(t));
    await page.goto('/?e2e=1');
    await expect(page.getByTestId('home-hero')).toContainText(`오늘 ${n}장만`, { timeout: 30_000 });
  }
});

// 7차 F5: 새벽 1시의 '오늘'은 전날 저녁과 같은 학습일 — 홈의 오늘 할 양·연속 일수, 완료 화면의 오늘 N장.
test('새벽 1시: 어제 저녁 22시 학습을 같은 날로 센다(홈·완료 화면)', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-07T22:00:00+09:00'));
  await toLastCard(page); // 하루 새 카드 5장
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-done')).toBeVisible();
  await expect(page.getByTestId('done-count')).toHaveText('5장');
  await page.getByTestId('done-home').click();
  await expect(page.getByTestId('home-hero')).toContainText('오늘 할 일 끝', { timeout: 30_000 });

  await page.clock.setFixedTime(new Date('2026-12-08T01:00:00+09:00'));
  await page.goto('/?e2e=1');
  // 22시에 새 카드 5장을 이미 들였으므로(같은 학습일) 오늘 새 카드는 0
  await expect(page.getByTestId('home-hero')).toContainText('오늘 할 일 끝', { timeout: 30_000 });
  await expect(page.getByTestId('home-streak')).toContainText('1일째');
  // 한도를 10장으로 올리면 남은 5장만 → 다 하면 완료 화면 '오늘 10장'
  await page.goto('/settings?e2e=1');
  await expect(page.getByTestId('perday-value')).toHaveText('5장', { timeout: 30_000 });
  await page.getByTestId('perday-plus').click();
  await expect(page.getByTestId('perday-value')).toHaveText('10장');
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('home-breakdown')).toHaveText('복습 0장 · 새 카드 5장', { timeout: 30_000 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-progress')).toHaveText(/^1 \/ 5$/, { timeout: 30_000 });
  for (let i = 1; i <= 5; i++) {
    await expect(page.getByTestId('study-progress')).toHaveText(new RegExp(`^${i} / 5$`));
    await page.getByTestId('rate-know').click();
  }
  await expect(page.getByTestId('study-done')).toBeVisible();
  await expect(page.getByTestId('done-count')).toHaveText('10장');
});

test('완료 화면: 작은 화면(320×568)에서도 두 버튼이 보인다', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 568 });
  await toLastCard(page);
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-done')).toBeVisible();
  await expect(page.getByTestId('done-forest')).toBeInViewport();
  await expect(page.getByTestId('done-home')).toBeInViewport();
  await page.screenshot({ path: 'test-results/study-done-320.png' });
});

for (const w of [390, 320]) {
  test(`연습 카드: 연습 배지와 되돌리기가 가로로 겹치지 않는다(${w})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: 844 });
    await page.goto('/settings?e2e=1');
    await expect(page.getByTestId('perday-value')).toBeVisible({ timeout: 30_000 });
    for (let i = 0; i < 4; i++) await page.getByTestId('perday-minus').click(); // 하루 새 카드 0장
    await expect(page.getByTestId('perday-value')).toHaveText('0장');
    await page.evaluate(() => (window as unknown as { __srsDebug: { seedUserCard: (i: string, p: object) => void } }).__srsDebug.seedUserCard('en:w:evolve:meaning_recall', {}));
    await page.goto('/study?e2e=1');
    await expect(page.getByTestId('card-word')).toHaveText('evolve', { timeout: 30_000 });
    await expect(page.getByTestId('study-progress')).toHaveText(/^1 \/ 1$/);
    await page.getByTestId('rate-dunno').click(); // 마지막 카드를 몰랐다 → 바로 연습 카드
    await expect(page.getByTestId('practice-badge')).toBeVisible();
    await expect(page.getByTestId('undo-rate')).toBeVisible();
    const a = (await page.getByTestId(`practice-badge`).boundingBox())!;
    const b = (await page.getByTestId('undo-rate').boundingBox())!;
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    await page.screenshot({ path: `test-results/study-practice-undo-${w}.png` });
  });
}
