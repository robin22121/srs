// 학습 회차를 도는 화면 시험의 공용 도우미. 새 흐름(새 뜻 카드는 소개 → '다음' → … → 확인에서 평가)을 한곳에서 처리한다.
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

export interface LogRow { card_id: string; rating: number; hints_used: number; response_ms: number; source: string; hook_id: string | null; layer: string }

type Dbg = { reviewLog: () => unknown[]; seedUserCard: (id: string, p: object) => void };

export const reviewLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { __srsDebug: Dbg }).__srsDebug.reviewLog()) as Promise<LogRow[]>;

export const progress = async (page: Page) => (await page.getByTestId('study-progress').innerText()).trim();

/** 진행 표시가 before 와 달라지거나(다음 항목) 완료 화면이 뜰 때까지 기다린다. */
async function waitMoved(page: Page, before: string) {
  await expect.poll(async () => {
    if (await page.getByTestId('study-done').count()) return true;
    const p = page.getByTestId('study-progress');
    return (await p.count()) > 0 && (await p.innerText()).trim() !== before;
  }).toBe(true);
}

/** 지금 항목이 소개 면이면 true(평가 줄 대신 '다음'이 있다). 소개든 평가 면이든 뜰 때까지 기다린 뒤 본다. */
export async function onIntro(page: Page): Promise<boolean> {
  await expect(page.getByTestId('intro-next').or(page.getByTestId('rate-know'))).toBeVisible({ timeout: 30_000 });
  return (await page.getByTestId('intro-next').count()) > 0;
}

/** 소개 면이면 '다음'을 눌러 평가 면이 나올 때까지 넘긴다. 넘긴 소개 수를 돌려준다. */
export async function passIntros(page: Page): Promise<number> {
  let n = 0;
  while (await onIntro(page)) {
    const before = await progress(page);
    await page.getByTestId('intro-next').click();
    await waitMoved(page, before);
    n++;
  }
  return n;
}

/** 지금 평가 면의 카드를 그대로 평가하고 다음 항목이 뜰 때까지 기다린다(소개 넘기기 없음). */
export async function rateHere(page: Page, knew: boolean) {
  const before = await progress(page);
  await page.getByTestId(knew ? 'rate-know' : 'rate-dunno').click();
  await waitMoved(page, before);
}

/** 소개를 넘기고 지금 카드를 평가한 뒤 다음 항목이 뜰 때까지 기다린다. */
export async function rate(page: Page, knew: boolean) {
  await passIntros(page);
  const before = await progress(page);
  await page.getByTestId(knew ? 'rate-know' : 'rate-dunno').click();
  await waitMoved(page, before);
}

/** 완료 화면이 뜰 때까지 소개는 넘기고 나머지는 모두 '알아요'. 넘긴 소개 수를 돌려준다. */
export async function finishSession(page: Page): Promise<number> {
  let intros = 0;
  for (;;) {
    await expect(page.getByTestId('intro-next').or(page.getByTestId('rate-know')).or(page.getByTestId('study-done'))).toBeVisible({ timeout: 30_000 });
    if (await page.getByTestId('study-done').count()) return intros;
    if (await page.getByTestId('intro-next').count()) intros += await passIntros(page);
    else await rate(page, true);
  }
}

/** 마지막 항목(진행 표시 n / n)의 평가 면까지 소개를 넘기고 '알아요'로 간다. 마지막 카드의 단어를 돌려준다. */
export async function toLastItem(page: Page): Promise<string> {
  for (;;) {
    await passIntros(page);
    const [n, t] = (await progress(page)).split('/').map((x) => Number(x.trim()));
    if (n === t) return page.getByTestId('card-word').innerText();
    await rate(page, true);
  }
}

/** 카드들을 '이미 배운 카드(다음 복습은 먼 미래)'로 시드하고 학습 화면을 다시 연다(대표 카드를 빼거나 특정 카드를 맨 앞에 둘 때). */
export async function seedAndOpen(page: Page, cardIds: string[], patch: object = { due: new Date(Date.now() + 30 * 86_400_000).toISOString() }) {
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(([ids, p]) => {
    const d = (window as unknown as { __srsDebug: Dbg }).__srsDebug;
    for (const id of ids as string[]) d.seedUserCard(id, p as object);
  }, [cardIds, patch] as const);
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('card-word')).toBeVisible({ timeout: 30_000 });
}

/** 대표 카드 3장(era·glance·harvest)의 카드 id. */
export const FEATURED_IDS = ['era', 'glance', 'harvest'].map((x) => `en:w:${x}:meaning_recall`);
