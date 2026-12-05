/// <reference types="node" />
// node --test (tsx): 내보내기 → 사용자 데이터 삭제 → 가져오기 후 user_card·review_log 행 수와 내용 해시가 같다(W10 종료 조건).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { nodeDriver, migrateUserDb, userRepo, type ReviewLog } from "../db";
import { applyReview, newUserCard, Rating, type RatingValue } from "../engine";
import { exportBackup, hashData, importBackup, logsSincePreImport, parseBackup, PRE_IMPORT_KEY, preImportAt, readBackupData, replayMismatches, restorePreImport, wipeUserData } from "./backup";
import { loadBossState, saveBossAnswer } from "../screens/boss/bossSave";
import { bossWeekIdAt, studyDay, studyDayStartMs, type UserCard as EngineCard } from "../engine";
import { sha256Hex } from "./sha256";

const hasTrigger = (d: ReturnType<typeof nodeDriver>) =>
  !!d.get("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='review_log_no_delete'");

function seededDb() {
  const d = nodeDriver(new DatabaseSync(":memory:"));
  migrateUserDb(d);
  const u = userRepo(d);
  let n = 0;
  const T0 = Date.UTC(2026, 9, 1, 9);
  for (let c = 0; c < 40; c++) {
    const id = `en:w:word${c}:meaning_recall`;
    let st = newUserCard(id);
    const rounds = 1 + (c % 5);
    for (let r = 0; r < rounds; r++) {
      const at = T0 + (r * 3 + (c % 3)) * 86_400_000 + c * 1000;
      const source = c % 7 === 0 && r === 0 ? "diagnosis" : r === 3 ? "boss" : "study";
      const rating = (c % 7 === 0 && r === 0 ? Rating.Easy : [3, 1, 4, 2, 3][(c + r) % 5]) as RatingValue;
      const { state, log } = applyReview(st, {
        card_id: id, hook_id: `en:w:word${c}#h1`, layer: "meaning", rating, hints_used: (r % 3) as 0 | 1 | 2,
        response_ms: 1500 + r * 700, source,
      }, { now: () => new Date(at), uuid: () => `00000000-0000-4000-8000-${String(n++).padStart(12, "0")}` });
      u.appendReviewLog(log as ReviewLog);
      st = state;
    }
    u.upsertUserCard({ ...st, updated_at: st.updated_at ?? new Date(T0).toISOString() });
  }
  u.insertDiagnosis({ id: "d1", taken_at: new Date(T0).toISOString(), level_chosen: "고2", theta: 0.31, items_json: "[1,2,3]" });
  u.insertBossBattle({ week_id: "2026-W41", card_ids_json: '["a","b"]', hp: 1, result: null, completed_at: null });
  u.setSetting("new_per_day", "15");
  u.setSetting("content_bundle_version", "abc");
  return { d, u };
}

test("sha256Hex 는 node:crypto 와 같다(한글·이모지·블록 경계 포함)", () => {
  for (const s of ["", "abc", "암기 궁전", "😀 mix ✓", "x".repeat(55), "x".repeat(56), "x".repeat(64), "가".repeat(1000)]) {
    assert.equal(sha256Hex(s), createHash("sha256").update(s, "utf8").digest("hex"));
  }
});

test("내보내기 → 삭제 → 가져오기: 행 수와 해시 동일, 재생 대조 통과", () => {
  const { d, u } = seededDb();
  const before = exportBackup(d, "bundle-1");
  assert.equal(before.data.user_card.length, 40);
  assert.ok(before.data.review_log.length >= 40);
  assert.ok(!before.data.setting.some((s) => s.key === "content_bundle_version"), "설치 표식은 백업에 없다");
  const text = JSON.stringify(before);

  wipeUserData(d);
  assert.equal(u.listUserCards().length, 0);
  assert.equal(u.listAllReviewLog().length, 0);
  assert.equal(u.getSetting("content_bundle_version"), "abc", "삭제해도 설치 표식은 남는다");
  assert.ok(hasTrigger(d), "삭제 뒤 트리거 복구");

  const info = importBackup(d, text);
  const after = exportBackup(d, "bundle-1");
  assert.equal(after.data.user_card.length, before.data.user_card.length);
  assert.equal(after.data.review_log.length, before.data.review_log.length);
  assert.equal(info.cards, 40);
  assert.equal(after.sha256, before.sha256);
  assert.equal(hashData(after.data), before.sha256);
  assert.deepEqual(after.data, before.data);
  assert.equal(u.getSetting("new_per_day"), "15");
  assert.throws(() => d.run("DELETE FROM review_log"), /append-only/, "가져온 뒤에도 트리거 유지");
  assert.throws(() => d.run("UPDATE review_log SET rating = 1"), /append-only/);
});

