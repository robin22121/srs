/**
 * 세션 대기열: 기한 지난 복습(학습일 오름차순, 같은 학습일은 고정 섞기) → 새 카드(입력 순, 하루 한도) → 같은 단어 떼기 → easy_pool을 10장 중 1장 섞음.
 * easy_pool 순환 순서 = last_review 오름차순(안 본 카드 먼저) → 맞히면 last_review가 갱신되어 맨 뒤로 간다.
 */
import { clampNewCards } from './clampNewCards';
import type { UserCard } from './review';
import { isDueOn, studyDay, studyDayOfIso } from './studyDay';

/** 이 간격마다 1장을 easy_pool에서 꺼낸다 (10장 중 1장). */
export const EASY_POOL_EVERY = 10;
/** 같은 단어의 카드는 이 장수 안에 다시 나오지 않게 뗀다. */
export const SAME_NOTE_GAP = 5;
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

/** 고정 섞기용 32비트 해시(FNV-1a). */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** card_id에서 카드 종류(마지막 ':' 뒤)를 뗀 단어(note) 식별자. ':'가 없으면 id 전체. */
export function noteOfCardId(cardId: string): string {
  const i = cardId.lastIndexOf(':');
  return i < 0 ? cardId : cardId.slice(0, i);
}

/** 앞 SAME_NOTE_GAP장 안에 같은 단어가 있으면 뒤로 미룬다(탐욕). 전부 걸리면 원래 순서대로 낸다. */
function separateSameNote(ids: readonly string[]): string[] {
  const rest = [...ids];
  const out: string[] = [];
  while (rest.length > 0) {
    const recent = new Set(out.slice(-SAME_NOTE_GAP).map(noteOfCardId));
    let k = rest.findIndex((id) => !recent.has(noteOfCardId(id)));
    if (k < 0) k = 0;
    out.push(rest.splice(k, 1)[0]);
  }
  return out;
}

/** 오늘 세션의 card_id 순서. */
export function buildSession(input: SessionInput): string[] {
  const nowMs = input.now.getTime();
  const today = studyDay(nowMs);
  const shuffleKey = new Map<string, number>();
  const keyOf = (id: string) => {
    let k = shuffleKey.get(id);
    if (k === undefined) shuffleKey.set(id, (k = hash32(`${today}|${id}`)));
    return k;
  };
  // 밀린 학습일 먼저, 같은 학습일 안에서는 (오늘 학습일 + card_id) 해시로 고정 섞기.
  const due = input.cards
    .filter((c) => (c.state === 'review' || c.state === 'learning') && c.due !== null && isDueOn(c.due, nowMs))
    .sort(
      (a, b) =>
        studyDayOfIso(a.due!) - studyDayOfIso(b.due!) ||
        keyOf(a.card_id) - keyOf(b.card_id) ||
        (a.card_id < b.card_id ? -1 : a.card_id > b.card_id ? 1 : 0),
    );
  const newLimit = clampNewCards(
    (input.newPerDay ?? DEFAULT_NEW_PER_DAY) - (input.newIntroducedToday ?? 0),
    Number.MAX_SAFE_INTEGER,
  );
  const fresh = input.cards.filter((c) => c.state === 'new').slice(0, newLimit);
  const main = separateSameNote([...due, ...fresh].map((c) => c.card_id));

  const pool = easyPoolOrder(input.cards).map((c) => c.card_id);
  const out: string[] = [];
  let p = 0;
  for (const id of main) {
    out.push(id);
    if ((out.length + 1) % EASY_POOL_EVERY === 0 && p < pool.length) out.push(pool[p++]);
  }
  return out;
}
