/// <reference types="node" />
// node --test (tsx): 내보내기 → 사용자 데이터 삭제 → 가져오기 후 user_card·review_log 행 수와 내용 해시가 같다(W10 종료 조건).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { nodeDriver, migrateUserDb, userRepo, type ReviewLog } from "../db";
import { applyReview, newUserCard, Rating, type RatingValue } from "../engine";
import { exportBackup, hashData, importBackup, parseBackup, wipeUserData } from "./backup";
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

  // 해시를 맞춰도 user_card 가 로그 재생과 다르면 거부(가져오기 전 대조)
  const forged = structuredClone(good);
  forged.data.user_card[1].reps += 5;
  forged.sha256 = hashData(forged.data);
  assert.throws(() => importBackup(d, JSON.stringify(forged)), /재생/);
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