test("손상·불일치 백업은 거부하고 기존 데이터를 건드리지 않는다", () => {
  const { d } = seededDb();
  const good = exportBackup(d, "b");
  const snapshot = exportBackup(d, "b").sha256;

  assert.throws(() => parseBackup("not json"), /JSON/);
  assert.throws(() => parseBackup(JSON.stringify({ ...good, schema_version: 2 })), /더 새 버전/);
  assert.throws(() => parseBackup(JSON.stringify({ ...good, app: "other" })), /형식/);
  const tampered = structuredClone(good);
  tampered.data.review_log[0].rating = 1;
  assert.throws(() => parseBackup(JSON.stringify(tampered)), /해시/);

  // 해시를 맞춰도 기록 없는 학습 상태는 거부(쉬운 문구 + detail 에 원문)
  const forged = structuredClone(good);
  forged.data.user_card.push({ ...forged.data.user_card[0], card_id: "en:w:ghost:meaning_recall", state: "review", reps: 3 });
  forged.sha256 = hashData(forged.data);
  assert.throws(() => importBackup(d, JSON.stringify(forged)), (e: Error & { detail?: string }) =>
    /맞지 않아 가져올 수 없어요\(카드 1장\)/.test(e.message) && !/en:w:/.test(e.message) && /기록 없는 학습 상태/.test(e.detail ?? ""));
  assert.equal(exportBackup(d, "b").sha256, snapshot);
});

test("가져오기 중간에 실패하면 ROLLBACK 되어 기존 데이터가 그대로다", () => {
  const { d } = seededDb();
  const good = exportBackup(d, "b");
  const snapshot = good.sha256;
  const dup = structuredClone(good);
  // 재생에는 영향 없는(진단·Hard) 로그를 기존 id 로 추가 → 재생 대조는 통과하고 INSERT 에서 실패
  dup.data.review_log.push({ ...dup.data.review_log[0], source: "diagnosis", rating: 2, reviewed_at: "2030-01-01T00:00:00.000Z" });
  dup.sha256 = hashData(dup.data);
  assert.throws(() => importBackup(d, JSON.stringify(dup)));
  assert.equal(exportBackup(d, "b").sha256, snapshot);
  assert.throws(() => d.run("DELETE FROM review_log"), /append-only/, "실패 뒤에도 트리거 유지");
});

test("first_launch_at 은 한 번만 쓰이고 백업에 실려 가져오기로 복원된다", () => {
  const { d, u } = seededDb();
  u.ensureFirstLaunchAt("2026-12-05T01:02:03.000Z");
  u.ensureFirstLaunchAt("2027-01-01T00:00:00.000Z");
  assert.equal(u.getSetting("first_launch_at"), "2026-12-05T01:02:03.000Z", "이미 있으면 덮어쓰지 않는다");
  const backup = exportBackup(d, "bundle-1");
  assert.ok(backup.data.setting.some((s) => s.key === "first_launch_at"), "백업에 실린다");
  const text = JSON.stringify(backup);

  d.run("DELETE FROM setting WHERE key = 'first_launch_at'");
  assert.equal(u.getSetting("first_launch_at"), undefined);
  importBackup(d, text);
  assert.equal(u.getSetting("first_launch_at"), "2026-12-05T01:02:03.000Z");
});

