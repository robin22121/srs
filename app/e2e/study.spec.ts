import { expect, test, type Page } from '@playwright/test';

// W8 완료 확인: 학습 시작 → 10장 평가 → review_log 10행, hints_used·rating 매핑 정확.
// 이어서 '몰랐다' 카드가 회차 끝 연습으로 다시 나오고, 연습은 review_log 를 쓰지 않는지 확인한다.

interface LogRow { card_id: string; rating: number; hints_used: number; response_ms: number; source: string; hook_id: string | null; layer: string }

const reviewLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { __srsDebug: { reviewLog: () => unknown[] } }).__srsDebug.reviewLog()) as Promise<LogRow[]>;

/** 엔진 규칙(§2.3)을 테스트 쪽에서 독립적으로 적은 것. */
const expected = (knew: boolean, hints: number, ms: number) => (!knew ? 1 : hints > 0 ? 2 : ms < 3000 ? 4 : 3);

// 카드 i 의 계획: 힌트 수, 알았다 여부
const plan = Array.from({ length: 10 }, (_, i) => ({ hints: i % 3, knew: i % 4 !== 1 }));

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
  await expect.poll(async () => (await reviewLog(page)).map((r) => r.rating)).toEqual([1, 4]);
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
    for (let h = 0; h < p.hints; h++) await page.getByTestId('hint-btn').click();
    if (p.hints >= 1) await expect(page.getByTestId('hint1')).toBeVisible();
    if (p.hints >= 2) await expect(page.getByTestId('hint2')).toBeVisible();
    if (i === 2) await page.screenshot({ path: 'test-results/study-front-hints.png' });
    if (i === 4) {
      // 정답 보고 두 번째 고리 고르기 → chosen hook 이 기록된다
      await page.getByTestId('reveal-btn').click();
      await page.getByTestId('hook-option').nth(1).click();
      await page.screenshot({ path: 'test-results/study-back.png' });
    }
    await page.getByTestId(p.knew ? 'rate-know' : 'rate-dunno').click();
  }

  await expect.poll(async () => (await reviewLog(page)).length).toBe(10);
  const rows = await reviewLog(page);
  rows.forEach((r, i) => {
    const p = plan[i];
    expect(r.source).toBe('study');
    expect(r.hints_used).toBe(p.hints);
    expect(r.rating).toBe(expected(p.knew, p.hints, r.response_ms));
    expect(r.response_ms).toBeGreaterThanOrEqual(0);
  });
  expect(new Set(rows.map((r) => r.card_id)).size).toBe(10);
  expect(rows[4].hook_id).toMatch(/#h2$/);

  // 남은 본 회차 카드는 모두 알았다 → 그 뒤 연습 카드(몰랐다 했던 것)가 나온다
  const againIds = rows.filter((r) => r.rating === 1).map((r) => r.card_id);
  for (let i = 10; i < total; i++) {
    await expect(page.getByTestId('study-progress')).toHaveText(new RegExp(`^${i + 1} / `));
    await page.getByTestId('rate-know').click();
  }
  await expect.poll(async () => (await reviewLog(page)).length).toBe(total);
  for (let k = 0; k < againIds.length; k++) {
    await expect(page.getByTestId('study-progress')).toHaveText(`${total + k + 1} / ${total + againIds.length}`);
    await expect(page.getByTestId('practice-badge')).toBeVisible();
    await page.getByTestId('rate-dunno').click();
  }
  await expect(page.getByTestId('study-done')).toBeVisible();
  expect((await reviewLog(page)).length).toBe(total);
});
