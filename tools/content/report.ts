// 효과 측정 리포트(CLI): 앱에서 내보낸 백업 JSON + content.db → 기법별·고리별 유지율, 저성과 카드 표, 재생성 대상 CSV.
// 사용법: tsx tools/content/report.ts <backup.json> [--db app/assets/content/content.db] [--out regen-targets.csv]
//         [--min-again 3] [--below 0.6] [--min-reviews 3]
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { parseBackup } from "../../app/src/backup/backup.ts";
import { buildReport, pct, type Report } from "../../app/src/engine/report.ts";
import { ROOT } from "./lib.ts";

export function reportFromFiles(backupPath: string, dbPath: string, opts: { minAgain?: number; retentionBelow?: number; minReviews?: number } = {}) {
  const file = parseBackup(readFileSync(backupPath, "utf8")); // 스키마·해시 검증
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = <T>(sql: string) => db.prepare(sql).all() as unknown as T[];
    const hookTech = new Map(rows<{ id: string; technique_id: string }>("SELECT id, technique_id FROM hook").map((h) => [h.id, h.technique_id]));
    const cardNote = new Map(rows<{ id: string; note_id: string }>("SELECT id, note_id FROM card").map((c) => [c.id, c.note_id]));
    const noteWord = new Map(rows<{ id: string; fields_json: string }>("SELECT id, fields_json FROM note")
      .map((n) => [n.id, String((JSON.parse(n.fields_json) as { word?: string }).word ?? "")]));
    const techName = new Map(rows<{ id: string; name_ko: string }>("SELECT id, name_ko FROM technique").map((t) => [t.id, t.name_ko]));
    const log = [...file.data.review_log].sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at) || a.id.localeCompare(b.id));
    return { report: buildReport({ log, hookTech, cardNote, noteWord }, opts), techName, logs: log.length };
  } finally { db.close(); }
}

export function formatReport(r: Report, techName: Map<string, string>, logs: number): string {
  const out: string[] = [`리뷰 기록 ${logs}건`, "", "[기법별 유지율] (간격 ≥1일 복습 중 Good 이상)"];
  for (const t of r.byTechnique) out.push(`  ${(techName.get(t.key) ?? t.key).padEnd(12)} ${pct(t.retention).padStart(7)}  (${t.good}/${t.reviews})`);
  out.push("", "[고리별 유지율]");
  for (const t of r.byHook) out.push(`  ${t.key.padEnd(32)} ${pct(t.retention).padStart(7)}  (${t.good}/${t.reviews})`);
  out.push("", `[저성과 카드 ${r.lowCards.length}장]`);
  for (const c of r.lowCards) out.push(`  ${(c.word || c.note_id).padEnd(16)} 몰랐다 ${c.again_count} · 복습 ${c.reviews} · ${pct(c.retention)} · ${c.technique || "-"}  ${c.reason}`);
  return out.join("\n");
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const argv = process.argv.slice(2);
  const backup = argv.find((a, i) => !a.startsWith("--") && !argv[i - 1]?.startsWith("--"));
  if (!backup) { console.error("사용법: tsx tools/content/report.ts <backup.json> [--db content.db] [--out regen.csv]"); process.exit(2); }
  const num = (n: string) => { const v = arg(argv, n); return v === undefined ? undefined : Number(v); };
  const db = resolve(arg(argv, "--db") ?? resolve(ROOT, "app/assets/content/content.db"));
  const out = resolve(arg(argv, "--out") ?? "regen-targets.csv");
  try {
    const { report, techName, logs } = reportFromFiles(resolve(backup), db, { minAgain: num("--min-again"), retentionBelow: num("--below"), minReviews: num("--min-reviews") });
    console.log(formatReport(report, techName, logs));
    writeFileSync(out, report.csv, "utf8");
    console.log(`\nCSV ${report.lowCards.length}행 → ${out}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
