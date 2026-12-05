/**
 * 주간 보스전 순수 로직(W9 → 보스전 개편 B-1·B-3·B-6·B-9). 시계·DB는 주입받는다.
 *
 * - 주(B-6) = 학습일 기준, 한국 시각 월요일 04:00 시작. 주 id 는 ISO 8601 주 번호(해 경계 53주 포함). 예: 2026-W43.
 * - 보스 묶음(B-9) = 최근 7 학습일(오늘 포함) 안에 학습·보스로 푼 카드 중
 *   ① 그 기간 학습 기록에 '몰랐다(Again)'가 있었거나 ② 지금 상자가 1~2번인 카드. 단어당 1장(그 단어에서 학습 오답이 가장 많은 카드, 같으면 뜻 카드).
 *   진단 기록·easy_pool·미시작(new)·보류 카드는 제외. 정렬: 학습 오답 많은 순 → 낮은 상자 → card_id. 상한 BOSS_CAP, BOSS_MIN 장 미만이면 그 주 보스 없음.
 * - 한 주에 한 번: 그 주 행이 이미 있으면 새로 뽑지 않고 그대로 돌려준다(주가 바뀌면 새 행, 옛 행은 그대로).
 *   단 그 주 보스전 기록이 0건이면 열 때마다 다시 고른다.
 * - 판 상태(B-3)는 새 칸 없이 그 주 보스전 기록(layer = 'choice')에서 계산한다(bossState). boss_battle 의 hp·result·completed_at 은 표시용 사본.
 */
import type { ReviewLogRow, UserCard } from './review';
import { studyDay } from './studyDay';

export const BOSS_CAP = 20;
/** 묶음이 이 장수 미만이면 그 주 보스는 없다(찍기로 이기는 것 방지, B-9). */
export const BOSS_MIN = 5;
/** "지난 7일" 창 = 오늘 포함 최근 이 수의 학습일. */
export const BOSS_WINDOW_DAYS = 7;
/** 한 판의 정답 비율이 이 값 이상이면 result='win', 아니면 'tried'. */
export const BOSS_WIN_RATIO = 0.6;
/** 보스전 답의 정답·오답 평가 값(B-5). */
export const BOSS_RIGHT = 3;
export const BOSS_WRONG = 1;
const DAY_MS = 86_400_000;

export interface BossBattleRow {
  week_id: string;
  card_ids_json: string;
  hp: number;
  result: string | null;
  completed_at: string | null;
}

export interface BossStore {
  getBattle(weekId: string): BossBattleRow | undefined;
  insertBattle(row: BossBattleRow): void;
  updateBattleCards(weekId: string, cardIdsJson: string, hp: number): void;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 학습일 번호의 요일(월=0 … 일=6). 학습일 0 = 1970-01-01(목). */
const weekday = (day: number) => (((day + 3) % 7) + 7) % 7;

/** 그 학습일이 든 주의 첫 학습일(월요일). */
export function bossWeekStartDay(day: number): number {
  return day - weekday(day);
}

/** 그 학습일이 든 주의 마지막 학습일(일요일). */
export const bossWeekLastDay = (day: number) => bossWeekStartDay(day) + 6;

/** 학습일이 든 주의 id(ISO 주 번호, 그 주 목요일이 속한 해). */
export function bossWeekId(day: number): string {
  const thu = bossWeekStartDay(day) + 3;
  const year = new Date(thu * DAY_MS).getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1) / DAY_MS;
  return `${year}-W${pad(1 + Math.floor((thu - jan1) / 7))}`;
}

/** 주 id 의 첫 학습일(월요일). bossWeekId 의 역. */
export function bossWeekStartDayOfId(weekId: string): number {
  const [y, w] = weekId.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4) / DAY_MS;
  return bossWeekStartDay(jan4) + (w - 1) * 7;
}

/** 그 시각의 주 id. */
export const bossWeekIdAt = (now: Date) => bossWeekId(studyDay(now.getTime()));

