import { test } from "node:test";
import assert from "node:assert/strict";
import { collectHooks, newHookIds, isEligible, orderHooks, selectHooks, toAppHook, toDraftCard, parseFinal, selectFinal, type Row } from "./league_import.ts";

let n = 0;
const row = (o: Partial<Row>): Row => ({
  round: 1, word: "evolve", lane: "sound", link: "l", scene: "한글 장면", image_prompt: "p", fact_source: "",
  uses_real_ip: 0, ip_note: null, points: 3, rank: 1, flag: null, ...o, session: o.session ?? "s" + n++,
});

test("1위 모으기: 회차별 1위만, 회차 순", () => {
  const rows = [row({ round: 2 }), row({ round: 1 }), row({ round: 3 }), row({ round: 1, rank: 2, points: 2 })];
  const { hooks, filledByRank2 } = collectHooks(rows);
  assert.deepEqual(hooks.map((h) => h.round), [1, 2, 3]);
  assert.equal(filledByRank2, false);
});

test("0점·중복·실격은 제외, 메모만 있는 것은 포함", () => {
  assert.equal(isEligible(row({ points: 0 })), false);
  assert.equal(isEligible(row({ flag: "지난 회차와 중복: x" })), false);
  assert.equal(isEligible(row({ flag: "실격 사유" })), false);
  assert.equal(isEligible(row({ flag: "가: 좋음 / 나: 보통" })), true);
  assert.equal(isEligible(row({ flag: null })), true);
});

test("첫 고리: 실존 소재 아님 > sound > scene > origin > 나중 회차", () => {
  const first = (rs: Row[]) => orderHooks(rs)[0]!;
  assert.equal(first([row({ round: 1, lane: "origin" }), row({ round: 2, lane: "scene" }), row({ round: 3, lane: "sound" })]).lane, "sound");
  assert.equal(first([row({ round: 1, lane: "origin" }), row({ round: 2, lane: "scene" })]).lane, "scene");
  assert.equal(first([row({ round: 1, lane: "sound", uses_real_ip: 1 }), row({ round: 2, lane: "origin" })]).lane, "origin");
  assert.equal(first([row({ round: 1, lane: "sound" }), row({ round: 3, lane: "sound" })]).round, 3);
  const o = orderHooks([row({ round: 1, lane: "sound" }), row({ round: 2, lane: "scene" }), row({ round: 3, lane: "origin" })]);
  assert.deepEqual(o.map((h) => h.round), [1, 2, 3]);
});

test("1위가 2개 미만이면 통과한 2위로 채움", () => {
  const rows = [
    row({ round: 1 }),
    row({ round: 2, points: 0, flag: "중복" }),
    row({ round: 2, rank: 2, points: 2 }),
    row({ round: 3, rank: 2, points: 0 }),
  ];
  const sel = selectHooks(rows);
  assert.equal(sel.filledByRank2, true);
  assert.equal(sel.hooks.length, 2);
  assert.deepEqual(sel.hooks.map((h) => h.rank).sort(), [1, 2]);
});

test("통과한 고리가 2개 미만이면 뺌", () => {
  const sel = selectHooks([row({ round: 1 }), row({ round: 2, points: 0 })]);
  assert.ok(sel.excluded);
});

test("전부 실존 소재면 실존 소재 없는 통과 행(2위 포함)으로 바꿈", () => {
  const rows = [
    row({ round: 1, uses_real_ip: 1 }), row({ round: 2, uses_real_ip: 1 }), row({ round: 3, uses_real_ip: 1 }),
    row({ round: 2, rank: 2, points: 2, lane: "scene" }),
  ];
  const sel = selectHooks(rows);
  assert.equal(sel.excluded, undefined);
  assert.equal(sel.swappedForRealIp, true);
  assert.equal(sel.hooks.length, 3);
  assert.equal(sel.hooks[0]!.uses_real_ip, 0);
});

test("전부 실존 소재이고 바꿀 행이 없으면 뺌", () => {
  const rows = [row({ round: 1, uses_real_ip: 1 }), row({ round: 2, uses_real_ip: 1 }), row({ round: 2, rank: 2, points: 2, uses_real_ip: 1 })];
  assert.ok(selectHooks(rows).excluded);
});

test("고리 image_prompt 는 리그 scene 우선, 한글 없으면 리그 image_prompt", () => {
  assert.equal(toAppHook(row({ scene: "올챙이가 개구리로 변한다", image_prompt: "gen" }), "x").image_prompt, "올챙이가 개구리로 변한다");
  assert.equal(toAppHook(row({ scene: "A frog", image_prompt: "gen" }), "x").image_prompt, "gen");
  assert.equal(toAppHook(row({ scene: "", image_prompt: "gen" }), "x").image_prompt, "gen");
});

test("앱 카드로 옮기기: hooks 교체, roots 는 origin 고리 있을 때만", () => {
  const card = { id: "en:w:living_room", word: "living room", hooks: [{ id: "en:w:living_room#h1" }, { id: "en:w:living_room#h3" }], hint1: "x", hint2: "y", roots: [{}], batch: "p2-001" };
  const a = toDraftCard(card, [row({ word: "living room", lane: "sound" }), row({ word: "living room", round: 2, lane: "scene" })]);
  assert.equal("roots" in a, false);
  assert.equal(a.hint1, "");
  assert.equal(a.batch, "league-sample-030");
  assert.equal((a.hooks as any[])[0].id, "en:w:living_room#h4");
  assert.equal((a.hooks as any[])[1].id, "en:w:living_room#h5");
  const b = toDraftCard(card, [row({ lane: "origin", fact_source: "사전" }), row({ round: 2 })]);
  assert.equal("roots" in b, true);
  assert.equal((b.hooks as any[])[0].etymology, "fact");
  assert.equal((b.hooks as any[])[0].technique, "root_affix");
});

test("고리 id: 기존 최대 h 번호 + 1 부터, 같은 회차 두 개도 안 겹침", () => {
  assert.deepEqual(newHookIds("Living Room", [{ id: "x#h1" }, { id: "x#h3" }], 3),
    ["en:w:living_room#h4", "en:w:living_room#h5", "en:w:living_room#h6"]);
  assert.deepEqual(newHookIds("fuel", [], 2), ["en:w:fuel#h1", "en:w:fuel#h2"]);
  const c = { word: "fuel", hooks: [{ id: "en:w:fuel#h2" }] };
  const out = toDraftCard(c, [row({ word: "fuel", round: 1 }), row({ word: "fuel", round: 1, rank: 2 })]);
  assert.deepEqual((out.hooks as any[]).map((h) => h.id), ["en:w:fuel#h3", "en:w:fuel#h4"]);
});

test("최종 판정: first, second, third 순서대로 고르고 빈 칸은 건너뜀", () => {
  const rows = [row({ round: 1, session: "a" }), row({ round: 2, session: "c" }), row({ round: 3, session: "b" })];
  const [fin] = parseFinal('word,verdict,first,second,third,first_one_liner,reason\nevolve,pass,2:c,,1:a,"한줄, 쉼표","이유"\n');
  assert.deepEqual(fin!.picks, ["2:c", "1:a"]);
  assert.deepEqual(selectFinal(rows, fin!).map((r) => `${r.round}:${r.session}`), ["2:c", "1:a"]);
});

test("최종 판정이 가리키는 행이 DB 에 없으면 오류", () => {
  assert.throws(() => selectFinal([row({ round: 1, session: "a" })], { word: "evolve", verdict: "pass", picks: ["2:z"] }), /DB 에 없음/);
});
