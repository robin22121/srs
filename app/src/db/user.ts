import type { Driver } from "./driver";

export type CardState = "new" | "learning" | "review" | "easy_pool" | "suspended";
export interface UserCard {
  card_id: string; state: CardState; chosen_hook_id: string | null;
  stability: number; difficulty: number; due: string | null; reps: number; lapses: number;
  last_review: string | null; box: number; updated_at: string;
}
export interface ReviewLog {
  id: string; card_id: string; hook_id: string | null; layer: string; rating: 1 | 2 | 3 | 4;
  hints_used: 0 | 1 | 2; response_ms: number | null; elapsed_days: number | null;
  source: "study" | "diagnosis" | "boss"; reviewed_at: string;
}
export interface DiagnosisRow { id: string; taken_at: string; level_chosen: string | null; theta: number | null; items_json: string }

export interface BossBattleDb { week_id: string; card_ids_json: string; hp: number; result: string | null; completed_at: string | null }

// user.db 리포지토리. review_log 는 추가·조회만 있다(수정/삭제 API 없음, DB 트리거로도 막음).
export function userRepo(db: Driver) {
  return {
    getUserCard: (cardId: string) => db.get<UserCard>("SELECT * FROM user_card WHERE card_id = ?", [cardId]),
    upsertUserCard: (c: UserCard) =>
      db.run(
        `INSERT INTO user_card (card_id,state,chosen_hook_id,stability,difficulty,due,reps,lapses,last_review,box,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(card_id) DO UPDATE SET state=excluded.state, chosen_hook_id=excluded.chosen_hook_id,
           stability=excluded.stability, difficulty=excluded.difficulty, due=excluded.due, reps=excluded.reps,
           lapses=excluded.lapses, last_review=excluded.last_review, box=excluded.box, updated_at=excluded.updated_at`,
        [c.card_id, c.state, c.chosen_hook_id, c.stability, c.difficulty, c.due, c.reps, c.lapses, c.last_review, c.box, c.updated_at]),
    appendReviewLog: (r: ReviewLog) =>
      db.run(
        `INSERT INTO review_log (id,card_id,hook_id,layer,rating,hints_used,response_ms,elapsed_days,source,reviewed_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [r.id, r.card_id, r.hook_id, r.layer, r.rating, r.hints_used, r.response_ms, r.elapsed_days, r.source, r.reviewed_at]),
    listReviewLog: (cardId: string) =>
      db.all<ReviewLog>("SELECT * FROM review_log WHERE card_id = ? ORDER BY reviewed_at, id", [cardId]),
    listAllReviewLog: () => db.all<ReviewLog>("SELECT * FROM review_log ORDER BY reviewed_at, id"),
    listUserCards: () => db.all<UserCard>("SELECT * FROM user_card"),
    /** since(ISO) 이후 처음 학습 기록이 생긴 카드 수 = 오늘 도입한 새 카드 수. */
    countNewIntroducedSince: (sinceIso: string) =>
      db.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM (SELECT card_id FROM review_log WHERE source = 'study'
           GROUP BY card_id HAVING MIN(reviewed_at) >= ?)`, [sinceIso])!.n,
    /** since(ISO) 이후의 학습(study) 기록의 카드·평가·시각(시각 순) — 오늘 학습 요약(완료 화면)용. */
    listStudyRatingsSince: (sinceIso: string) =>
      db.all<{ card_id: string; rating: 1 | 2 | 3 | 4; reviewed_at: string }>(
        "SELECT card_id, rating, reviewed_at FROM review_log WHERE source = 'study' AND reviewed_at >= ? ORDER BY reviewed_at, id", [sinceIso]),
    /** 진단이 아닌 평가 기록이 있는 카드의 가장 이른 평가 시각(숲의 '내 나무'와 그 순서용). */
    listFirstEvalByCard: () =>
      db.all<{ card_id: string; first_at: string }>(
        "SELECT card_id, MIN(reviewed_at) AS first_at FROM review_log WHERE source != 'diagnosis' GROUP BY card_id"),
    /** 그 단어(note)의 user_card 행 전부의 고른 고리만 바꾼다(한 트랜잭션). 숲에서 평가 없이 고리만 고를 때. */
    setChosenHookForNote: (noteId: string, hookId: string) => {
      const prefix = `${noteId}:`;
      db.exec("BEGIN");
      try {
        db.run(
          "UPDATE user_card SET chosen_hook_id = ? WHERE substr(card_id, 1, ?) = ? AND instr(substr(card_id, ?), ':') = 0",
          [hookId, prefix.length, prefix, prefix.length + 1]);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    insertDiagnosis: (d: DiagnosisRow) =>
      db.run("INSERT INTO diagnosis (id,taken_at,level_chosen,theta,items_json) VALUES (?,?,?,?,?)",
        [d.id, d.taken_at, d.level_chosen, d.theta, d.items_json]),
    /** 가장 최근 진단(taken_at 기준). 없으면 undefined. */
    latestDiagnosis: () => db.get<DiagnosisRow>("SELECT * FROM diagnosis ORDER BY taken_at DESC, id DESC LIMIT 1"),
    listDiagnoses: () => db.all<DiagnosisRow>("SELECT * FROM diagnosis ORDER BY taken_at, id"),
    getBossBattle: (weekId: string) => db.get<BossBattleDb>("SELECT * FROM boss_battle WHERE week_id = ?", [weekId]),
    insertBossBattle: (b: BossBattleDb) =>
      db.run("INSERT INTO boss_battle (week_id,card_ids_json,hp,result,completed_at) VALUES (?,?,?,?,?)",
        [b.week_id, b.card_ids_json, b.hp, b.result, b.completed_at]),
    updateBossBattle: (weekId: string, hp: number, result: string | null, completedAt: string | null) =>
      db.run("UPDATE boss_battle SET hp = ?, result = ?, completed_at = ? WHERE week_id = ?", [hp, result, completedAt, weekId]),
    /** 아직 한 장도 풀지 않은 이번 주 보스의 묶음·HP를 다시 고른 값으로 바꾼다. */
    updateBossBattleCards: (weekId: string, cardIdsJson: string, hp: number) =>
      db.run("UPDATE boss_battle SET card_ids_json = ?, hp = ? WHERE week_id = ?", [cardIdsJson, hp, weekId]),
    listBossBattles: () => db.all<BossBattleDb>("SELECT * FROM boss_battle ORDER BY week_id"),
    /** [fromIso, toIso) 사이의 boss 로그(이어하기용). */
    listBossLogsBetween: (fromIso: string, toIso: string) =>
      db.all<ReviewLog>("SELECT * FROM review_log WHERE source = 'boss' AND reviewed_at >= ? AND reviewed_at < ? ORDER BY reviewed_at, id", [fromIso, toIso]),
    getSetting: (key: string) => db.get<{ value: string }>("SELECT value FROM setting WHERE key = ?", [key])?.value,
    setSetting: (key: string, value: string) =>
      db.run("INSERT INTO setting (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, value]),
    /** 첫 실행 시각을 한 번만 기록한다. 이미 있으면 건드리지 않는다. */
    ensureFirstLaunchAt: (nowIso: string) =>
      db.run("INSERT INTO setting (key,value) VALUES ('first_launch_at',?) ON CONFLICT(key) DO NOTHING", [nowIso]),
  };
}
