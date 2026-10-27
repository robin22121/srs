// W1 완료 확인: P1 100/100, 고장 견본 12개 각각 의도한 규칙명으로 실패, csv 없는 단어·중복 id 검출
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateFiles } from "./validate.ts";

const P1 = "content/english/p1/cards.jsonl";
const FIX = "tools/content/fixtures/broken";

test("P1 100장 전부 통과", () => {
  const r = validateFiles([P1]);
  assert.equal(r.total, 100);
  assert.equal(r.passed, 100, JSON.stringify(r.failures.slice(0, 3)));
});

const fixtures = readdirSync(FIX).filter((f) => f.endsWith(".jsonl"));
test("고장 견본은 12개", () => assert.equal(fixtures.length, 12));
for (const f of fixtures) {
  test(`고장 견본 ${f}`, () => {
    const r = validateFiles([join(FIX, f)]);
    const rules = [...new Set(r.failures.map((x) => x.rule))];
    assert.deepEqual(rules, [f.replace(".jsonl", "")]);
  });
}

const firstCard = () => JSON.parse(readFileSync(P1, "utf8").split(/\r?\n/)[0]!);
const tmp = () => mkdtempSync(join(tmpdir(), "srs-val-"));

test("roots 선택 칸: 올바른 값은 통과", () => {
  const c = firstCard();
  c.roots = [{ root: "part", gloss: "부분", words: [{ word: "partial", meaning: "부분적인" }, { word: "particle", meaning: "입자" }] }];
  const p = join(tmp(), "r.jsonl");
  writeFileSync(p, JSON.stringify(c) + "\n");
  assert.equal(validateFiles([p]).failures.length, 0);
});

test("csv 에 없는 단어 검출", () => {
  const c = firstCard();
  c.word = "zzzqx"; c.id = "en:w:zzzqx"; c.hooks.forEach((h: any, i: number) => (h.id = `en:w:zzzqx#h${i + 1}`));
  c.examples = c.examples.map((e: any) => ({ ...e, en: "We saw a zzzqx today." }));
  const p = join(tmp(), "a.jsonl");
  writeFileSync(p, JSON.stringify(c) + "\n");
  assert.deepEqual([...new Set(validateFiles([p]).failures.map((x) => x.rule))], ["WORD_NOT_IN_CSV"]);
});

test("파일 간 중복 id 검출", () => {
  const d = tmp();
  const line = readFileSync(P1, "utf8").split(/\r?\n/)[0] + "\n";
  writeFileSync(join(d, "a.jsonl"), line);
  writeFileSync(join(d, "b.jsonl"), line);
  const r = validateFiles([join(d, "a.jsonl"), join(d, "b.jsonl")]);
  assert.ok(r.failures.length > 0 && r.failures.every((x) => x.rule === "DUPLICATE_ID"));
});
