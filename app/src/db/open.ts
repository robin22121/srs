// 앱 진입점의 DB 열기(expo-sqlite). Node 테스트에서는 쓰지 않는다(index.ts 에서 내보내지 않음).
// - content.db: 번들 에셋을 문서(SQLite) 폴더로 복사. manifest.bundle_version 이 user.db 에 적힌 값과 다를 때만 덮어쓴다.
//   웹(expo-sqlite web, OPFS)도 같은 경로: importDatabaseFromAssetAsync 가 에셋 URL 을 받아 워커에서 복사한다.
// - 열고 나서 PRAGMA query_only=1 → 읽기 전용(expo-sqlite 에 readOnly 열기 옵션이 없음).
// - user.db: 열고 migrateUserDb, 첫 실행 시각(first_launch_at)을 한 번만 기록.
import { importDatabaseFromAssetAsync, openDatabaseAsync } from 'expo-sqlite';
import manifest from '../../assets/content/manifest.json';
import { expoDriver, type Driver } from './driver';
import { migrateUserDb } from './migrations';
import { userRepo } from './user';

export const CONTENT_DB_NAME = 'content.db';
export const USER_DB_NAME = 'user.db';
const BUNDLE_KEY = 'content_bundle_version';

export interface AppDbs { content: Driver; user: Driver }

async function open(): Promise<AppDbs> {
  const userDb = await openDatabaseAsync(USER_DB_NAME);
  const user = expoDriver(userDb);
  migrateUserDb(user);
  const users = userRepo(user);
  users.ensureFirstLaunchAt(new Date().toISOString());

  const want = manifest.bundle_version;
  const changed = users.getSetting(BUNDLE_KEY) !== want;
  await importDatabaseFromAssetAsync(CONTENT_DB_NAME, {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    assetId: require('../../assets/content/content.db'),
    forceOverwrite: changed,
  });
  const contentDb = await openDatabaseAsync(CONTENT_DB_NAME);
  const content = expoDriver(contentDb);
  content.exec('PRAGMA query_only = 1');
  const got = content.get<{ value: string }>("SELECT value FROM meta WHERE key = 'bundle_version'")?.value;
  if (got !== want) throw new Error(`content.db bundle_version ${got} ≠ manifest ${want}`);
  if (changed) users.setSetting(BUNDLE_KEY, want);
  return { content, user };
}

let pending: Promise<AppDbs> | null = null;

/** 앱 전체에서 한 번만 연다. 실패하면 다음 호출에서 다시 시도한다. */
export function getAppDbs(): Promise<AppDbs> {
  if (!pending) pending = open().catch((e) => { pending = null; throw e; });
  return pending;
}
