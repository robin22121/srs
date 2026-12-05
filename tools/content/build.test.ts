// W2 완료 확인: 두 번 빌드 → sha256 동일, note·card 행 수 = 기대값, image_prompt 제외
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { buildBundle, inputFiles } from "./build.ts";
import { assembleFront } from "./front.ts";
import { loadFrontBlock, readJsonl } from "./lib.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "srs-build-"));

test("같은 입력 두 번 빌드 → sha256 동일", () => {
  const a = buildBundle(tmp()), b = buildBundle(tmp());
  assert.equal(a.manifest.db.sha256, b.manifest.db.sha256);
});

test("행 수 = 카드 수·템플릿 수, image_prompt 없음", () => {
  const cards = inputFiles().flatMap((f) => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)));
  const { dbPath, manifest } = buildBundle(tmp());
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const n = (sql: string) => (db.prepare(sql).get() as any).n as number;
  assert.equal(n("SELECT count(*) n FROM note"), cards.length);
  assert.equal(n("SELECT count(*) n FROM card"), cards.length * 2 + cards.filter((c) => c.nuance).length);
  assert.equal(n("SELECT count(*) n FROM hook"), cards.reduce((s, c) => s + c.hooks.length, 0));
  assert.equal(n("SELECT count(*) n FROM diag_item"), cards.length);
  assert.equal(n("SELECT count(*) n FROM note WHERE fields_json LIKE '%image_prompt%'"), 0);
  assert.equal(manifest.counts.cards, n("SELECT count(*) n FROM card"));
  for (const r of db.prepare("SELECT choices_json j FROM diag_item").all() as any[]) {
    const j = JSON.parse(r.j);
    assert.equal(j.choices.length, 4);
    assert.equal(new Set(j.choices).size, 4);
  }
});

test("읽어서 거른 목록: 목록의 표제어는 scene null, 나머지는 글자 규칙 결과 그대로", () => {
  const { scene: words, hint1 } = loadFrontBlock();
  assert.ok(words.has("committee") && words.has("pork") && hint1.has("bin"));
  const cards = inputFiles().flatMap((f) => readJsonl(f).map((r) => JSON.parse(r.text)));
  const { dbPath, manifest } = buildBundle(tmp());
  const db = new DatabaseSync(dbPath, { readOnly: true });
  let read = 0;
  for (const c of cards) {
    const f = JSON.parse((db.prepare("SELECT fields_json j FROM note WHERE id=?").get(c.id) as any).j);
    if (words.has(c.word)) {
      assert.equal(f.scene, null, c.word);
      if (assembleFront(c).scene !== null) read++;
    } else assert.equal(f.scene, assembleFront(c).scene, c.word);
    if (hint1.has(c.word)) assert.equal(f.hint1, "", c.word);
    else assert.equal(f.hint1, assembleFront(c).hint1Leak.length ? "" : c.hint1, c.word);
  }
  assert.equal(manifest.front_stats.scene_null_read, read);
});

test("고리 순서: 번들에서 sort 순으로 읽은 순서 = 원본 hooks 배열 순서(700장 전부)", () => {
  const cards = inputFiles().flatMap((f) => readJsonl(f).map((r) => JSON.parse(r.text)));
  const { dbPath } = buildBundle(tmp());
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const q = db.prepare("SELECT id FROM hook WHERE note_id = ? ORDER BY sort, id");
  assert.equal(cards.length, 700);
  for (const c of cards) {
    assert.deepEqual((q.all(c.id) as any[]).map((r) => r.id), c.hooks.map((h: any) => h.id), c.id);
  }
  assert.equal((q.all("en:w:adjust") as any[])[0].id, "en:w:adjust#h3");
});

test("발음기호: fields_json.ipa — era·evolve·glance 값, 없는 표제어는 칸 없음, 빌드 집계와 일치", () => {
  const cards = inputFiles().flatMap((f) => readJsonl(f).map((r) => JSON.parse(r.text)));
  const { dbPath, ipaMissing } = buildBundle(tmp());
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const f = (id: string) => JSON.parse((db.prepare("SELECT fields_json j FROM note WHERE id=?").get(id) as any).j);
  assert.equal(f("en:w:era").ipa, "ɛrə");
  assert.equal(f("en:w:evolve").ipa, "ɪvɑlv");
  assert.equal(f("en:w:glance").ipa, "ɡlæns");
  const without = cards.filter((c) => f(c.id).ipa === undefined).length;
  assert.equal(without, ipaMissing);
  assert.ok(without < cards.length / 2);
});
