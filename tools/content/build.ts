// 콘텐츠 번들 빌더: 검증된 jsonl + word_stages.csv + techniques.json → content.db + manifest.json
// 사용법: npm run content:build [-- --out <dir>] [--sample 5 --seed 1]
// 결정적: db 안에 시각 없음(built_at 은 manifest 에만), 삽입 순서 고정, 임시 파일 지우고 새로 만든다.
//
// difficulty_b (진단 1모수 로지스틱의 난이도 초기값) = 단계 기본값 + 별 보정
//   단계 기본값: s0 -1.5 / s1 -0.5 / s2 +0.5 / s3 +1.5   (= -1.5 + 1.0 × stage)
//   별 보정   : (2 - stars) × 0.25   (★3 = -0.25 쉬움, ★1 = +0.25 어려움)
//   범위 -1.75 ~ +1.75. W7 진단 시뮬레이션 뒤 조정 가능.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, loadStages, loadTechniques, loadFrontBlock, stageKey, readJsonl } from "./lib.ts";
import { validateFiles } from "./validate.ts";
import { assembleFront } from "./front.ts";
import { ipaOf, loadCmudict } from "./ipa.ts";

export const SCHEMA_VERSION = 5;
const DECKS = [
  { id: "en:s0", name: "기초 점검" }, { id: "en:s1", name: "고1 필수" },
  { id: "en:s2", name: "고2 핵심" }, { id: "en:s3", name: "고3·수능 실전" },
];
// 템플릿 → 층, 열리는 상자
const TEMPLATES = [
  { name: "meaning_recall", layer: "meaning", unlock: 1 },
  { name: "example_cloze", layer: "example", unlock: 2 },
  { name: "nuance_choice", layer: "nuance", unlock: 3 },
];

const SCHEMA_SQL = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE subject (id TEXT PRIMARY KEY, name TEXT NOT NULL, access TEXT NOT NULL, palace_theme TEXT NOT NULL);
CREATE TABLE deck (id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subject(id), name TEXT NOT NULL, sort INTEGER NOT NULL, zone_id TEXT NOT NULL);
CREATE TABLE technique (id TEXT PRIMARY KEY, name_ko TEXT NOT NULL, description TEXT NOT NULL);
CREATE TABLE note (id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subject(id), deck_id TEXT NOT NULL REFERENCES deck(id),
  type TEXT NOT NULL, sort_key INTEGER NOT NULL, freq_star INTEGER NOT NULL, difficulty_b REAL NOT NULL, family_head TEXT, fields_json TEXT NOT NULL);
CREATE TABLE hook (id TEXT PRIMARY KEY, note_id TEXT NOT NULL REFERENCES note(id), technique_id TEXT NOT NULL REFERENCES technique(id),
  text TEXT NOT NULL, etymology TEXT NOT NULL, status TEXT NOT NULL, sort INTEGER NOT NULL);