test("숲에서 고리만 바꾼 카드(chosen_hook_id)는 내보내기 → 가져오기 뒤에도 유지된다", () => {
  const { d, u } = seededDb();
  u.upsertUserCard({ ...u.getUserCard("en:w:word3:meaning_recall")!, card_id: "en:w:word3:example_cloze", state: "new", reps: 0, lapses: 0, due: null, last_review: null, box: 1 });
  u.setChosenHookForNote("en:w:word3", "en:w:word3#h9");
  assert.equal(u.getUserCard("en:w:word3:meaning_recall")!.chosen_hook_id, "en:w:word3#h9");
  assert.equal(u.getUserCard("en:w:word3:example_cloze")!.chosen_hook_id, "en:w:word3#h9", "같은 단어의 다른 카드도 바뀐다");
  assert.notEqual(u.getUserCard("en:w:word30:meaning_recall")!.chosen_hook_id, "en:w:word3#h9", "다른 단어는 그대로");
  const text = JSON.stringify(exportBackup(d, "b"));
  wipeUserData(d);
  importBackup(d, text);
  assert.equal(u.getUserCard("en:w:word3:meaning_recall")!.chosen_hook_id, "en:w:word3#h9");
  assert.equal(u.getUserCard("en:w:word3:example_cloze")!.chosen_hook_id, "en:w:word3#h9");
});

test("카드 상태 숫자만 어긋난 백업은 기록 재생값으로 맞춰 가져온다(recalculated)", () => {
  const { d, u } = seededDb();
  const good = exportBackup(d, "b");
  const forged = structuredClone(good);
  forged.data.user_card[1].reps += 5;
  forged.data.user_card[2].stability += 1;
  forged.sha256 = hashData(forged.data);
  const info = importBackup(d, JSON.stringify(forged));
  assert.equal(info.recalculated, 2);
  const after = exportBackup(d, "b");
  assert.deepEqual(after.data.user_card, good.data.user_card, "카드 상태가 기록 재생값(원래 값)과 같아진다");
  assert.equal(u.getSetting("new_per_day"), "15");
  assert.equal(importBackup(d, JSON.stringify(good)).recalculated, 0);
});

test("가져오기 → 되돌리기: 기록 해시가 가져오기 전과 같고, 보관본은 백업에 실리지 않는다", () => {
  const { d, u } = seededDb();
  const mine = exportBackup(d, "b");
  const other = structuredClone(mine);
  other.data.user_card = other.data.user_card.slice(0, 10);
  other.data.review_log = other.data.review_log.filter((l) => other.data.user_card.some((c) => c.card_id === l.card_id));
  other.data.setting = other.data.setting.filter((x) => x.key !== "new_per_day");
  other.sha256 = hashData(other.data);

  assert.equal(preImportAt(d), null);
  importBackup(d, JSON.stringify(other));
  assert.equal(u.listUserCards().length, 10);
  assert.ok(preImportAt(d), "보관 시각이 있다");
  const during = exportBackup(d, "b");
  assert.ok(!during.data.setting.some((x) => x.key === PRE_IMPORT_KEY), "보관본은 백업에 없다");

  restorePreImport(d);
  assert.equal(exportBackup(d, "b").sha256, mine.sha256);
  assert.equal(preImportAt(d), null, "되돌린 뒤 보관본은 지워진다");
  assert.throws(() => restorePreImport(d), /되돌릴 기록이 없어요/);
  assert.equal(u.getSetting("content_bundle_version"), "abc");
});

test("마지막 내보내기 시각·풀던 진단은 백업에 실리지 않고 가져오기로 지워지지도 않는다", () => {
  const { d, u } = seededDb();
  u.setSetting("last_backup_at", "2026-12-01T00:00:00.000Z");
  u.setSetting("diag_progress", "{}");
  const file = exportBackup(d, "b");
  assert.ok(!file.data.setting.some((x) => x.key === "last_backup_at" || x.key === "diag_progress"));
  importBackup(d, JSON.stringify(file));
  assert.equal(u.getSetting("last_backup_at"), "2026-12-01T00:00:00.000Z");
  assert.equal(u.getSetting("diag_progress"), "{}");
});

