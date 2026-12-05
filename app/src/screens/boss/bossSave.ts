// 보스전 읽기·쓰기(화면 밖 순수 DB 로직, B-3·B-5·B-6). react-native 를 import 하지 않아 node 시험에서 그대로 부른다.
import type { Driver } from '../../db/driver';
import { userRepo, type ReviewLog, type UserCard as DbUserCard } from '../../db/user';
import {
  applyReview, BOSS_CHOICE_LAYER, BOSS_RIGHT, BOSS_WRONG, bossBattleCopy, bossState, bossWeekId, bossWeekStartDayOfId,
  newUserCard, studyDay, studyDayStartMs, type BossState, type EngineDeps, type ReviewLogRow, type UserCard,
} from '../../engine';
import { toDbUserCard } from '../study/session';

/** 그 주의 보스전 기록 전부(표식 무관, 시각 순). */
export function weekBossLogs(db: Driver, weekId: string): ReviewLog[] {
  const start = bossWeekStartDayOfId(weekId);
  return userRepo(db).listBossLogsBetween(
    new Date(studyDayStartMs(start)).toISOString(), new Date(studyDayStartMs(start + 7)).toISOString());
}

/** 그 주 보스전 기록 중 표식(layer='choice')이 있는 것으로 계산한 판 상태. */
export function loadBossState(db: Driver, weekId: string, cardIds: readonly string[], now: Date): BossState {
  const logs = weekBossLogs(db, weekId).filter((l) => l.layer === BOSS_CHOICE_LAYER);
  return bossState(cardIds, logs, studyDay(now.getTime()));
}

/** boss_battle 의 표시용 사본을 판 상태에 맞춘다(다르면 쓴다). 이긴 결과는 내리지 않는다. */
export function syncBattleCopy(db: Driver, weekId: string, st: BossState): void {
  const ur = userRepo(db);
  const row = ur.getBossBattle(weekId);
  if (!row) return;
  const c = bossBattleCopy(st, row.result);
  if (c.hp !== row.hp || c.result !== row.result || c.completed_at !== row.completed_at) {
    ur.updateBossBattle(weekId, c.hp, c.result, c.completed_at);
  }
}

export type SaveResult =
  | { saved: true; log: ReviewLogRow; state: BossState; cardWritten: boolean }
  | { saved: false; reason: 'week_changed' };

/**
 * 보스전 답 한 건 저장(한 트랜잭션). 답 시각의 주가 판의 주와 다르면 저장하지 않는다(B-6).
 * 카드 행은 트랜잭션 안에서 다시 읽어 같은 전이 함수로 적용하고, 결과가 그대로면 카드 행을 쓰지 않는다(기록만 추가, B-5).
 */
export function saveBossAnswer(
  db: Driver,
  a: { weekId: string; cardIds: readonly string[]; cardId: string; correct: boolean; responseMs: number },
  deps: EngineDeps,
): SaveResult {
  const now = deps.now();
  if (bossWeekId(studyDay(now.getTime())) !== a.weekId) return { saved: false, reason: 'week_changed' };
  const ur = userRepo(db);
  db.exec('BEGIN');
  try {
    const row = ur.getUserCard(a.cardId);
    const prev: UserCard = row ? (row as unknown as UserCard) : newUserCard(a.cardId);
    const { state, log } = applyReview(prev, {
      card_id: a.cardId, hook_id: null, layer: BOSS_CHOICE_LAYER, rating: a.correct ? BOSS_RIGHT : BOSS_WRONG,
      hints_used: 0, response_ms: a.responseMs, source: 'boss',
    }, { now: () => now, uuid: deps.uuid });
    const cardWritten = state !== prev;
    if (cardWritten) ur.upsertUserCard(toDbUserCard(state, log.reviewed_at) as DbUserCard);
    ur.appendReviewLog(log as ReviewLog);
    const st = loadBossState(db, a.weekId, a.cardIds, now);
    syncBattleCopy(db, a.weekId, st);
    db.exec('COMMIT');
    return { saved: true, log, state: st, cardWritten };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