/** card_id 에서 단어(note) 부분. */
const noteOf = (cardId: string) => {
  const i = cardId.lastIndexOf(':');
  return i < 0 ? cardId : cardId.slice(0, i);
};
const KIND_ORDER = ['meaning_recall', 'example_cloze', 'nuance_choice'];
const kindRank = (cardId: string) => {
  const i = KIND_ORDER.indexOf(cardId.slice(cardId.lastIndexOf(':') + 1));
  return i < 0 ? KIND_ORDER.length : i;
};

export function pickBossCards(input: {
  logs: readonly Pick<ReviewLogRow, 'card_id' | 'rating' | 'source' | 'reviewed_at'>[];
  userCards: readonly Pick<UserCard, 'card_id' | 'state' | 'box'>[];
  now: Date;
  cap?: number;
}): string[] {
  const to = input.now.getTime();
  const today = studyDay(to);
  const again = new Map<string, number>();
  for (const l of input.logs) {
    const t = Date.parse(l.reviewed_at);
    if (l.source === 'diagnosis' || t > to || studyDay(t) <= today - BOSS_WINDOW_DAYS) continue;
    again.set(l.card_id, (again.get(l.card_id) ?? 0) + (l.source === 'study' && l.rating === 1 ? 1 : 0));
  }
  const cards = new Map(input.userCards.map((u) => [u.card_id, u]));
  // 단어당 1장: 학습 오답 많은 카드, 같으면 카드 종류 순(뜻 → 빈칸 → 유의어), 그다음 id.
  const best = new Map<string, { id: string; again: number; box: number }>();
  for (const [id, n] of again) {
    const u = cards.get(id);
    if (!u || u.state === 'easy_pool' || u.state === 'suspended' || u.state === 'new') continue;
    if (!(n > 0 || u.box <= 2)) continue;
    const note = noteOf(id);
    const b = best.get(note);
    if (!b || n > b.again || (n === b.again && (kindRank(id) < kindRank(b.id) || (kindRank(id) === kindRank(b.id) && id < b.id)))) {
      best.set(note, { id, again: n, box: u.box });
    }
  }
  const picked = [...best.values()];
  picked.sort((a, b) => b.again - a.again || a.box - b.box || (a.id < b.id ? -1 : 1));
  const ids = picked.slice(0, input.cap ?? BOSS_CAP).map((p) => p.id);
  return ids.length < BOSS_MIN ? [] : ids;
}

/**
 * 이번 주 보스전을 연다. 있으면 그대로(created=false), 없고 후보가 BOSS_MIN 장 이상이면 새로 만든다.
 * 후보가 모자라면 행을 만들지 않는다(null) → 주 중에 학습이 쌓이면 다음에 열 때 만들어진다.
 * weekBossLogCount = 그 주 보스전 기록 수. 0이면 기존 행도 다시 고른다(새 후보가 모자라면 기존 묶음 유지, 기존도 모자라면 null).
 */
export function openWeeklyBattle(
  store: BossStore,
  input: Omit<Parameters<typeof pickBossCards>[0], 'now'> & { weekBossLogCount?: number },
  now: Date,
): { battle: BossBattleRow; created: boolean } | null {
  const weekId = bossWeekIdAt(now);
  const existing = store.getBattle(weekId);
  if (existing) {
    if ((input.weekBossLogCount ?? 0) > 0) return { battle: existing, created: false };
    const picked = pickBossCards({ ...input, now });
    if (picked.length === 0) {
      return (JSON.parse(existing.card_ids_json) as string[]).length < BOSS_MIN ? null : { battle: existing, created: false };
    }
    store.updateBattleCards(weekId, JSON.stringify(picked), picked.length);
    return { battle: { ...existing, card_ids_json: JSON.stringify(picked), hp: picked.length }, created: false };
  }
  const ids = pickBossCards({ ...input, now });
  if (ids.length === 0) return null;
  const battle: BossBattleRow = { week_id: weekId, card_ids_json: JSON.stringify(ids), hp: ids.length, result: null, completed_at: null };
  store.insertBattle(battle);
  return { battle, created: true };
}

/** 정답 수가 판 크기의 6할 이상이면 승리. */
export const bossResult = (correct: number, total: number) =>
  total > 0 && correct >= Math.ceil(total * BOSS_WIN_RATIO) ? 'win' : 'tried';

