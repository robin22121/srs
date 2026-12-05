// 오늘 세션 만들기(학습 화면·홈 공통) + 설정값 읽기·쓰기.
import { contentRepo } from '../db/content';
import type { AppDbs } from '../db/open';
import { userRepo } from '../db/user';
import { buildSession, DEFAULT_NEW_PER_DAY, DIAG_LEVELS, type UserCard } from '../engine';
import { classifyFromRow } from '../screens/diagnosis/plan';
import { eligibleCards, orderCardsByDiagnosis, orderCardsByStartLevel, startOfLocalDayIso } from '../screens/study/session';

export const NEW_PER_DAY_KEY = 'new_per_day';
export const NEW_PER_DAY_MAX = 100;
/** 진단 화면에서 고른 수준(묶음 id). 진단 기록이 없을 때 새 카드 순서에 쓴다. */
export const START_LEVEL_KEY = 'start_level';

/** 하루 새 카드 한도(설정 없거나 잘못된 값이면 기본값). */
export function getNewPerDay(users: ReturnType<typeof userRepo>): number {
  const n = Number(users.getSetting(NEW_PER_DAY_KEY));
  return Number.isInteger(n) && n >= 0 && n <= NEW_PER_DAY_MAX ? n : DEFAULT_NEW_PER_DAY;
}

export interface TodayPlan { cards: UserCard[]; ids: string[]; hasDiagnosis: boolean }

export function buildTodayPlan(dbs: AppDbs, now: Date): TodayPlan {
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
  const cards = eligibleCards(ordered, ur.listUserCards());
  const ids = buildSession({
    cards, now, newPerDay: getNewPerDay(ur), newIntroducedToday: ur.countNewIntroducedSince(startOfLocalDayIso(now)),
  });
  return { cards, ids, hasDiagnosis: !!diag };
}
