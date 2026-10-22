// 홈 화면의 순수 계산: 연속 학습일, 오늘 할 양 분해.
import type { UserCard } from '../engine';

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * 연속 학습일(로컬 날짜 기준). 오늘 기록이 있으면 오늘부터, 없으면 어제부터 거꾸로 센다
 * (아직 오늘 안 했다고 연속이 끊긴 것은 아님).
 */
export function streakDays(reviewedAtIso: readonly string[], now: Date): number {
  const days = new Set(reviewedAtIso.map((s) => dayKey(new Date(s))));
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export interface TodayCounts { due: number; fresh: number; pool: number; total: number }

/** 세션 id 목록을 복습(due)·새 카드·easy_pool 로 나눈다. */
export function todayCounts(ids: readonly string[], cards: readonly UserCard[]): TodayCounts {
  const by = new Map(cards.map((c) => [c.card_id, c]));
  let due = 0, fresh = 0, pool = 0;
  for (const id of ids) {
    const st = by.get(id)?.state;
    if (st === 'new') fresh++;
    else if (st === 'easy_pool') pool++;
    else due++;
  }
  return { due, fresh, pool, total: ids.length };
}