export interface BossRound {
  /** 판 번호(1부터). 카드별 k번째 기록 = k번째 판. */
  no: number;
  /** 그 판 첫 답의 학습일. */
  day: number;
  answered: number;
  correct: number;
  /** 그 판에서 틀린 카드(묶음 순서). */
  wrong: string[];
  finished: boolean;
  won: boolean;
  /** 끝난 판의 마지막 답 시각. 안 끝났으면 null. */
  endedAt: string | null;
}

/** 다시 도전: can = 지금 가능 / tomorrow = 다음 학습일부터 / next_week = 그 주 마지막 학습일에 져서 다음 주 보스로. */
export type BossRetry = 'can' | 'tomorrow' | 'next_week';

export interface BossState {
  total: number;
  rounds: BossRound[];
  /** 끝나지 않은 마지막 판에서 아직 안 푼 카드(묶음 순서). 판이 없거나 끝났으면 []. */
  remaining: string[];
  /** 끝난 판 중 하나라도 6할 이상이면 그 주 승리(고정). */
  won: boolean;
  /** 마지막 판이 끝났고 그 주가 승리가 아닐 때만 값이 있다. */
  retry: BossRetry | null;
}

/**
 * 그 주의 판 상태. logs = 그 주 보스전 기록 중 표식(layer='choice')이 있는 것. today = 지금 학습일.
 * 다시 도전 = 승리 아님 && 마지막 판 끝남 && 오늘 > 마지막 판 날짜. 마지막 판 날짜가 그 주 마지막 학습일이면 next_week.
 */
export function bossState(
  cardIds: readonly string[],
  logs: readonly Pick<ReviewLogRow, 'card_id' | 'rating' | 'reviewed_at'>[],
  today: number,
): BossState {
  const set = new Set(cardIds);
  const per = new Map<string, Pick<ReviewLogRow, 'card_id' | 'rating' | 'reviewed_at'>[]>();
  const sorted = logs.map((l, i) => ({ l, i }))
    .sort((a, b) => Date.parse(a.l.reviewed_at) - Date.parse(b.l.reviewed_at) || a.i - b.i);
  for (const { l } of sorted) {
    if (!set.has(l.card_id)) continue;
    const list = per.get(l.card_id) ?? [];
    list.push(l);
    per.set(l.card_id, list);
  }
  const total = cardIds.length;
  const max = Math.max(0, ...cardIds.map((id) => per.get(id)?.length ?? 0));
  const rounds: BossRound[] = [];
  for (let r = 1; r <= max; r++) {
    const answers = cardIds.map((id) => ({ id, l: per.get(id)?.[r - 1] })).filter((x) => x.l);
    const correct = answers.filter((x) => x.l!.rating >= BOSS_RIGHT).length;
    const times = answers.map((x) => Date.parse(x.l!.reviewed_at));
    const finished = answers.length === total;
    rounds.push({
      no: r,
      day: studyDay(Math.min(...times)),
      answered: answers.length,
      correct,
      wrong: answers.filter((x) => x.l!.rating < BOSS_RIGHT).map((x) => x.id),
      finished,
      won: finished && bossResult(correct, total) === 'win',
      endedAt: finished ? new Date(Math.max(...times)).toISOString() : null,
    });
  }
  const last = rounds.at(-1);
  const remaining = last && !last.finished ? cardIds.filter((id) => (per.get(id)?.length ?? 0) < max) : [];
  const won = rounds.some((r) => r.won);
  let retry: BossRetry | null = null;
  if (!won && last?.finished) {
    if (last.day >= bossWeekLastDay(last.day)) retry = 'next_week';
    else retry = today > last.day ? 'can' : 'tomorrow';
  }
  return { total, rounds, remaining, won, retry };
}

