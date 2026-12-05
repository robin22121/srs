// 사용자 데이터 백업: user.db 의 user_card·review_log·diagnosis·boss_battle·setting 을 JSON 한 파일로.
// 가져오기는 스키마·sha256 검증 → 한 트랜잭션에서 교체 → review_log 재생으로 user_card 대조 → 어긋나면 ROLLBACK.
import { z } from 'zod';
import type { Driver } from '../db/driver';
import { replay, type ReviewLogRow } from '../engine';
import { sha256Hex } from './sha256';

export const BACKUP_SCHEMA_VERSION = 1;
/** content.db 설치 상태 표식이라 사용자 데이터가 아니다(백업에 넣지 않고, 가져오기로 지우지도 않는다). */
const SETTING_EXCLUDED = ['content_bundle_version', 'pre_import_backup', 'diag_progress', 'last_backup_at'];
/** 가져오기 직전 기록(백업 JSON 문자열) 보관 키. 백업에 싣지 않고 가져오기로 지우지도 않는다. */
export const PRE_IMPORT_KEY = 'pre_import_backup';

const str = z.string();
const nstr = z.string().nullable();
const userCardS = z.object({
  card_id: str, state: z.enum(['new', 'learning', 'review', 'easy_pool', 'suspended']), chosen_hook_id: nstr,
  stability: z.number(), difficulty: z.number(), due: nstr, reps: z.number().int(), lapses: z.number().int(),
  last_review: nstr, box: z.number().int(), updated_at: str,
}).strict();
const reviewLogS = z.object({
  id: str, card_id: str, hook_id: nstr, layer: str, rating: z.number().int().min(1).max(4),
  hints_used: z.number().int().min(0).max(2), response_ms: z.number().nullable(), elapsed_days: z.number().nullable(),
  source: z.enum(['study', 'diagnosis', 'boss']), reviewed_at: str,
}).strict();
const diagnosisS = z.object({ id: str, taken_at: str, level_chosen: nstr, theta: z.number().nullable(), items_json: str }).strict();
const bossS = z.object({ week_id: str, card_ids_json: str, hp: z.number().int(), result: nstr, completed_at: nstr }).strict();
const settingS = z.object({ key: str, value: str }).strict();

const dataS = z.object({
  user_card: z.array(userCardS), review_log: z.array(reviewLogS), diagnosis: z.array(diagnosisS),
  boss_battle: z.array(bossS), setting: z.array(settingS),
}).strict();
const fileS = z.object({
  app: z.literal('srs-memory-palace'), schema_version: z.number().int(), exported_at: str,
  content_bundle_version: nstr, sha256: str, data: dataS,
}).strict();

export type BackupData = z.infer<typeof dataS>;
export type BackupFile = z.infer<typeof fileS>;

/** 데이터 해시. 키 순서는 readBackupData 가 고정하고, JSON 왕복에서도 유지된다. */
export const hashData = (data: BackupData) => sha256Hex(JSON.stringify(data));

export function readBackupData(user: Driver): BackupData {
  const q = <T>(sql: string) => user.all(sql).map((x) => ({ ...x })) as unknown as T[];
  return {
    user_card: q<BackupData['user_card'][number]>('SELECT * FROM user_card ORDER BY card_id'),
    review_log: q<BackupData['review_log'][number]>('SELECT * FROM review_log ORDER BY reviewed_at, id'),
    diagnosis: q<BackupData['diagnosis'][number]>('SELECT * FROM diagnosis ORDER BY taken_at, id'),
    boss_battle: q<BackupData['boss_battle'][number]>('SELECT * FROM boss_battle ORDER BY week_id'),
    setting: q<BackupData['setting'][number]>('SELECT * FROM setting ORDER BY key').filter((s) => !SETTING_EXCLUDED.includes(s.key)),
  };
}

export function exportBackup(user: Driver, bundleVersion: string | null, now: Date = new Date()): BackupFile {
  const data = readBackupData(user);
  return {
    app: 'srs-memory-palace', schema_version: BACKUP_SCHEMA_VERSION, exported_at: now.toISOString(),
    content_bundle_version: bundleVersion, sha256: hashData(data), data,
  };
}

export interface BackupSummary {
  cards: number; logs: number; diagnoses: number; battles: number; sha256: string; exportedAt: string;
  /** 기록 재생값으로 다시 맞춘 카드 수(가져오기에서만 채움). */
  recalculated: number;
}

export const summarize = (f: BackupFile): BackupSummary => ({
  cards: f.data.user_card.length, logs: f.data.review_log.length, diagnoses: f.data.diagnosis.length,
  battles: f.data.boss_battle.length, sha256: f.sha256, exportedAt: f.exported_at, recalculated: 0,
});

