import type { Driver } from "./driver";

// user.db 마이그레이션: PRAGMA user_version. 배열 index+1 = 버전. 기존 항목은 고치지 않고 뒤에 추가만 한다.
const MIGRATIONS: string[] = [
  // v1
  `CREATE TABLE user_card (
     card_id TEXT PRIMARY KEY,
     state TEXT NOT NULL CHECK (state IN ('new','learning','review','easy_pool','suspended')),
     chosen_hook_id TEXT,
     stability REAL NOT NULL DEFAULT 0,
     difficulty REAL NOT NULL DEFAULT 0,
     due TEXT,
     reps INTEGER NOT NULL DEFAULT 0,
     lapses INTEGER NOT NULL DEFAULT 0,
     last_review TEXT,
     box INTEGER NOT NULL DEFAULT 1,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE review_log (
     id TEXT PRIMARY KEY,
     card_id TEXT NOT NULL,
     hook_id TEXT,
     layer TEXT NOT NULL,
     rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
     hints_used INTEGER NOT NULL DEFAULT 0 CHECK (hints_used BETWEEN 0 AND 2),
     response_ms INTEGER,
     elapsed_days REAL,
     source TEXT NOT NULL CHECK (source IN ('study','diagnosis','boss')),
     reviewed_at TEXT NOT NULL
   );
   CREATE INDEX idx_review_log_card ON review_log(card_id, reviewed_at);
   CREATE TRIGGER review_log_no_update BEFORE UPDATE ON review_log
     BEGIN SELECT RAISE(ABORT, 'review_log is append-only'); END;
   CREATE TRIGGER review_log_no_delete BEFORE DELETE ON review_log
     BEGIN SELECT RAISE(ABORT, 'review_log is append-only'); END;
   CREATE TABLE diagnosis (
     id TEXT PRIMARY KEY, taken_at TEXT NOT NULL, level_chosen TEXT, theta REAL, items_json TEXT NOT NULL
   );
   CREATE TABLE boss_battle (
     week_id TEXT PRIMARY KEY, card_ids_json TEXT NOT NULL, hp INTEGER NOT NULL, result TEXT, completed_at TEXT
   );
   CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
];

export const LATEST_USER_VERSION = MIGRATIONS.length;

export function getUserVersion(db: Driver): number {
  return db.get<{ user_version: number }>("PRAGMA user_version")?.user_version ?? 0;
}

/** 현재 버전부터 최신까지 순서대로 적용. 각 단계는 트랜잭션. 적용 후 버전을 돌려준다. */
export function migrateUserDb(db: Driver): number {
  let v = getUserVersion(db);
  for (; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return v;
}
