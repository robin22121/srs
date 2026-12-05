/**
 * 세션 대기열: 기한 지난 복습(due 오름차순) → 새 카드(입력 순, 하루 한도) → easy_pool을 10장 중 1장 섞음.
 * easy_pool 순환 순서 = last_review 오름차순(안 본 카드 먼저) → 맞히면 last_review가 갱신되어 맨 뒤로 간다.
 */
import { clampNewCards } from './clampNewCards';
import type { UserCard } from './review';
import { isDueOn } from './studyDay';

/** 이 간격마다 1장을 easy_pool에서 꺼낸다 (10장 중 1장). */
export const EASY_POOL_EVERY = 10;
/** 하루 새 카드 기본 한도. */
export const DEFAULT_NEW_PER_DAY = 20;

export interface SessionInput {
  /** 학습 대상 카드 전부. state='new' 카드는 이 배열 순서가 곧 도입 순서(호출자가 진단 P 순으로 정렬). */
  cards: readonly UserCard[];
  now: Date;
  newPerDay?: number;
  /** 오늘 이미 도입한 새 카드 수. */
  newIntroducedToday?: number;
}

export function easyPoolOrder(cards: readonly UserCard[]): UserCard[] {
  return cards
    .filter((c) => c.state === 'easy_pool')
    .sort((a, b) => {
      if (a.last_review !== b.last_review) {
        if (a.last_review === null) return -1;
        if (b.last_review === null) return 1;
        return Date.parse(a.last_review) - Date.parse(b.last_review);
      }
      return a.card_id < b.card_id ? -1 : a.card_id > b.card_id ? 1 : 0;
    });
}

/** 오늘 세션의 card_id 순서. */
export function buildSession(input: SessionInput): string[] {
  const nowMs = input.now.getTime();
  const due = input.cards
    .filter((c) => (c.state === 'review' || c.state === 'learning') && c.due !== null && isDueOn(c.due, nowMs))
    .sort((a, b) => Date.parse(a.due!) - Date.parse(b.due!) || (a.card_id < b.card_id ? -1 : a.card_id > b.card_id ? 1 : 0));
  const newLimit = clampNewCards(
    (input.newPerDay ?? DEFAULT_NEW_PER_DAY) - (input.newIntroducedToday ?? 0),
    Number.MAX_SAFE_INTEGER,
  );
  const fresh = input.cards.filter((c) => c.state === 'new').slice(0, newLimit);
  const main = [...due, ...fresh].map((c) => c.card_id);

  const pool = easyPoolOrder(input.cards).map((c) => c.card_id);
  const out: string[] = [];
  let p = 0;
  for (const id of main) {
    out.push(id);
    if ((out.length + 1) % EASY_POOL_EVERY === 0 && p < pool.length) out.push(pool[p++]);
  }
  return out;
}