test("보관 시각 뒤에 쌓인 학습 기록 수를 센다", () => {
  const { d, u } = seededDb();
  assert.equal(logsSincePreImport(d), 0, "보관본이 없으면 0");
  importBackup(d, JSON.stringify(exportBackup(d, "b")));
  assert.equal(logsSincePreImport(d), 0, "보관 뒤 기록이 없으면 0");
  const base = u.listAllReviewLog()[0];
  u.appendReviewLog({ ...base, id: "after-1", reviewed_at: "2999-01-01T00:00:00.000Z" });
  u.appendReviewLog({ ...base, id: "after-2", reviewed_at: "2999-01-02T00:00:00.000Z" });
  assert.equal(logsSincePreImport(d), 2);
});

test("가져오기가 실패하면 되돌리기 보관본도 생기지 않는다", () => {
  const { d } = seededDb();
  const good = exportBackup(d, "b");
  const dup = structuredClone(good);
  dup.data.review_log.push({ ...dup.data.review_log[0], source: "diagnosis", rating: 2, reviewed_at: "2030-01-01T00:00:00.000Z" });
  dup.sha256 = hashData(dup.data);
  assert.throws(() => importBackup(d, JSON.stringify(dup)));
  assert.equal(preImportAt(d), null);
});

// ── 보스전 개편 B-5·B-10: 보스전 쓰기와 기록 재생·백업(§4.5) ──
const kst = (x: string) => new Date(`${x}+09:00`);
let uid = 0;
const nextId = () => `10000000-0000-4000-8000-${String(uid++).padStart(12, "0")}`;

function bossDb(ids: string[], at: Date) {
  const d = nodeDriver(new DatabaseSync(":memory:"));
  migrateUserDb(d);
  const u = userRepo(d);
  const weekId = bossWeekIdAt(at);
  u.insertBossBattle({ week_id: weekId, card_ids_json: JSON.stringify(ids), hp: ids.length, result: null, completed_at: null });
  return { d, u, weekId };
}

/** 학습 평가 한 건을 화면과 같은 방식(카드 행 읽기 → 전이 → 쓰기)으로 저장. */
function studyAnswer(d: ReturnType<typeof nodeDriver>, id: string, rating: RatingValue, at: Date) {
  const u = userRepo(d);
  const prev = (u.getUserCard(id) as unknown as EngineCard | undefined) ?? newUserCard(id);
  const { state, log } = applyReview(prev, { card_id: id, hook_id: "h1", layer: "meaning", rating, hints_used: 0, response_ms: 3000, source: "study" },
    { now: () => at, uuid: nextId });
  u.upsertUserCard({ ...state, updated_at: state.updated_at ?? at.toISOString() });
  u.appendReviewLog(log as ReviewLog);
}

const roundTrip = (d: ReturnType<typeof nodeDriver>) => {
  const text = JSON.stringify(exportBackup(d, "b"));
  wipeUserData(d);
  return importBackup(d, text).recalculated;
};

