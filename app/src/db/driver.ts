// 최소 SQL 드라이버 인터페이스. 앱은 expo-sqlite, 테스트는 node:sqlite 어댑터를 쓴다.
export type SqlValue = string | number | null;

export interface Driver {
  exec(sql: string): void;
  run(sql: string, params?: SqlValue[]): void;
  all<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): T[];
  get<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): T | undefined;
}

/** expo-sqlite 의 동기 DB(SQLiteDatabase) 어댑터. 구조적 타이핑이라 expo-sqlite 를 import 하지 않는다. */
export interface ExpoDbLike {
  execSync(sql: string): void;
  runSync(sql: string, params: SqlValue[]): unknown;
  getAllSync<T>(sql: string, params: SqlValue[]): T[];
  getFirstSync<T>(sql: string, params: SqlValue[]): T | null;
}

export function expoDriver(db: ExpoDbLike): Driver {
  return {
    exec: (sql) => db.execSync(sql),
    run: (sql, p = []) => void db.runSync(sql, p),
    all: <T>(sql: string, p: SqlValue[] = []) => db.getAllSync<T>(sql, p),
    get: <T>(sql: string, p: SqlValue[] = []) => db.getFirstSync<T>(sql, p) ?? undefined,
  };
}

/** node:sqlite 의 DatabaseSync 어댑터(테스트용). */
export interface NodeDbLike {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...p: SqlValue[]): unknown;
    all(...p: SqlValue[]): unknown[];
    get(...p: SqlValue[]): unknown;
  };
}

export function nodeDriver(db: NodeDbLike): Driver {
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, p = []) => void db.prepare(sql).run(...p),
    all: <T>(sql: string, p: SqlValue[] = []) => db.prepare(sql).all(...p) as T[],
    get: <T>(sql: string, p: SqlValue[] = []) => db.prepare(sql).get(...p) as T | undefined,
  };
}
