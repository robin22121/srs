import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { classifyNotes, type DiagPoolItem } from '../src/engine/diagnosis';

// W7 완료 확인: 수준 선택 → 10문항 → 학습 대상 목록 생성(수 > 0), diagnosis 행 저장,
// source=diagnosis review_log(문항 10 + easy 수), 학습 첫 카드 = 학습 대상 1순위 note 의 뜻 카드.

interface LogRow { card_id: string; rating: number; source: string }
interface DiagRow { level_chosen: string; theta: number; items_json: string }
type Debug = { reviewLog: () => LogRow[]; diagnoses: () => DiagRow[]; userCards: () => { card_id: string; state: string }[] };

const debug = (page: Page, key: keyof Debug) =>
  page.evaluate((k) => (window as unknown as { __srsDebug: Record<string, () => unknown> }).__srsDebug[k](), key);
const reviewLog = (page: Page) => debug(page, 'reviewLog') as Promise<LogRow[]>;

/** 앱과 같은 번들의 note 풀(덱 → note 순). */
function notePool(): DiagPoolItem[] {
  const db = new DatabaseSync(join(__dirname, '../assets/content/content.db'), { readOnly: true });
  return db.prepare(`SELECT n.id AS noteId, n.difficulty_b AS b FROM note n JOIN deck d ON d.id = n.deck_id
    WHERE n.subject_id = 'en' ORDER BY d.sort, n.sort_key, n.id`).all() as unknown as DiagPoolItem[];
}

test('수준 선택 → 10문항 → 학습 대상 생성·진단 저장 → 학습 순서 반영', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/diagnosis?e2e=1');
  await page.getByTestId('diag-go').click();

  for (let i = 0; i < 10; i++) {
    await expect(page.getByTestId('diag-progress')).toHaveText(`${i + 1} / 10`);
    if (i === 0) await page.screenshot({ path: 'test-results/diagnosis-question.png' });
    // 짝수 문항은 보기 첫째(맞을 수도 틀릴 수도), 홀수는 모르겠어요
    if (i % 2 === 0) await page.getByTestId('diag-choice').first().click();
    else await page.getByTestId('diag-dunno').click();
  }

  await expect(page.getByTestId('diag-result')).toBeVisible();
  await page.screenshot({ path: 'test-results/diagnosis-result.png' });
  const targets = Number(await page.getByTestId('diag-targets').innerText());
  const easy = Number(await page.getByTestId('diag-easy').innerText());
  expect(targets).toBeGreaterThan(0);

  const diags = await debug(page, 'diagnoses') as DiagRow[];
  expect(diags).toHaveLength(1);
  expect(diags[0].level_chosen).toBe('en:s1');
  expect(Number.isFinite(diags[0].theta)).toBe(true);
  const items = JSON.parse(diags[0].items_json) as { noteId: string; b: number; correct: boolean; picked: number | null }[];
  expect(items).toHaveLength(10);
  expect(new Set(items.map((x) => x.noteId)).size).toBe(10);
  expect(items.filter((x) => x.picked === null).every((x) => !x.correct)).toBe(true);

  const logs = await reviewLog(page);
  expect(logs.every((l) => l.source === 'diagnosis')).toBe(true);
  expect(logs.length).toBe(10 + easy);
  expect(logs.filter((l) => l.rating === 4).length).toBe(easy);
  const pool = (await debug(page, 'userCards') as { card_id: string; state: string }[]).filter((u) => u.state === 'easy_pool');
  expect(pool.length).toBe(easy);

  // 엔진으로 독립 재계산한 학습 대상 수 = 화면 표시
  const cls = classifyNotes(notePool(), diags[0].theta, items.map(({ noteId, b, correct }) => ({ noteId, b, correct })));
  expect(cls.targets.length).toBe(targets);

  // 학습 시작 → 첫 카드 = 학습 대상 1순위 note 의 뜻 카드(첫 카드를 평가해 card_id 확인)
  await page.getByTestId('diag-start-study').click();
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('rate-know').click();
  await expect(page.getByTestId('study-progress')).toHaveText(/^2 \/ /);
  await page.getByTestId('rate-know').click(); // 첫 평가는 다음 평가 때 저장된다
  await expect.poll(async () => (await reviewLog(page)).filter((l) => l.source === 'study').length).toBe(1);
  const first = (await reviewLog(page)).find((l) => l.source === 'study')!;
  expect(first.card_id).toBe(`${cls.targets[0].noteId}:meaning_recall`);
});