test("보스전 쓰기: 정답이면 카드 행을 쓰지 않고 기록만, 오답이면 복습 날짜만 다음 학습일 시작", () => {
  const ids = ["en:w:a:meaning_recall", "en:w:b:meaning_recall", "en:w:c:meaning_recall", "en:w:d:meaning_recall", "en:w:e:meaning_recall"];
  const at = kst("2026-12-09T20:00:00");
  const { d, u, weekId } = bossDb(ids, at);
  for (const id of ids) { studyAnswer(d, id, Rating.Good, kst("2026-12-07T20:00:00")); studyAnswer(d, id, Rating.Good, kst("2026-12-08T20:00:00")); }
  const before = { ...u.getUserCard(ids[0])! };
  const r1 = saveBossAnswer(d, { weekId, cardIds: ids, cardId: ids[0], correct: true, responseMs: 900 }, { now: () => at, uuid: nextId });
  assert.ok(r1.saved && !r1.cardWritten);
  assert.deepEqual({ ...u.getUserCard(ids[0])! }, before, "정답: 카드 행 그대로(updated_at 포함)");
  const b = { ...u.getUserCard(ids[1])! };
  const r2 = saveBossAnswer(d, { weekId, cardIds: ids, cardId: ids[1], correct: false, responseMs: 900 }, { now: () => at, uuid: nextId });
  assert.ok(r2.saved && r2.cardWritten);
  const after = { ...u.getUserCard(ids[1])! };
  assert.equal(after.due, new Date(studyDayStartMs(studyDay(at.getTime()) + 1)).toISOString());
  for (const k of ["state", "stability", "difficulty", "reps", "lapses", "last_review", "box", "chosen_hook_id"] as const) assert.equal(after[k], b[k], k);
  const logs = u.listAllReviewLog().filter((l) => l.source === "boss");
  assert.deepEqual(logs.map((l) => ({ ...l, id: "", response_ms: 0, elapsed_days: 0 })), [
    { id: "", card_id: ids[0], hook_id: null, layer: "choice", rating: 3, hints_used: 0, response_ms: 0, elapsed_days: 0, source: "boss", reviewed_at: at.toISOString() },
    { id: "", card_id: ids[1], hook_id: null, layer: "choice", rating: 1, hints_used: 0, response_ms: 0, elapsed_days: 0, source: "boss", reviewed_at: at.toISOString() },
  ]);
  assert.deepEqual({ ...u.getBossBattle(weekId)! }, { week_id: weekId, card_ids_json: JSON.stringify(ids), hp: 3, result: null, completed_at: null }, "체력 사본 = 남은 카드");
  assert.deepEqual(replayMismatches(readBackupData(d)), []);
});

test("§4.6 답 시각의 주가 판의 주와 다르면 저장하지 않는다(03:58 시작 판의 04:00 답)", () => {
  const ids = ["en:w:a:meaning_recall"];
  const start = kst("2026-12-14T03:58:00"); // 월요일 새벽 = 지난주(일요일 학습일)
  const { d, u, weekId } = bossDb(ids, start);
  studyAnswer(d, ids[0], Rating.Good, kst("2026-12-12T20:00:00"));
  assert.equal(weekId, "2026-W50");
  assert.ok(saveBossAnswer(d, { weekId, cardIds: ids, cardId: ids[0], correct: true, responseMs: 1 }, { now: () => kst("2026-12-14T03:59:59"), uuid: nextId }).saved);
  const r = saveBossAnswer(d, { weekId, cardIds: ids, cardId: ids[0], correct: false, responseMs: 1 }, { now: () => kst("2026-12-14T04:00:00"), uuid: nextId });
  assert.deepEqual(r, { saved: false, reason: "week_changed" });
  assert.equal(u.listAllReviewLog().filter((l) => l.source === "boss").length, 1);
});

test("§4.5 학습 → 보스 오답 → 학습 → 보스 정답 → 재도전: 대조 어긋남 0, 내보내기 → 가져오기 다시 맞춘 카드 0", () => {
  const ids = ["a", "b", "c", "d", "e"].map((w) => `en:w:${w}:meaning_recall`);
  const mon = kst("2026-12-07T20:00:00");
  const { d, u, weekId } = bossDb(ids, mon);
  for (const id of ids) studyAnswer(d, id, Rating.Good, kst("2026-12-05T20:00:00"));
  for (const id of ids) studyAnswer(d, id, Rating.Good, kst("2026-12-06T20:00:00"));
  const play = (at: Date, correct: (i: number) => boolean) => ids.forEach((id, i) =>
    assert.ok(saveBossAnswer(d, { weekId, cardIds: ids, cardId: id, correct: correct(i), responseMs: 1 }, { now: () => new Date(at.getTime() + i * 60_000), uuid: nextId }).saved));
  play(mon, (i) => i < 2); // 1판 패(2/5)
  for (const id of ids) studyAnswer(d, id, Rating.Hard, kst("2026-12-08T08:00:00"));
  assert.deepEqual(replayMismatches(readBackupData(d)), []);
  play(kst("2026-12-08T20:00:00"), (i) => i < 1); // 2판 패(1/5) — 화요일 재도전
  play(kst("2026-12-09T20:00:00"), (i) => i < 4); // 3판 승(4/5)
  const st = loadBossState(d, weekId, ids, kst("2026-12-09T21:00:00"));
  assert.deepEqual(st.rounds.map((r) => [r.no, r.correct, r.won]), [[1, 2, false], [2, 1, false], [3, 4, true]]);
  assert.equal(st.won, true);
  assert.equal(u.getBossBattle(weekId)!.result, "win");
  assert.deepEqual(replayMismatches(readBackupData(d)), []);
  assert.equal(roundTrip(d), 0);
  assert.equal(u.getBossBattle(weekId)!.result, "win", "가져온 뒤에도 승리 그대로");
});

