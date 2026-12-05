/**
 * 주간 보스전 순수 로직(W9). 시계·DB는 주입받는다.
 *
 * - 주 id = ISO 8601 주(월요일 시작), 기기 로컬 시간 기준. 예: 2026-W43.
 * - 보스 묶음 = 최근 7일(지금-7일 초과 ~ 지금 이하) 안에 학습·보스로 푼 카드 중
 *   ① 그 기간에 '몰랐다(Again)'가 한 번이라도 있었거나 ② 지금 상자가 1~2번인 카드.
 *   진단 기록·easy_pool·미시작(new)·보류 카드는 제외. 정렬: Again 횟수 많은 순 → 낮은 상자 → card_id. 상한 BOSS_CAP.
 * - 한 주에 한 번: 그 주 행이 이미 있으면 새로 뽑지 않고 그대로 돌려준다(주가 바뀌면 새 행, 옛 행은 그대로).
 *   단 그 주 보스를 아직 한 장도 풀지 않았으면(boss 기록 0건·result 없음·hp가 처음 값) 열 때마다 다시 고른다.
 */
import type { ReviewLogRow, UserCard } from './review';

export const BOSS_CAP = 20;
export const BOSS_WINDOW_DAYS = 7;
/** 처음 시도에서 이 비율 이상 알았으면 result='win', 아니면 'tried'. */
export const BOSS_WIN_RATIO = 0.6;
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

/** ISO 주 id(로컬 날짜 기준). 목요일이 속한 해가 그 주의 해. */
export function isoWeekId(d: Date): string {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (t.getDay() + 6) % 7; // 월=0 … 일=6
  t.setDate(t.getDate() - dow + 3); // 그 주 목요일
  const year = t.getFullYear();
  const jan1 = new Date(year, 0, 1);
  const week = 1 + Math.floor(Math.round((t.getTime() - jan1.getTime()) / DAY_MS) / 7);
  return `${year}-W${pad(week)}`;
}

/** 주 id 의 월요일 00:00(로컬). */
export function isoWeekStart(weekId: string): Date {
  const [y, w] = weekId.split('-W').map(Number);
  const jan4 = new Date(y, 0, 4);
  const mondayW1 = new Date(y, 0, 4 - ((jan4.getDay() + 6) % 7));
  return new Date(mondayW1.getFullYear(), mondayW1.getMonth(), mondayW1.getDate() + (w - 1) * 7);
}

export function pickBossCards(input: {
  logs: readonly Pick<ReviewLogRow, 'card_id' | 'rating' | 'source' | 'reviewed_at'>[];
  userCards: readonly Pick<UserCard, 'card_id' | 'state' | 'box'>[];
  now: Date;
  cap?: number;
}): string[] {
  const to = input.now.getTime();
  const from = to - BOSS_WINDOW_DAYS * DAY_MS;
  const again = new Map<string, number>();
  for (const l of input.logs) {
    const t = Date.parse(l.reviewed_at);
    if (l.source === 'diagnosis' || !(t > from && t <= to)) continue;
    again.set(l.card_id, (again.get(l.card_id) ?? 0) + (l.rating === 1 ? 1 : 0));
  }
  const cards = new Map(input.userCards.map((u) => [u.card_id, u]));
  const picked: { id: string; again: number; box: number }[] = [];
  for (const [id, n] of again) {
    const u = cards.get(id);
    if (!u || u.state === 'easy_pool' || u.state === 'suspended' || u.state === 'new') continue;
    if (n > 0 || u.box <= 2) picked.push({ id, again: n, box: u.box });
  }
  picked.sort((a, b) => b.again - a.again || a.box - b.box || (a.id < b.id ? -1 : 1));
  return picked.slice(0, input.cap ?? BOSS_CAP).map((p) => p.id);
}

/**
 * 이번 주 보스전을 연다. 있으면 그대로(created=false), 없고 후보가 있으면 새로 만든다.
 * 후보가 없으면 행을 만들지 않는다(null) → 주 중에 학습이 쌓이면 다음에 열 때 만들어진다.
 */
export function openWeeklyBattle(
  store: BossStore,
  input: Omit<Parameters<typeof pickBossCards>[0], 'now'> & { weekBossLogCount?: number },
  now: Date,
): { battle: BossBattleRow; created: boolean } | null {
  const weekId = isoWeekId(now);
  const existing = store.getBattle(weekId);
  if (existing) {
    const untouched = (input.weekBossLogCount ?? 0) === 0 && existing.result === null
      && existing.hp === (JSON.parse(existing.card_ids_json) as string[]).length;
    if (!untouched) return { battle: existing, created: false };
    const picked = pickBossCards({ ...input, now });
    if (picked.length === 0) return { battle: existing, created: false };
    store.updateBattleCards(weekId, JSON.stringify(picked), picked.length);
    return { battle: { ...existing, card_ids_json: JSON.stringify(picked), hp: picked.length }, created: false };
  }
  const ids = pickBossCards({ ...input, now });
  if (ids.length === 0) return null;
  const battle: BossBattleRow = { week_id: weekId, card_ids_json: JSON.stringify(ids), hp: ids.length, result: null, completed_at: null };
  store.insertBattle(battle);
  return { battle, created: true };
}

/** 이어하기: 이번 주 boss 로그에서 아직 시도하지 않은 카드와 첫 시도에 알았던 수. */
export function bossProgress(
  cardIds: readonly string[],
  bossLogs: readonly Pick<ReviewLogRow, 'card_id' | 'rating' | 'reviewed_at'>[],
): { remaining: string[]; knewFirst: number } {
  const first = new Map<string, number>();
  for (const l of [...bossLogs].sort((a, b) => Date.parse(a.reviewed_at) - Date.parse(b.reviewed_at))) {
    if (!first.has(l.card_id)) first.set(l.card_id, l.rating);
  }
  return {
    remaining: cardIds.filter((id) => !first.has(id)),
    knewFirst: cardIds.filter((id) => (first.get(id) ?? 1) >= 2).length,
  };
}

export const bossResult = (knewFirst: number, total: number) =>
  total > 0 && knewFirst >= Math.ceil(total * BOSS_WIN_RATIO) ? 'win' : 'tried';