CREATE TABLE card (id TEXT PRIMARY KEY, note_id TEXT NOT NULL REFERENCES note(id), template TEXT NOT NULL, layer TEXT NOT NULL, unlock_box INTEGER NOT NULL);
CREATE TABLE diag_item (note_id TEXT PRIMARY KEY REFERENCES note(id), choices_json TEXT NOT NULL);
CREATE TABLE palace (id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subject(id), loci_json TEXT NOT NULL);
CREATE INDEX idx_note_deck ON note(deck_id, sort_key);
CREATE INDEX idx_hook_note ON hook(note_id);
CREATE INDEX idx_card_note ON card(note_id);
`;

const sha256 = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
// 문자열 → 결정적 정수 (정렬·정답 위치용)
const h32 = (s: string) => createHash("sha256").update(s).digest().readUInt32BE(0);

export const difficultyB = (stage: number, stars: number) => -1.5 + stage + (2 - stars) * 0.25;

export function inputFiles(): string[] {
  const files = [resolve(ROOT, "content/english/p1/cards.jsonl")];
  const p2 = resolve(ROOT, "content/english/p2/validated");
  if (existsSync(p2)) files.push(...readdirSync(p2).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join(p2, f)));
  return files;
}

interface N {
  card: any; stage: number; stars: number; examCount: number; head: string; sortKey: number;
}

export function buildBundle(outDir: string, files = inputFiles()) {
  // 1. 검증 통과분만 쓴다 — 하나라도 실패면 중단
  const v = validateFiles(files);
  if (v.failures.length) {
    for (const f of v.failures) console.error(`${f.file}:${f.line} ${f.word} ${f.rule} ${f.message}`);
    throw new Error(`검증 실패 ${v.failures.length}건 — 빌드 중단`);
  }
  const stages = loadStages();
  const techniques = loadTechniques();

  // 2. 노트 목록 + 정렬(단계 → ★ 내림차순 → 기출 횟수 내림차순 → id)
  const notes: N[] = [];
  for (const file of files) {
    for (const { text } of readJsonl(file)) {
      const card = JSON.parse(text);
      const row = stages.get(card.word) ?? stages.get(stageKey(card.word))!;
      notes.push({ card, stage: row.stage, stars: row.stars, examCount: row.exam_count, head: row.family_head, sortKey: 0 });
    }
  }
  notes.sort((a, b) => a.stage - b.stage || b.stars - a.stars || b.examCount - a.examCount || (a.card.id < b.card.id ? -1 : 1));
  notes.forEach((n, i) => (n.sortKey = i + 1));

  const counts = { notes: notes.length, hooks: 0, cards: 0, diag_items: notes.length };
  const frontBlock = loadFrontBlock();
  const cardWords = new Set(notes.map((n) => n.card.word));
  for (const w of frontBlock.words) if (!cardWords.has(w)) console.warn(`경고: front_scene_block.csv 의 '${w}' 는 카드에 없음`);
  // 발음기호: CMU 사전(미국 발음)에서 표제어마다. 사전에 없는 표제어는 ipa 칸을 싣지 않는다.
  const cmu = loadCmudict();
  const ipas = new Map<string, string>();
  let ipaMissing = 0;
  for (const n of notes) {
    const ipa = ipaOf(cmu, n.card.word);
    if (ipa) ipas.set(n.card.id, ipa); else ipaMissing++;
  }
  const bundleVersion = sha256(files.map((f) => readFileSync(f, "utf8")).join("\0")
    + readFileSync(resolve(ROOT, "data/vocab/word_stages.csv"), "utf8")
    + "\0" + frontBlock.raw + "\0" + JSON.stringify([...ipas])).slice(0, 12);

  mkdirSync(outDir, { recursive: true });
  const dbPath = join(outDir, "content.db");
  for (const s of ["", "-journal", "-wal", "-shm"]) rmSync(dbPath + s, { force: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode=DELETE; PRAGMA foreign_keys=ON;");
  db.exec(SCHEMA_SQL);
  db.exec("BEGIN");

  db.prepare("INSERT INTO subject VALUES (?,?,?,?)").run("en", "영어", "free", "memory_palace");
  const insDeck = db.prepare("INSERT INTO deck VALUES (?,?,?,?,?)");
  DECKS.forEach((d, i) => insDeck.run(d.id, "en", d.name, i, `en:z${i}`));
  const insTech = db.prepare("INSERT INTO technique VALUES (?,?,?)");
  for (const t of techniques) insTech.run(t.id, t.name_ko, t.principle);

  const insNote = db.prepare("INSERT INTO note VALUES (?,?,?,?,?,?,?,?,?)");
  const insHook = db.prepare("INSERT INTO hook VALUES (?,?,?,?,?,?,?)");
  const insCard = db.prepare("INSERT INTO card VALUES (?,?,?,?,?)");
  const frontStats = { scene_null: 0, scene_null_read: 0, hint1_blank_read: 0, hints_len: [0, 0, 0, 0], hints_dropped: 0, hints_dropped_cards: 0, hint1_blank: 0, hints_empty: 0 };
  for (const n of notes) {
    const c = n.card;
    const front = assembleFront(c);
    // 사람이 읽어서 거른 표제어(목록)는 글자 규칙을 통과했어도 장면을 뺀다
    if (front.scene !== null && frontBlock.scene.has(c.word)) { front.scene = null; frontStats.scene_null_read++; }
    if (front.scene === null) frontStats.scene_null++;
    frontStats.hints_len[front.hints.length]!++;
    frontStats.hints_dropped += front.droppedHints.length;
    if (front.droppedHints.length) frontStats.hints_dropped_cards++;
    if (front.hints.length === 0) frontStats.hints_empty++;
    // 읽어서 거른 목록의 hint1 대상도 글자 규칙과 합집합으로 빈 글
    if (!front.hint1Leak.length && frontBlock.hint1.has(c.word)) frontStats.hint1_blank_read++;
    const hint1Blank = front.hint1Leak.length > 0 || frontBlock.hint1.has(c.word);
    if (hint1Blank) frontStats.hint1_blank++;
    // image_prompt·hooks·부가 키(model/batch/review)는 fields_json 에 넣지 않는다. scene 은 image_prompt 한 줄(뜻 낱말이 노출되면 null), hint1 이 노출되면 빈 글
    // intro_scene·intro_hint1 = 거르기 전 원본(소개 면은 뜻을 보여 주는 면이라 거르지 않는다, F-12)
    const fields = {
      word: c.word, pos: c.pos, meanings: c.meanings, target_type: c.target_type, hint1: hint1Blank ? "" : c.hint1, hint2: c.hint2,
      examples: c.examples, collocations: c.collocations, nuance: c.nuance, derived: c.derived,
      scene: front.scene, hints: front.hints, antonyms: c.antonyms ?? [],
      intro_scene: front.rawScene, intro_hint1: c.hint1,
      ...(c.roots ? { roots: c.roots } : {}),
      ...(ipas.has(c.id) ? { ipa: ipas.get(c.id) } : {}),
    };
    insNote.run(c.id, "en", `en:s${n.stage}`, "word", n.sortKey, n.stars, difficultyB(n.stage, n.stars),
      n.head === "" ? null : n.head, JSON.stringify(fields));
    c.hooks.forEach((h, i) => { insHook.run(h.id, c.id, h.technique, h.text, h.etymology, "active", i); counts.hooks++; });
    for (const t of TEMPLATES) {
      if (t.name === "nuance_choice" && !c.nuance) continue;
      insCard.run(`${c.id}:${t.name}`, c.id, t.name, t.layer, t.unlock); counts.cards++;
    }
  }

  // 진단 문항: 같은 품사·단계 → 같은 단계 → 전체 순으로 후보를 모아, 해시순으로 오답 3개
  const insDiag = db.prepare("INSERT INTO diag_item VALUES (?,?)");
  for (const n of notes) {
    const answer: string = n.card.meanings[0];
    const own = new Set<string>(n.card.meanings);
    const pools = [
      notes.filter((m) => m !== n && m.card.pos === n.card.pos && m.stage === n.stage),
      notes.filter((m) => m !== n && m.stage === n.stage),
      notes.filter((m) => m !== n),
    ];
    const picked: string[] = [];
    for (const pool of pools) {
      const ordered = pool.map((m) => ({ m, k: h32(n.card.id + "|" + m.card.id) })).sort((a, b) => a.k - b.k || (a.m.card.id < b.m.card.id ? -1 : 1));
      for (const { m } of ordered) {
        const cand: string = m.card.meanings[0];
        if (!own.has(cand) && !picked.includes(cand)) picked.push(cand);
        if (picked.length === 3) break;
      }
      if (picked.length === 3) break;
    }
    const pos = h32(n.card.id) % (picked.length + 1);
    const choices = [...picked.slice(0, pos), answer, ...picked.slice(pos)];
    insDiag.run(n.card.id, JSON.stringify({ choices, answer_index: pos }));
  }

  // 궁전(최소): 구역 = 덱, 자리 = 노트 순번(sort_key 순)
  const zones = DECKS.map((d, i) => ({
    zone_id: `en:z${i}`, deck_id: d.id,
    note_ids: notes.filter((n) => n.stage === i).map((n) => n.card.id),
  }));
  db.prepare("INSERT INTO palace VALUES (?,?,?)").run("en:palace", "en", JSON.stringify({ zones }));

  const insMeta = db.prepare("INSERT INTO meta VALUES (?,?)");
  insMeta.run("bundle_version", bundleVersion);
  insMeta.run("schema_version", String(SCHEMA_VERSION));
  insMeta.run("counts", JSON.stringify(counts));
  insMeta.run("front_stats", JSON.stringify(frontStats));
  insMeta.run("difficulty_formula", "b = -1.5 + stage + (2 - stars) * 0.25");
  db.exec("COMMIT");
  db.close();

  // 3. manifest (built_at 은 여기만 — db 해시와 무관)
  const dbBytes = readFileSync(dbPath);
  const manifest = {
    bundle_version: bundleVersion,
    schema_version: SCHEMA_VERSION,
    built_at: process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString() : new Date().toISOString(),
    counts,
    front_stats: frontStats,
    db: { file: "content.db", bytes: dbBytes.length, sha256: sha256(dbBytes) },
  };
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return { manifest, dbPath, notes, ipaMissing };
}

// 시드 고정 난수 (mulberry32)
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 무작위 노트 n개를 db 행과 jsonl 원본으로 나란히 출력(메인 대조용)
function printSample(dbPath: string, notes: N[], n: number, seed: number) {
  const r = rng(seed);
  const pool = [...notes];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  for (let i = 0; i < n && pool.length; i++) {
    const c = pool.splice(Math.floor(r() * pool.length), 1)[0]!.card;
    console.log(`\n===== ${c.id} =====`);
    console.log("--- jsonl 원본 ---\n" + JSON.stringify(c, null, 1));
    console.log("--- note ---", db.prepare("SELECT * FROM note WHERE id=?").get(c.id));
    console.log("--- hook ---", db.prepare("SELECT * FROM hook WHERE note_id=? ORDER BY sort, id").all(c.id));
    console.log("--- card ---", db.prepare("SELECT * FROM card WHERE note_id=? ORDER BY id").all(c.id));
    console.log("--- diag_item ---", db.prepare("SELECT * FROM diag_item WHERE note_id=?").get(c.id));
  }
  db.close();
}

function main() {
  const args = process.argv.slice(2);
  const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
  const out = resolve(opt("--out") ?? join(ROOT, "app/assets/content"));
  console.log("발음기호: CMU 발음 사전 기준(미국 발음), 강세 표시 없는 단순 변환");
  const { manifest, dbPath, notes, ipaMissing } = buildBundle(out);
  console.log(JSON.stringify(manifest, null, 2));
  const fs = manifest.front_stats;
  console.log(`hints 길이 0/1/2/3 = ${fs.hints_len.join("/")}`);
  console.log(`앞면 뜻 노출: 장면 뺌 ${fs.scene_null}장 (글자 규칙 ${fs.scene_null - fs.scene_null_read}장 + 읽어서 거름 ${fs.scene_null_read}장) / 힌트 단계 뺌 ${fs.hints_dropped}개(카드 ${fs.hints_dropped_cards}장) / 실마리 비움 ${fs.hint1_blank}장 (글자 규칙 ${fs.hint1_blank - fs.hint1_blank_read}장 + 읽어서 거름 ${fs.hint1_blank_read}장) (전체 ${manifest.counts.notes}장)`);
  console.log(`발음기호: 사전에 없는 표제어 ${ipaMissing}개 (전체 ${manifest.counts.notes}개)`);
  console.log(`힌트가 전부 빠진 카드(hints 빈 배열): ${fs.hints_empty}장`);
  if (opt("--sample")) printSample(dbPath, notes, Number(opt("--sample")), Number(opt("--seed") ?? 1));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