/** boss_battle 표시용 사본(hp·result·completed_at). prevResult 가 'win' 이면 그대로 둔다(이긴 결과는 고정). */
export function bossBattleCopy(st: BossState, prevResult: string | null = null): Pick<BossBattleRow, 'hp' | 'result' | 'completed_at'> {
  const last = st.rounds.at(-1);
  const hp = !last ? st.total : last.finished ? 0 : st.remaining.length;
  const finished = st.rounds.filter((r) => r.finished);
  const winRound = st.rounds.find((r) => r.won);
  const result = prevResult === 'win' || st.won ? 'win' : finished.length ? 'tried' : null;
  const completed_at = (winRound ?? finished.at(-1))?.endedAt ?? null;
  return { hp, result, completed_at };
}

/** 보기 고르기용 단어 정보(B-1). */
export interface BossChoiceWord {
  noteId: string;
  deckId: string;
  word: string;
  pos: string;
  meanings: readonly string[];
  /** 뉘앙스 상자의 유의어(없으면 []). */
  synonyms: readonly string[];
}

/** 문자열 → 32비트 시드(FNV-1a). */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 시드 고정 셔플(mulberry32 + Fisher–Yates). */
function shuffle<T>(items: readonly T[], seed: number): T[] {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 보기 문자열 = 뜻 칸을 ", " 로 이은 것. */
export const bossMeaning = (w: Pick<BossChoiceWord, 'meanings'>) => w.meanings.join(', ');

/** 뜻 조각: 쉼표로 나누고 괄호 부분을 뗀 것(공백 정리). */
export function meaningPieces(meanings: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const m of meanings) {
    for (const p of m.split(',')) {
      const k = p.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
      if (k) out.add(k);
    }
  }
  return out;
}

const lower = (s: string) => s.trim().toLowerCase();

export interface BossChoices { choices: string[]; correct: string; correctIndex: number }

/**
 * 보스전 보기 4개(B-1): 정답 = 그 단어의 뜻, 오답 3개 = 같은 묶음(deck)·같은 품사의 다른 단어 뜻.
 * 제외: 정답과 뜻 조각이 하나라도 같은 단어, 그 단어의 유의어 목록에 든 단어(또는 그 단어를 유의어로 둔 단어), 보기 문자열이 이미 있는 것.
 * 같은 품사가 3개 안 되면 같은 묶음의 다른 품사로, 그래도 모자라면 다른 묶음에서 채운다.
 * 오답 고르기 씨앗 = `${week}|${round}|${noteId}`. 정답 자리 = (hash(`${week}|${noteId}`) + 판 - 1) mod 4
 * → 같은 (주·판·카드)면 같은 결과, 판이 바뀌면 정답 자리가 반드시 바뀐다(4판마다 한 바퀴).
 */
export function bossChoices(
  card: BossChoiceWord,
  pool: readonly BossChoiceWord[],
  seed: { week: string; round: number },
): BossChoices {
  const correct = bossMeaning(card);
  const mine = meaningPieces(card.meanings);
  const syn = new Set(card.synonyms.map(lower));
  const selfWord = lower(card.word);
  const ok = (w: BossChoiceWord) => {
    if (w.noteId === card.noteId || lower(w.word) === selfWord) return false;
    if (syn.has(lower(w.word)) || w.synonyms.some((s) => lower(s) === selfWord)) return false;
    for (const p of meaningPieces(w.meanings)) if (mine.has(p)) return false;
    return bossMeaning(w) !== correct;
  };
  const key = `${seed.week}|${seed.round}|${card.noteId}`;
  const cands = shuffle(pool.filter(ok), hash32(key));
  const tiers = [
    cands.filter((w) => w.deckId === card.deckId && w.pos === card.pos),
    cands.filter((w) => w.deckId === card.deckId && w.pos !== card.pos),
    cands.filter((w) => w.deckId !== card.deckId),
  ];
  const wrong: string[] = [];
  const seen = new Set([correct]);
  for (const tier of tiers) {
    for (const w of tier) {
      if (wrong.length >= 3) break;
      const m = bossMeaning(w);
      if (seen.has(m)) continue;
      seen.add(m);
      wrong.push(m);
    }
  }
  const correctIndex = (hash32(`${seed.week}|${card.noteId}`) + seed.round - 1) % (wrong.length + 1);
  const choices = [...wrong];
  choices.splice(correctIndex, 0, correct);
  return { choices, correct, correctIndex };
}
