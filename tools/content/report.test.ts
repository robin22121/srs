// W11 완료 확인: 모의 백업(손으로 정한 로그) + 실제 빌드한 content.db → 리포트·CSV 가 손계산과 일치
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { buildBundle } from "./build.ts";
import { formatReport, reportFromFiles } from "./report.ts";
import { hashData } from "../../app/src/backup/backup.ts";

// 노트 A(기법 tA): 간격 1·2·3일에 몰랐다(1) 3번 + 4일에 Good(3) 1번 → 몰랐다 3, 복습 4, 유지율 1/4
// 노트 B(기법 tB ≠ tA): 간격 1·2·3일 모두 Good/Easy(3,4,3) → 3/3
// 기대: 기법 tA 1/4, tB 3/3 / 저성과 카드 = A 한 장 / CSV = "A,단어,hookA,tA,3,4,0.250"
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "srs-report-"));
  const { dbPath } = buildBundle(dir);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const hooks = db.prepare(
    `SELECT h.id hook, h.technique_id tech, h.note_id note, c.id card, n.fields_json f
     FROM hook h JOIN card c ON c.note_id = h.note_id AND c.template = 'meaning_recall' JOIN note n ON n.id = h.note_id
     GROUP BY h.note_id ORDER BY h.note_id`).all() as any[];
  db.close();
  const A = hooks[0];
  const B = hooks.find((h) => h.tech !== A.tech);
  const rows: any[] = [];
  let i = 0;
  const add = (x: any, rating: number, days: number) => rows.push({
    id: `log-${String(i++).padStart(4, "0")}`, card_id: x.card, hook_id: x.hook, layer: "meaning", rating, hints_used: 0,
    response_ms: 1000, elapsed_days: days, source: "study", reviewed_at: `2026-10-${String(10 + i).padStart(2, "0")}T09:00:00.000Z`,
  });
  [[1, 1], [1, 2], [1, 3], [3, 4]].forEach(([r, d]) => add(A, r!, d!));
  [[3, 1], [4, 2], [3, 3]].forEach(([r, d]) => add(B, r!, d!));
  const data = { user_card: [], review_log: rows, diagnosis: [], boss_battle: [], setting: [] };
  const backup = join(dir, "backup.json");
  writeFileSync(backup, JSON.stringify({
    app: "srs-memory-palace", schema_version: 1, exported_at: "2026-10-22T00:00:00.000Z", content_bundle_version: null,
    sha256: hashData(data as any), data,
  }));
  return { dir, dbPath, backup, A, B };
}

test("모의 백업 → 기법별 유지율·저성과 CSV 가 손계산과 일치", () => {
  const { dbPath, backup, A, B } = setup();
  const { report } = reportFromFiles(backup, dbPath);
  const t = Object.fromEntries(report.byTechnique.map((r) => [r.key, `${r.good}/${r.reviews}`]));
  assert.equal(t[A.tech], "1/4");
  assert.equal(t[B.tech], "3/3");
  assert.equal(report.lowCards.length, 1);
  const word = JSON.parse(A.f).word;
  assert.equal(report.csv, `note_id,word,chosen_hook_id,technique,again_count,reviews,retention\n${A.note},${word},${A.hook},${A.tech},3,4,0.250\n`);
  assert.match(formatReport(report, new Map(), 7), /저성과 카드 1장/);
});

test("CLI: 표를 출력하고 CSV 파일을 쓴다", () => {
  const { dir, dbPath, backup, A } = setup();
  const out = join(dir, "regen.csv");
  const stdout = execFileSync(process.execPath, ["--import", "tsx", "tools/content/report.ts", backup, "--db", dbPath, "--out", out], { encoding: "utf8" });
  assert.match(stdout, /기법별 유지율/);
  assert.match(stdout, /25\.0%\s+\(1\/4\)/);
  assert.match(readFileSync(out, "utf8"), new RegExp(`^note_id,.*\\n${A.note.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`));
});
