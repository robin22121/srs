// 진단 화면의 순수 로직: 문항 보기, 저장할 행(diagnosis·review_log·user_card) 계획, 저장된 진단 → 분류.
import type { Note } from '../../db/content';
import type { DiagnosisRow } from '../../db/user';
import {
  applyReview, classifyNotes, newUserCard, Rating, type Classified, type DiagPoolItem, type DiagResponse,
  type ReviewLogRow, type UserCard,
} from '../../engine';

/** diag_item.choices_json 형식(빌드 산출). */
export interface DiagChoices { choices: string[]; answer_index: number }

/** diagnosis.items_json 의 한 원소 = 낸 문항 한 개. */
export interface DiagItemRecord {
  noteId: string;
  b: number;
  /** 고른 보기 index, '모르겠어요'면 null. */
  picked: number | null;
  correct: boolean;
  responseMs: number;
  answeredAt: string;
  /** 이 답 뒤 θ̂. */
  theta: number;
}

/** 영어: 진단·easy_pool 은 note 의 뜻 회상 카드에 기록한다. */
export const meaningCardId = (noteId: string) => `${noteId}:meaning_recall`;

export const toResponses = (items: readonly DiagItemRecord[]): DiagResponse[] =>
  items.map(({ noteId, b, correct }) => ({ noteId, b, correct }));

/** 과목 note 들(덱 → note 순) → 진단 풀 형식. */
export const notesToPool = (notes: readonly Note[]): DiagPoolItem[] =>
  notes.map((n) => ({ noteId: n.id, b: n.difficulty_b }));

/** 저장된 진단 행 → 분류(θ와 문항 응답으로 다시 계산, 결정적). */
export function classifyFromRow(notes: readonly Note[], row: DiagnosisRow): Classified {
  const items = JSON.parse(row.items_json) as DiagItemRecord[];
  return classifyNotes(notesToPool(notes), row.theta ?? 0, toResponses(items));
}

/**
 * 진단 결과 → 쓸 review_log 행과 바뀐 user_card.
 * - 낸 문항마다 뜻 카드에 source=diagnosis 행: 맞힘 Good(3), 틀림·모르겠어요 Again(1). 엔진(applyLog)상 상태는 안 바뀐다.
 * - easy 단어는 뜻 카드가 아직 new(행 없음 포함)일 때만 Easy(4) 행 → easy_pool (W5 규칙). 이미 학습한 카드는 건드리지 않는다.
 * applyReview 로 만들므로 replay(review_log) 결과와 user_card 가 일치한다.
 */
export function planDiagnosisWrites(input: {
  items: readonly DiagItemRecord[];
  easyNoteIds: readonly string[];
  userCards: ReadonlyMap<string, UserCard>;
  finishedAt: Date;
  uuid: () => string;
}): { logs: ReviewLogRow[]; upserts: UserCard[] } {
  const cards = new Map(input.userCards);
  const logs: ReviewLogRow[] = [];
  const changed = new Map<string, UserCard>();
  const apply = (cardId: string, rating: ReviewLogRow['rating'], ms: number, at: Date) => {
    const prev = cards.get(cardId) ?? newUserCard(cardId);
    const { state, log } = applyReview(prev, {
      card_id: cardId, hook_id: null, layer: 'meaning', rating, hints_used: 0, response_ms: ms, source: 'diagnosis',
    }, { now: () => at, uuid: input.uuid });
    logs.push(log);
    if (state !== prev) { cards.set(cardId, state); changed.set(cardId, state); }
  };
  for (const it of input.items) {
    apply(meaningCardId(it.noteId), it.correct ? Rating.Good : Rating.Again, it.responseMs, new Date(it.answeredAt));
  }
  for (const noteId of input.easyNoteIds) {
    const id = meaningCardId(noteId);
    const cur = cards.get(id);
    if (cur && cur.state !== 'new') continue;
    apply(id, Rating.Easy, 0, input.finishedAt);
  }
  return { logs, upserts: [...changed.values()] };
}

/** 풀던 진단을 보관하는 설정 키(기기에만 두고 백업에는 싣지 않는다). */
export const DIAG_PROGRESS_KEY = 'diag_progress';

/** 풀던 진단: 고른 수준 묶음 id + 지금까지 푼 문항. */
export interface DiagProgress { deckId: string; items: DiagItemRecord[] }

export const serializeDiagProgress = (deckId: string, items: readonly DiagItemRecord[]): string =>
  JSON.stringify({ deckId, items });

const isItem = (x: unknown): x is DiagItemRecord => {
  const o = x as Record<string, unknown> | null;
  return !!o && typeof o.noteId === 'string' && typeof o.b === 'number' && typeof o.correct === 'boolean'
    && (o.picked === null || typeof o.picked === 'number') && typeof o.responseMs === 'number'
    && typeof o.answeredAt === 'string' && typeof o.theta === 'number';
};

/**
 * 보관본 → 복원. 형식이 깨졌거나 모르는 수준이거나 문항이 0개·maxItems 이상이면 null(무시).
 * 문항 수가 maxItems 이상이면 이미 끝난 진단이라 이어 풀 게 없다.
 */
export function parseDiagProgress(raw: string | undefined, levelDeckIds: readonly string[], maxItems: number): DiagProgress | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { deckId?: unknown; items?: unknown };
    if (typeof o.deckId !== 'string' || !levelDeckIds.includes(o.deckId) || !Array.isArray(o.items)) return null;
    if (o.items.length < 1 || o.items.length >= maxItems || !o.items.every(isItem)) return null;
    return { deckId: o.deckId, items: o.items };
  } catch {
    return null;
  }
}
