// W1(학습카드 재편): scene·hints 조립 규칙 + 700장 전수 뜻 노출 검사(D8)
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { leakedPhrases } from "../../app/src/content/schema.ts";
import { buildBundle, inputFiles } from "./build.ts";
import { assembleFront, forbiddenOf } from "./front.ts";
import { readJsonl } from "./lib.ts";

const base = () => ({
  word: "unique", meanings: ["유일한", "독특한"], hint1: "uni = 하나", hint2: "_ _ 한 사람",
  hooks: [
    { technique: "root_affix", image_prompt: "뿔 하나 달린 말이 서 있다" },
    { technique: "visualization", image_prompt: "눈 덮인 들판의 외딴 나무" },
  ],
  examples: [{ en: "A unique gift.", ko: "특별한 선물이다." }, { en: "Unique skill.", ko: "남다른 기술이다." }],
  nuance: { synonyms: ["unique", "distinctive", "singular"], text: "x" } as { synonyms: string[]; text: string } | null,
  antonyms: ["common"] as string[],
});

test("scene: visualization 고리 우선, 없으면 hooks[0]", () => {
  assert.equal(assembleFront(base()).scene, "눈 덮인 들판의 외딴 나무");
  const c = base(); c.hooks = [c.hooks[0]!, { technique: "keyword_sound", image_prompt: "소리 장면" }];
  assert.equal(assembleFront(c).scene, "뿔 하나 달린 말이 서 있다");
});

test("hints: blank → synonyms(표제어 제외) → antonyms 순서", () => {
  assert.deepEqual(assembleFront(base()).hints, [
    { kind: "blank", text: "_ _ 한 사람" },
    { kind: "synonyms", text: "distinctive, singular" },
    { kind: "antonyms", text: "common" },
  ]);
});

test("nuance null → synonyms 단계 없음, antonyms 빈 배열 → 단계 없음", () => {
  const c = base(); c.nuance = null; c.antonyms = [];
  assert.deepEqual(assembleFront(c).hints.map((h) => h.kind), ["blank"]);
});

test("표제어 빼면 유의어가 없을 때도 synonyms 단계 없음", () => {
  const c = base(); c.nuance = { synonyms: ["unique", "Unique"], text: "x" }; c.antonyms = [];
  assert.deepEqual(assembleFront(c).hints.map((h) => h.kind), ["blank"]);
});

test("뜻 노출: scene 은 ___ 로 가려 유지(긴 조각 먼저), hints 는 그 단계만 제외", () => {
  const c = base();
  c.meanings = ["둥지", "둥"];
  c.hooks[1]!.image_prompt = "나무 위 둥지에 새가 앉은 둥근 장면"; // meanings 노출
  c.antonyms = ["특별한 선물이다."]; // examples.ko 노출
  const f = assembleFront(c);
  assert.equal(f.scene, "나무 위 ___에 새가 앉은 ___근 장면");
  assert.equal(f.sceneMasked, true);
  assert.deepEqual(f.hints.map((h) => h.kind), ["blank", "synonyms"]);
  assert.deepEqual(f.droppedHints.map((d) => d.kind), ["antonyms"]);
});

test("가린 뒤에도 금지 문자열이 남으면 scene null", () => {
  const c = base();
  c.meanings = ["__"]; // 마스크 "___" 자체가 금지 조각을 포함하는 극단 경우
  c.hooks[1]!.image_prompt = "a__b";
  assert.equal(assembleFront(c).scene, null);
});

test("700장 전수: 앞면 문자열에 meanings·examples.ko 부분 문자열 없음", () => {
  const files = inputFiles();
  const cards = files.flatMap((f) => readJsonl(f).map((r) => JSON.parse(r.text)));
  assert.ok(cards.length >= 700, `카드 ${cards.length}장`);
  const bad: string[] = [];
  for (const c of cards) {
    const f = assembleFront(c);
    const forbidden = forbiddenOf(c);
    const front = [...(f.scene ? [f.scene] : []), c.hint1, ...f.hints.map((h) => h.text)];
    for (const t of front) {
      const l = leakedPhrases(t, forbidden);
      if (l.length) bad.push(`${c.id}: '${t}' ⊃ ${l.join(",")}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("번들 fields_json 에 scene·hints·antonyms, 통계 일치", () => {
  const { dbPath, manifest } = buildBundle(mkdtempSync(join(tmpdir(), "srs-front-")));
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare("SELECT fields_json j FROM note").all() as any[];
  const lens = [0, 0, 0, 0]; let nulls = 0;
  for (const r of rows) {
    const f = JSON.parse(r.j);
    assert.ok("scene" in f && Array.isArray(f.hints) && Array.isArray(f.antonyms));
    assert.ok(f.hints.length <= 3 && f.hints.length >= 0);
    lens[f.hints.length]!++;
    if (f.scene === null) nulls++;
  }
  assert.equal(manifest.front_stats.scene_null, nulls);
  assert.deepEqual(manifest.front_stats.hints_len, lens);
  assert.ok(manifest.front_stats.scene_masked > 0);
});
