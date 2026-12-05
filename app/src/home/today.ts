// 오늘 세션 만들기(학습 화면·홈 공통) + 설정값 읽기·쓰기.
import { noteIdOf } from '../content/schema';
import { contentRepo, type Card } from '../db/content';
import type { AppDbs } from '../db/open';
import { userRepo, type UserCard as DbUserCard } from '../db/user';
import {
  buildSession, DEFAULT_NEW_PER_DAY, DIAG_LEVELS, startOfStudyDayIso, studyDay, studyDayStartMs, type UserCard,
} from '../engine';
import { classifyFromRow } from '../screens/diagnosis/plan';
import { eligibleCards, orderCardsByDiagnosis, orderCardsByStartLevel, toDbUserCard } from '../screens/study/session';

export const NEW_PER_DAY_KEY = 'new_per_day';
export const NEW_PER_DAY_MAX = 100;
/** 진단 화면에서 고른 수준(묶음 id). 진단 기록이 없을 때 새 카드 순서에 쓴다. */
export const START_LEVEL_KEY = 'start_level';

/** 하루 새 카드 한도(설정 없거나 잘못된 값이면 기본값). */
export function getNewPerDay(users: ReturnType<typeof userRepo>): number {
  const n = Number(users.getSetting(NEW_PER_DAY_KEY));
  return Number.isInteger(n) && n >= 0 && n <= NEW_PER_DAY_MAX ? n : DEFAULT_NEW_PER_DAY;
}

/** 대표 카드 3단어(F-13, 순서 그대로). 리그 고리로 교체되면 다시 고른다. */
export const FEATURED_WORDS = ['era', 'glance', 'harvest'] as const;
export const FEATURED_CARD_IDS = FEATURED_WORDS.map((w) => `${noteIdOf(w)}:meaning_recall`);

/**
 * 대표 카드(F-5): featuredIds 중 아직 처음 보는(state new) 카드를 카드 목록 맨 앞으로 끌어온다(나머지 순서 그대로).
 * buildSession 이 새 카드를 이 순서로 하루 한도만큼 뽑으므로 대표 카드가 오늘 새 카드의 맨 앞이 되고 한도 안에 든다.
 * 목록에 없는 카드(번들에 없는 단어)는 건너뛴다. featured = 끌어온 카드 id(순서대로).
 */
export function pullFeatured(cards: readonly UserCard[], featuredIds: readonly string[]): { cards: UserCard[]; featured: string[] } {
  const byId = new Map(cards.map((c) => [c.card_id, c]));
  const featured = featuredIds.filter((id) => byId.get(id)?.state === 'new');
  const set = new Set(featured);
  return { cards: [...featured.map((id) => byId.get(id)!), ...cards.filter((c) => !set.has(c.card_id))], featured };
}

/** featured = 오늘 회차에 든 대표 카드 id(소개 바로 뒤 확인, buildStudyQueue 의 featured 로 넘긴다). */
export interface TodayPlan { cards: UserCard[]; ids: string[]; hasDiagnosis: boolean; featured: string[] }

/** 새 카드 순서대로 정렬한 과목 카드(진단 → 시작 수준 → 원래 순서). */
function orderedSubjectCards(dbs: AppDbs): { ordered: Card[]; hasDiagnosis: boolean } {
  const cr = contentRepo(dbs.content);
  const ur = userRepo(dbs.user);
  const diag = ur.latestDiagnosis();
  const subjectCards = cr.listCardsBySubject('en');
  const startLevel = ur.getSetting(START_LEVEL_KEY);
  const ordered = diag
    ? orderCardsByDiagnosis(subjectCards, classifyFromRow(cr.listNotesBySubject('en'), diag).targets.map((t) => t.noteId))
    : startLevel
      ? orderCardsByStartLevel(
        subjectCards, new Map(cr.listNotesBySubject('en').map((n) => [n.id, n.deck_id])), DIAG_LEVELS.map((l) => l.deckId), startLevel)
      : subjectCards;
  return { ordered, hasDiagnosis: !!diag };
}

export function buildTodayPlan(dbs: AppDbs, now: Date): TodayPlan {
  const ur = userRepo(dbs.user);
  const { ordered, hasDiagnosis } = orderedSubjectCards(dbs);
  const { cards, featured } = pullFeatured(eligibleCards(ordered, ur.listUserCards()), FEATURED_CARD_IDS);
  const ids = buildSession({
    cards, now, newPerDay: getNewPerDay(ur), newIntroducedToday: ur.countNewIntroducedSince(startOfStudyDayIso(now)),
  });
  return { cards, ids, hasDiagnosis, featured: featured.filter((id) => ids.includes(id)) };
}

/**
 * 다음 학습일에 할 양(완료 화면 '내일 N장쯤'). 오늘 세션과 같은 조립을 다음 학습일 시작 + 1시간으로 부른다.
 * 그날 도입한 새 카드는 0. held = 아직 저장하지 않은(쥐고 있는) 평가 한 건의 카드 상태(덮어쓴다).
 */
export function nextStudyDayCount(
  ordered: readonly Card[], userCards: readonly DbUserCard[], newPerDay: number, now: Date, held?: UserCard | null,
): number {
  const users = held
    ? [...userCards.filter((u) => u.card_id !== held.card_id), toDbUserCard(held, now.toISOString())]
    : userCards;
  const at = new Date(studyDayStartMs(studyDay(now.getTime()) + 1) + 3_600_000);
  return buildSession({ cards: eligibleCards(ordered, users), now: at, newPerDay, newIntroducedToday: 0 }).length;
}

export function countNextStudyDay(dbs: AppDbs, now: Date, held?: UserCard | null): number {
  const ur = userRepo(dbs.user);
  return nextStudyDayCount(orderedSubjectCards(dbs).ordered, ur.listUserCards(), getNewPerDay(ur), now, held);
}
