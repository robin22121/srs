// 학습 화면의 순수 로직: 학습 대상 카드 고르기, 회차 대기열(끝에 '몰랐다' 연습), 응답 시간.
import type { Card } from '../../db/content';
import type { UserCard as DbUserCard } from '../../db/user';
import { MAX_HINTS, newUserCard, type UserCard } from '../../engine';

/**
 * 학습 대상 카드(user_card 상태 포함). 순서 = 입력 cards 순서(덱 → note → 카드).
 * - 층 열림: note 의 meaning 카드 상자(없으면 1) ≥ card.unlock_box 인 카드만. (nuance 카드는 nuance 있는 note 에만 빌드됨)
 * - 이미 user_card 가 있는 카드는 열림과 무관하게 포함, suspended 는 제외.
 */
export function eligibleCards(cards: readonly Card[], userCards: readonly DbUserCard[]): UserCard[] {
  const byId = new Map(userCards.map((u) => [u.card_id, u]));
  const out: UserCard[] = [];
  for (const c of cards) {
    const u = byId.get(c.id);
    if (u) {
      if (u.state !== 'suspended') out.push(u);
      continue;
    }
    const noteBox = byId.get(`${c.note_id}:meaning_recall`)?.box ?? 1;
    if (c.unlock_box <= noteBox) out.push(newUserCard(c.id));
  }
  return out;
}

/**
 * 회차 항목 종류.
 * - review: 평가·기록(이미 배우는 카드, 쉬운 카드, 소개가 없는 새 카드)
 * - intro: 처음 보는 뜻 카드의 소개 면(평가·기록 안 함)
 * - check: 소개한 카드의 확인(복습 면, 평가·기록 = 그 카드의 첫 평가)
 * - practice: '몰랐다' 뒤 회차 끝 연습(기록 안 함)
 */
export type StudyItemKind = 'review' | 'intro' | 'check' | 'practice';
export interface StudyItem { cardId: string; kind: StudyItemKind }

/** 소개와 그 카드의 확인 사이에 둘 다른 항목 수(F-2). */
export const INTRO_GAP = 5;

/** 소개 없이 그대로 평가하는 대기열(보스전 등). */
export const initialQueue = (ids: readonly string[]): StudyItem[] => ids.map((cardId) => ({ cardId, kind: 'review' }));

/**
 * 학습 회차 대기열(F-2·F-5). 회차를 만들 때 한 번에 정하고 진행 중에는 끼워 넣지 않는다.
 * - 상태가 new 인 뜻 카드(:meaning_recall)는 그 자리에 소개, 소개 뒤 다른 항목 INTRO_GAP 개 뒤에 확인(모든 항목을 1개로 센다).
 *   남은 항목이 모자라면 확인은 회차 끝(소개 순서대로). 새 카드가 1장뿐이면 간격 0.
 * - featured(대표 카드)는 소개 바로 뒤에 확인(간격 0).
 * - 그 밖의 카드(복습·쉬운 카드·뜻 카드가 아닌 새 카드)는 review.
 * cards = ids 의 카드 상태(없는 id 는 review 로 둔다).
 */
export function buildStudyQueue(
  ids: readonly string[], cards: readonly Pick<UserCard, 'card_id' | 'state'>[], featured: ReadonlySet<string> = new Set(),
): StudyItem[] {
  const stateOf = new Map(cards.map((c) => [c.card_id, c.state]));
  const out: StudyItem[] = [];
  // 확인 항목을 놓을 out 의 자리(오름차순 유지)
  const pending: { cardId: string; at: number }[] = [];
  const flush = () => {
    while (pending.length && pending[0].at <= out.length) out.push({ cardId: pending.shift()!.cardId, kind: 'check' });
  };
  for (const cardId of ids) {
    flush();
    if (stateOf.get(cardId) === 'new' && cardId.endsWith(':meaning_recall')) {
      out.push({ cardId, kind: 'intro' });
      const at = out.length + (featured.has(cardId) ? 0 : INTRO_GAP);
      let k = pending.length;
      while (k > 0 && pending[k - 1].at > at) k--;
      pending.splice(k, 0, { cardId, at });
      flush();
    } else {
      out.push({ cardId, kind: 'review' });
    }
  }
  for (const p of pending) out.push({ cardId: p.cardId, kind: 'check' });
  return out;
}

/** 평가해 기록을 남기는 항목인가(review·check). */
const isRated = (item: StudyItem) => item.kind === 'review' || item.kind === 'check';

/**
 * 평가 뒤 대기열. 본 회차(review·check)에서 '몰랐다'면 회차 끝에 연습으로 한 번 더(W5 결정: 기록 안 함).
 * 연습·소개 항목은 결과와 무관하게 다시 넣지 않는다.
 */
