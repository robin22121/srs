/**
 * FSRS 래퍼 + review_log 생성/재생. 순수 함수(시계·UUID는 주입).
 *
 * - 하루 단위 일정이라 ts-fsrs 단기 학습 단계를 끈다(enable_short_term=false).
 *   그래서 FSRS 상태는 New/Review 둘뿐이고 user_card만으로 다음 일정을 계산할 수 있다.
 * - 퍼즈 끔 → 같은 로그를 재생하면 같은 상태가 정확히 나온다.
 */
import { fsrs, generatorParameters, State, type Card, type Grade } from 'ts-fsrs';
import { boxFromStability, Rating, type Layer, type RatingValue } from './rules';

export type UserCardState = 'new' | 'learning' | 'review' | 'easy_pool' | 'suspended';
export type ReviewSource = 'study' | 'diagnosis' | 'boss';

/** user.db user_card 한 행 (날짜는 ISO 문자열). */
export interface UserCard {
  card_id: string;
  state: UserCardState;
  chosen_hook_id: string | null;
  stability: number;
  difficulty: number;
  due: string | null;
  reps: number;
  lapses: number;
  last_review: string | null;
  box: number;
  updated_at: string | null;
}

/** user.db review_log 한 행 (추가 전용). */
export interface ReviewLogRow {
  id: string;
  card_id: string;
  hook_id: string | null;
  layer: Layer;
  rating: RatingValue;
  hints_used: number;
  response_ms: number;
  elapsed_days: number;
  source: ReviewSource;
  reviewed_at: string;
}

/** 화면이 넘기는 답 한 건 (rating은 mapRating으로 이미 매핑된 값). */
export interface ReviewEvent {
  card_id: string;
  hook_id: string | null;
  layer: Layer;
  rating: RatingValue;
  hints_used: number;
  response_ms: number;
  source: ReviewSource;
}

export interface EngineDeps {
  now: () => Date;
  uuid: () => string;
}

const DAY_MS = 86_400_000;

const scheduler = fsrs(generatorParameters({ enable_fuzz: false, enable_short_term: false }));

export function newUserCard(card_id: string): UserCard {
  return {
    card_id,
    state: 'new',
    chosen_hook_id: null,
    stability: 0,
    difficulty: 0,
    due: null,
    reps: 0,
    lapses: 0,
    last_review: null,
    box: 1,
    updated_at: null,
  };
}

function toFsrsCard(c: UserCard, now: Date): Card {
  const isNew = c.reps === 0 || c.state === 'easy_pool' || c.state === 'new';
  return {
    due: c.due ? new Date(c.due) : now,
    stability: isNew ? 0 : c.stability,
    difficulty: isNew ? 0 : c.difficulty,
    elapsed_days: 0,
    scheduled_days: 0,
    learning_steps: 0,
    reps: c.reps,
    lapses: c.lapses,
    state: isNew ? State.New : State.Review,
    last_review: !isNew && c.last_review ? new Date(c.last_review) : undefined,
  };
}

/**
 * 로그 한 행을 상태에 적용 (applyReview와 replay가 공유하는 유일한 전이 함수).
 * - diagnosis + new + Easy → easy_pool (FSRS 미적용)
 * - diagnosis 그 밖 → 상태 변화 없음(기록만)
 * - easy_pool + Again → FSRS 첫 학습으로 편입 / easy_pool + Hard 이상 → 풀에 남고 last_review 갱신(순환 대기열 맨 뒤)
 * - 그 외 → FSRS 일정
 */
export function applyLog(c: UserCard, log: ReviewLogRow): UserCard {
  const at = log.reviewed_at;
  const hook = log.hook_id ?? c.chosen_hook_id;

  if (log.source === 'diagnosis') {
    if (c.state === 'new' && log.rating === Rating.Easy) {
      return { ...c, state: 'easy_pool', updated_at: at };
    }
    return c;
  }

  if (c.state === 'easy_pool' && log.rating !== Rating.Again) {
    return { ...c, chosen_hook_id: hook, last_review: at, updated_at: at };
  }

  const now = new Date(at);
  const { card } = scheduler.next(toFsrsCard(c, now), now, log.rating as Grade);
  return {
    card_id: c.card_id,
    state: 'review',
    chosen_hook_id: hook,
    stability: card.stability,
    difficulty: card.difficulty,
    due: card.due.toISOString(),
    reps: card.reps,
    lapses: card.lapses,
    last_review: at,
    box: boxFromStability(card.stability),
    updated_at: at,
  };
}

/** 답 한 건 → 새 user_card + review_log 행. */
export function applyReview(
  c: UserCard,
  e: ReviewEvent,
  deps: EngineDeps,
): { state: UserCard; log: ReviewLogRow } {
  const now = deps.now();
  const log: ReviewLogRow = {
    id: deps.uuid(),
    card_id: c.card_id,
    hook_id: e.hook_id,
    layer: e.layer,
    rating: e.rating,
    hints_used: e.hints_used,
    response_ms: e.response_ms,
    elapsed_days: c.last_review ? Math.floor((now.getTime() - Date.parse(c.last_review)) / DAY_MS) : 0,
    source: e.source,
    reviewed_at: now.toISOString(),
  };
  return { state: applyLog(c, log), log };
}

/**
 * review_log만으로 user_card 재계산. 카드별로 reviewed_at 순(같으면 입력 순) 적용.
 * 로그가 없는 카드는 결과에 없다(= new).
 */
export function replay(logs: readonly ReviewLogRow[]): Map<string, UserCard> {
  const sorted = logs
    .map((l, i) => ({ l, i }))
    .sort((a, b) => Date.parse(a.l.reviewed_at) - Date.parse(b.l.reviewed_at) || a.i - b.i);
  const out = new Map<string, UserCard>();
  for (const { l } of sorted) {
    out.set(l.card_id, applyLog(out.get(l.card_id) ?? newUserCard(l.card_id), l));
  }
  return out;
}
