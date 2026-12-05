// 홈 화면의 순수 계산: 연속 학습일, 오늘 할 양 분해.
import { studyDay, studyDayOfIso, type UserCard } from '../engine';

/**
 * 연속 학습일(학습일 기준 — 한국 새벽 4시 경계). 오늘 기록이 있으면 오늘부터, 없으면 어제부터 거꾸로 센다
 * (아직 오늘 안 했다고 연속이 끊긴 것은 아님).
 */
export function streakDays(reviewedAtIso: readonly string[], now: Date): number {
  const days = new Set(reviewedAtIso.map(studyDayOfIso));
  let d = studyDay(now.getTime());
  if (!days.has(d)) d--;
  let n = 0;
  while (days.has(d)) { n++; d--; }
  return n;
}

export const STREAK_MILESTONES: readonly number[] = [3, 7, 14, 30, 50, 100];
export const STREAK_CELEBRATED_KEY = 'streak_celebrated';

/**
 * 이번 회차로 연속 학습일이 특별한 날(3·7·14·30·50·100일)에 닿았으면 설정에 남길 표식("연속 시작 학습일:일수")을, 아니면 null.
 * 이미 같은 표식이 남아 있으면(같은 날 두 번째 회차) null. 연속이 끊겼다 새로 시작해 같은 일수에 닿으면 시작일이 달라 다시 띄운다.
 */
export function streakCelebration(streak: number, today: number, shown: string | null): string | null {
  if (!STREAK_MILESTONES.includes(streak)) return null;
  const mark = `${today - streak + 1}:${streak}`;
  return mark === shown ? null : mark;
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