export function afterRating(queue: readonly StudyItem[], idx: number, knew: boolean): StudyItem[] {
  const item = queue[idx];
  if (!item || !isRated(item) || knew) return [...queue];
  return [...queue, { cardId: item.cardId, kind: 'practice' }];
}

/**
 * afterRating 의 역: 평가를 되돌릴 때 대기열. 본 회차 '몰랐다'였다면 그때 끝에 붙은 연습 항목을 뗀다.
 * (평가 한 번만 되돌리므로 끝의 항목이 방금 붙은 것이다.)
 */
export function undoAfterRating(queue: readonly StudyItem[], idx: number, knew: boolean): StudyItem[] {
  const item = queue[idx];
  if (!item || !isRated(item) || knew) return [...queue];
  return queue.slice(0, -1);
}

export interface StudyStats { logged: number; knew: number; again: number }

/** 기록을 쓴 평가 한 번을 통계에 더한다. */
export const addRatingStats = (s: StudyStats, knew: boolean): StudyStats =>
  ({ logged: s.logged + 1, knew: s.knew + (knew ? 1 : 0), again: s.again + (knew ? 0 : 1) });

/** addRatingStats 의 역. */
export const undoRatingStats = (s: StudyStats, knew: boolean): StudyStats =>
  ({ logged: s.logged - 1, knew: s.knew - (knew ? 1 : 0), again: s.again - (knew ? 0 : 1) });

/**
 * 기록·평가 규칙에 넘기는 힌트 수(F-4): 연 덮인 칸 수 + 본 힌트 사다리 단계를 MAX_HINTS(2)로 자른 값. 스피커는 세지 않는다.
 */
export const hintsUsedOf = (openedCovers: number, ladderSteps: number): 0 | 1 | 2 =>
  Math.min(MAX_HINTS, openedCovers + ladderSteps) as 0 | 1 | 2;

/**
 * 되돌린 카드의 재평가: 되돌리기 전에 정답을 봤을 수 있으므로 Easy 를 막고(firstSeen 취급),
 * 힌트 수는 되돌리기 전 평가의 수보다 적게 남기지 않는다. undoneHints 가 undefined 면 되돌린 적 없는 카드.
 */
export function reratePolicy(
  undoneHints: number | undefined, hints: 0 | 1 | 2, firstSeen: boolean,
): { hintsUsed: 0 | 1 | 2; firstSeen: boolean } {
  if (undoneHints === undefined) return { hintsUsed: hints, firstSeen };
  return { hintsUsed: Math.min(2, Math.max(hints, undoneHints)) as 0 | 1 | 2, firstSeen: true };
}

/** 카드를 되돌렸다고 적는다(되돌린 평가의 힌트 수와 이미 적힌 수 중 큰 값). 새 Map 을 돌려준다. */
export function noteUndone(undone: ReadonlyMap<string, number>, cardId: string, hintsUsed: number): Map<string, number> {
  const m = new Map(undone);
  m.set(cardId, Math.max(m.get(cardId) ?? 0, hintsUsed));
  return m;
}

/** 한 번의 평가가 남긴 상자 변화(완료 화면의 '숲에 새로 자란 것'용). wasNew = 평가 전 상태가 new. */
export interface BoxChange { noteId: string; word: string; boxBefore: number; boxAfter: number; wasNew: boolean }

/**
 * 이번 회차에서 상자가 올라간 단어(올라간 폭 큰 순 → 나중 평가 순)와 처음 배운 카드 수.
 * 처음 배운 카드는 grown 에서 빼고 planted 로만 센다. 같은 단어는 한 번, 가장 높은 상자로.
 */
export function grownInSession(changes: readonly BoxChange[]): { grown: { noteId: string; word: string; box: number }[]; planted: number } {
  const byWord = new Map<string, { noteId: string; box: number; gain: number; last: number }>();
  let planted = 0;
  changes.forEach((c, i) => {
    if (c.wasNew) { planted += 1; return; }
    if (c.boxAfter <= c.boxBefore) return;
    const cur = byWord.get(c.word);
    byWord.set(c.word, {
      noteId: c.noteId, box: Math.max(cur?.box ?? 0, c.boxAfter), gain: Math.max(cur?.gain ?? 0, c.boxAfter - c.boxBefore), last: i,
    });
  });
  const grown = [...byWord.entries()]
    .sort((a, b) => b[1].gain - a[1].gain || b[1].last - a[1].last)
    .map(([word, v]) => ({ noteId: v.noteId, word, box: v.box }));
  return { grown, planted };
}