/** 파일 문자열 → 검증된 BackupFile. 형식·버전·해시가 틀리면 한국어 메시지로 throw. */
export function parseBackup(text: string): BackupFile {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('백업 파일이 아니에요(JSON을 읽을 수 없음)'); }
  const sv = (raw as { schema_version?: unknown } | null)?.schema_version;
  if (typeof sv === 'number' && sv > BACKUP_SCHEMA_VERSION) throw new Error(`더 새 버전의 백업이에요(v${sv}). 앱을 업데이트해 주세요`);
  const r = fileS.safeParse(raw);
  if (!r.success) throw new Error('백업 파일 형식이 맞지 않아요');
  if (r.data.schema_version !== BACKUP_SCHEMA_VERSION) throw new Error(`지원하지 않는 백업 버전이에요(v${r.data.schema_version})`);
  if (hashData(r.data.data) !== r.data.sha256) throw new Error('백업 파일이 손상됐어요(해시 불일치)');
  return r.data;
}

const REPLAY_COLS = ['state', 'stability', 'difficulty', 'due', 'reps', 'lapses', 'last_review', 'box'] as const;
type RebuiltCard = ReturnType<typeof replay> extends Map<string, infer V> ? V : never;

/**
 * review_log 만으로 다시 계산한 user_card 와 저장된 user_card 를 대조한다.
 * bad = 모든 어긋남, fatal = 기록과 무관해 고칠 수 없는 것('user_card 없음'·'기록 없는 학습 상태'),
 * fixes = 값만 다른 카드(기록 재생값으로 덮어쓸 수 있음).
 */
function analyzeReplay(data: BackupData): { bad: string[]; fatal: string[]; fixes: Map<string, RebuiltCard> } {
  const rebuilt = replay(data.review_log as unknown as ReviewLogRow[]);
  const stored = new Map(data.user_card.map((c) => [c.card_id, c]));
  const bad: string[] = [];
  const fatal: string[] = [];
  const fixes = new Map<string, RebuiltCard>();
  const same = (a: number | string | null, b: number | string | null) =>
    typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b;
  for (const [id, r] of rebuilt) {
    if (r.state === 'new') continue; // 진단에서 Easy 가 아니면 상태 변화 없음
    const s = stored.get(id);
    if (!s) { bad.push(`${id}: user_card 없음`); fatal.push(bad[bad.length - 1]); continue; }
    for (const k of REPLAY_COLS) {
      if (!same(r[k], s[k])) { bad.push(`${id}.${k}: 저장 ${s[k]} ≠ 재생 ${r[k]}`); fixes.set(id, r); break; }
    }
  }
  for (const s of data.user_card) {
    if ((s.reps > 0 || s.state === 'review' || s.state === 'easy_pool') && !rebuilt.has(s.card_id)) {
      bad.push(`${s.card_id}: 기록 없는 학습 상태`);
      fatal.push(bad[bad.length - 1]);
    }
  }
  return { bad, fatal, fixes };
}

/** review_log 만으로 다시 계산한 user_card 와 저장된 user_card 의 어긋남 목록(빈 배열 = 일치). */
export const replayMismatches = (data: BackupData): string[] => analyzeReplay(data).bad;

/** 화면에 나가는 문구는 쉬운 말, 카드 번호·숫자 원문은 detail 에만 둔다. */
function mismatchError(bad: string[], count: number): Error {
  const e = new Error(`백업 내용이 서로 맞지 않아 가져올 수 없어요(카드 ${count}장)`);
  (e as Error & { detail?: string }).detail = `기록 재생과 카드 상태가 달라요: ${bad.slice(0, 3).join('; ')}${bad.length > 3 ? ` 외 ${bad.length - 3}건` : ''}`;
  return e;
}

/** 값만 어긋난 카드는 기록 재생값으로 맞춘다. 고칠 수 없는 어긋남이 있으면 throw. */
function reconcile(data: BackupData): { data: BackupData; recalculated: number } {
  const { bad, fatal, fixes } = analyzeReplay(data);
  if (fatal.length) throw mismatchError(bad, fatal.length);
  if (!fixes.size) return { data, recalculated: 0 };
  const user_card = data.user_card.map((c) => {
    const r = fixes.get(c.card_id);
    return r ? { ...c, state: r.state, stability: r.stability, difficulty: r.difficulty, due: r.due, reps: r.reps, lapses: r.lapses, last_review: r.last_review, box: r.box } : c;
  });
  return { data: { ...data, user_card }, recalculated: fixes.size };
}