test("§4.5 보스전을 연 뒤 학습에서 답한 카드를 보스전에서 틀려도 어긋남 0(카드 행을 트랜잭션 안에서 다시 읽는다)", () => {
  const ids = ["a", "b", "c", "d", "e"].map((w) => `en:w:${w}:meaning_recall`);
  const at = kst("2026-12-09T20:00:00");
  const { d, u, weekId } = bossDb(ids, at);
  for (const id of ids) { studyAnswer(d, id, Rating.Good, kst("2026-12-07T20:00:00")); studyAnswer(d, id, Rating.Good, kst("2026-12-08T20:00:00")); }
  const opened = u.listUserCards().map((c) => ({ ...c })); // 보스전 화면을 연 때의 카드 상태
  studyAnswer(d, ids[0], Rating.Again, kst("2026-12-09T20:05:00")); // 학습 화면에서 같은 카드에 답함
  assert.notDeepEqual({ ...u.getUserCard(ids[0])! }, opened.find((c) => c.card_id === ids[0]));
  assert.ok(saveBossAnswer(d, { weekId, cardIds: ids, cardId: ids[0], correct: false, responseMs: 1 }, { now: () => kst("2026-12-09T20:10:00"), uuid: nextId }).saved);
  assert.deepEqual(replayMismatches(readBackupData(d)), []);
  assert.equal(roundTrip(d), 0);
});

test("§4.5 표식 없는 옛 보스전 기록이 든 백업 가져오기: 다시 맞춘 카드 0", () => {
  // 옛 형식: source 'boss' + layer 'meaning', 옛 규칙(학습 평가와 같이 간격을 바꿈)으로 계산한 카드 상태
  const d = nodeDriver(new DatabaseSync(":memory:"));
  migrateUserDb(d);
  const u = userRepo(d);
  const T0 = Date.UTC(2026, 9, 5, 9);
  for (let c = 0; c < 12; c++) {
    const id = `en:w:old${c}:meaning_recall`;
    let st = newUserCard(id);
    for (let r = 0; r < 5; r++) {
      const at = T0 + (r * 2 + (c % 2)) * 86_400_000 + c * 1000;
      const source = r % 2 === 1 ? "boss" : "study";
      const rating = [3, 1, 2, 3, 4][(c + r) % 5] as RatingValue;
      const { state, log } = applyReview(st, { card_id: id, hook_id: source === "boss" ? `en:w:old${c}#h1` : null, layer: "meaning", rating, hints_used: 0, response_ms: 2000, source },
        { now: () => new Date(at), uuid: nextId });
      u.appendReviewLog(log as ReviewLog);
      st = state;
    }
    u.upsertUserCard({ ...st, updated_at: st.updated_at ?? new Date(T0).toISOString() });
  }
  u.insertBossBattle({ week_id: "2026-W41", card_ids_json: JSON.stringify(["en:w:old0:meaning_recall"]), hp: 0, result: "win", completed_at: new Date(T0).toISOString() });
  const file = exportBackup(d, "old");
  assert.ok(file.data.review_log.some((l) => l.source === "boss" && l.layer === "meaning"), "옛 보스전 기록이 들어 있다");
  assert.ok(!file.data.review_log.some((l) => l.layer === "choice"));
  wipeUserData(d);
  const info = importBackup(d, JSON.stringify(file));
  assert.equal(info.recalculated, 0);
  assert.deepEqual(exportBackup(d, "old").data, file.data);
});