/** 되돌리기: 방금 모은 상자 변화(마지막 항목)를 뺀다. */
export const undoChange = (changes: readonly BoxChange[]): BoxChange[] => changes.slice(0, -1);

/**
 * 완료 화면의 '오늘 전체' 수(F-8). 오늘 학습 기록에서 서로 다른 카드마다 마지막 평가(reviewed_at 순, 같으면 입력 순)를 본다.
 * - done = 마지막 평가가 '몰랐다'(1)가 아닌 카드 수
 * - noHint = 마지막 평가가 3 이상(힌트 없이 알았다)인 카드 수
 * - missed = 오늘 '몰랐다'로 평가한 적 있는 서로 다른 카드 수(기존 기준 그대로)
 * pending = 아직 저장 전인 마지막 평가(없으면 null) = 그 카드의 마지막 평가. 세는 기준을 바꾸려면 여기만 고친다.
 */
export function doneCounts(
  todayRatings: readonly { card_id: string; rating: number; reviewed_at?: string }[],
  pending: { card_id: string; rating: number } | null,
): { done: number; noHint: number; missed: number } {
  const sorted = todayRatings
    .map((r, i) => ({ r, i }))
    .sort((a, b) => Date.parse(a.r.reviewed_at ?? '0') - Date.parse(b.r.reviewed_at ?? '0') || a.i - b.i)
    .map(({ r }) => r);
  const all = pending ? [...sorted, pending] : sorted;
  const last = new Map<string, number>();
  for (const r of all) last.set(r.card_id, r.rating);
  const finals = [...last.values()];
  return {
    done: finals.filter((v) => v !== 1).length,
    noHint: finals.filter((v) => v >= 3).length,
    missed: new Set(all.filter((r) => r.rating === 1).map((r) => r.card_id)).size,
  };
}

/** review_log 를 쓰는 항목인가(review·check 만. 소개·연습은 쓰지 않는다). */
export const writesLog = isRated;

/** 응답 시간: 카드가 보인 때부터 처음 답을 드러낸 때(뒤집기·보기 선택·평가 중 먼저)까지. */
export function responseMs(shownAt: number, revealedAt: number | null, ratedAt: number): number {
  return Math.max(0, Math.round((revealedAt ?? ratedAt) - shownAt));
}

/** engine UserCard → user.db 행(updated_at 필수). */
export function toDbUserCard(c: UserCard, nowIso: string): DbUserCard {
  return { ...c, updated_at: c.updated_at ?? nowIso };
}

/**
 * 진단 결과로 카드 순서 바꾸기(W7): 학습 대상 note(P 내림차순) → 나머지(원래 순서). 안정 정렬.
 * eligibleCards 가 이 순서를 지키므로 새 카드 도입 순서 = 진단 P 순.
 */
export function orderCardsByDiagnosis<C extends { note_id: string }>(cards: readonly C[], targetNoteIds: readonly string[]): C[] {
  const rank = new Map(targetNoteIds.map((id, i) => [id, i]));
  const r = (c: C) => rank.get(c.note_id) ?? targetNoteIds.length;
  return cards.map((c, i) => ({ c, i })).sort((a, b) => r(a.c) - r(b.c) || a.i - b.i).map(({ c }) => c);
}

/**
 * 고른 수준으로 카드 순서 바꾸기: 고른 수준 묶음 → 그 위 수준들(가까운 순) → 그 아래 수준들(가까운 순) → 수준 밖 묶음.
 * levelDeckIds 는 쉬운 수준부터 어려운 수준 순. 같은 묶음 안에서는 원래 순서. 안정 정렬.
 */
export function orderCardsByStartLevel<C extends { note_id: string }>(
  cards: readonly C[], deckOfNote: ReadonlyMap<string, string>, levelDeckIds: readonly string[], startDeckId: string,
): C[] {
  const k = levelDeckIds.indexOf(startDeckId);
  if (k < 0) return [...cards];
  const n = levelDeckIds.length;
  const r = (c: C) => {
    const i = levelDeckIds.indexOf(deckOfNote.get(c.note_id) ?? '');
    if (i < 0) return 2 * n + 1;
    return i >= k ? i - k : n + (k - i);
  };
  return cards.map((c, i) => ({ c, i })).sort((a, b) => r(a.c) - r(b.c) || a.i - b.i).map(({ c }) => c);
}

/** review_log id 용 UUID v4 (기기 로컬 식별용, 암호학적 강도 불필요). */
export function uuidV4(rand: () => number = Math.random): string {
  const h = '0123456789abcdef';
  let s = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) s += '-';
    else if (i === 14) s += '4';
    else if (i === 19) s += h[(Math.floor(rand() * 16) & 0x3) | 0x8];
    else s += h[Math.floor(rand() * 16)];
  }
  return s;
}