const TRIGGER = 'review_log_no_delete';
const INSERTS: [string, string[]][] = [
  ['user_card', ['card_id', 'state', 'chosen_hook_id', 'stability', 'difficulty', 'due', 'reps', 'lapses', 'last_review', 'box', 'updated_at']],
  ['review_log', ['id', 'card_id', 'hook_id', 'layer', 'rating', 'hints_used', 'response_ms', 'elapsed_days', 'source', 'reviewed_at']],
  ['diagnosis', ['id', 'taken_at', 'level_chosen', 'theta', 'items_json']],
  ['boss_battle', ['week_id', 'card_ids_json', 'hp', 'result', 'completed_at']],
  ['setting', ['key', 'value']],
];

/**
 * 사용자 데이터를 data 로 통째로 교체(한 트랜잭션). review_log 는 삭제 금지 트리거가 있어
 * 트랜잭션 안에서 트리거를 내렸다가 다시 만든다(실패하면 ROLLBACK 이 트리거도 되돌린다).
 * verify=true 면 커밋 전에 재생 대조를 하고 어긋나면 되돌린다.
 * preImport: 문자열이면 같은 트랜잭션에서 가져오기 전 보관본으로 저장, null 이면 보관본을 지운다, 생략하면 그대로 둔다.
 */
export function replaceUserData(user: Driver, data: BackupData, verify: boolean, preImport?: string | null): void {
  user.exec('BEGIN');
  try {
    const trig = user.get<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?", [TRIGGER]);
    if (!trig) throw new Error('review_log 보호 트리거를 찾지 못했어요');
    user.exec(`DROP TRIGGER ${TRIGGER}`);
    for (const [t] of INSERTS) {
      if (t === 'setting') user.run(`DELETE FROM setting WHERE key NOT IN (${SETTING_EXCLUDED.map(() => '?').join(',')})`, SETTING_EXCLUDED);
      else user.exec(`DELETE FROM ${t}`);
    }
    for (const [t, cols] of INSERTS) {
      const sql = `INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
      for (const row of data[t as keyof BackupData] as unknown as Record<string, string | number | null>[]) {
        user.run(sql, cols.map((c) => row[c]));
      }
    }
    user.exec(trig.sql);
    if (typeof preImport === 'string') {
      user.run("INSERT INTO setting (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [PRE_IMPORT_KEY, preImport]);
    } else if (preImport === null) {
      user.run('DELETE FROM setting WHERE key = ?', [PRE_IMPORT_KEY]);
    }
    if (verify) {
      const bad = replayMismatches(readBackupData(user));
      if (bad.length) throw mismatchError(bad, bad.length);
    }
    user.exec('COMMIT');
  } catch (e) {
    user.exec('ROLLBACK');
    throw e;
  }
}

/**
 * 파일을 검증하고(스키마·해시) 사용자 데이터를 교체한다. 실패하면 기존 데이터는 그대로다.
 * 값만 다른 카드는 기록 재생값으로 맞춰 가져온다(summary.recalculated). 교체 직전 현재 기록은 되돌리기용으로 보관한다.
 */
export function importBackup(user: Driver, text: string): BackupSummary {
  const file = parseBackup(text);
  const { data, recalculated } = reconcile(file.data);
  replaceUserData(user, data, true, JSON.stringify(exportBackup(user, null)));
  return { ...summarize(file), recalculated };
}

/** 보관된 '가져오기 전' 기록의 저장 시각(ISO). 없으면 null. */
export function preImportAt(user: Driver): string | null {
  const v = user.get<{ value: string }>('SELECT value FROM setting WHERE key = ?', [PRE_IMPORT_KEY])?.value;
  if (!v) return null;
  try { return (JSON.parse(v) as { exported_at?: string }).exported_at ?? null; } catch { return null; }
}

/** 보관본 저장 시각 뒤에 쌓인 학습 기록 수(되돌리면 사라지는 기록). 보관본이 없으면 0. */
export function logsSincePreImport(user: Driver): number {
  const at = preImportAt(user);
  if (!at) return 0;
  return user.get<{ n: number }>('SELECT COUNT(*) AS n FROM review_log WHERE reviewed_at > ?', [at])?.n ?? 0;
}

/** 가져오기 전 보관본으로 되돌리고 보관본을 지운다(되돌리기의 되돌리기는 없다). */
export function restorePreImport(user: Driver): BackupSummary {
  const v = user.get<{ value: string }>('SELECT value FROM setting WHERE key = ?', [PRE_IMPORT_KEY])?.value;
  if (!v) throw new Error('되돌릴 기록이 없어요');
  const file = parseBackup(v);
  const { data, recalculated } = reconcile(file.data);
  replaceUserData(user, data, true, null);
  return { ...summarize(file), recalculated };
}

export const wipeUserData = (user: Driver) =>
  replaceUserData(user, { user_card: [], review_log: [], diagnosis: [], boss_battle: [], setting: [] }, false);
