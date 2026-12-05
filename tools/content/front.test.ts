// W1(학습카드 재편): scene·hints 조립 규칙 + 700장 전수 뜻 노출 검사(D8)
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { buildBundle, inputFiles } from "./build.ts";
import { assembleFront, frontLeaks, meaningForms, meaningStems, verbForms } from "./front.ts";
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

test("줄기 추출", () => {
  assert.deepEqual(meaningStems(["졸업하다"]), ["졸업"]);
  assert.deepEqual(meaningStems(["작가, 저자"]), ["작가", "저자"]);
  assert.deepEqual(meaningStems(["쿠폰, 할인권"]), ["쿠폰", "할인권"]);
  assert.deepEqual(meaningStems(["고립시키다"]), ["고립"]);
  assert.deepEqual(meaningStems(["중간의"]), ["중간"]);
  assert.deepEqual(meaningStems(["제한하다"]), ["제한"]);
  assert.deepEqual(meaningStems(["빠르게 달리다 (속도)"]).sort(), ["달리", "빠르게", "빠르게 달리"].sort());
  assert.deepEqual(meaningStems(["아이"]), ["아이"]); // 어미를 떼면 1글자 → 떼기 전 형태
});

const REAL_SCENES: [string, string[], string][] = [
  ["graduate", ["졸업하다", "졸업생"], "졸업 가운을 입은 학생들이 환호하며 학사모를 하늘 높이 던지는 장면"],
  ["restrict", ["제한하다", "한정하다"], "경비원이 실험실 출입문 손잡이에 쇠사슬을 감고 '출입 제한' 팻말을 거는 장면"],
  ["author", ["작가, 저자"], "작가가 작은 씨앗 같은 메모 한 장을 화분에 심자 두꺼운 책으로 자라 오르는 장면"],
  ["coupon", ["쿠폰, 할인권"], "학생이 가위로 전단지의 점선을 따라 할인권을 오려 내 계산대에 내미는 장면"],
  ["isolate", ["고립시키다", "격리하다"], "의료진이 침대를 밀어 감염 환자를 유리 격리실로 옮기는 장면"],
  ["medium", ["중간의", "매체, 수단"], "요리사가 불판 위 스테이크를 뒤집어 반만 익은 중간 단면을 칼로 갈라 보여 주는 장면"],
];

test("뜻 낱말이 든 실제 장면 6개는 가리지 않고 null", () => {
  for (const [word, meanings, scene] of REAL_SCENES) {
    const c = base(); c.word = word; c.meanings = meanings; c.hooks[1]!.image_prompt = scene;
    const f = assembleFront(c);
    assert.equal(f.scene, null, word);
    assert.ok(f.sceneLeak.length > 0, word);
  }
});

const MISSED_SCENES: [string, string[], string][] = [
  ["cast", ["던지다", "배역을 맡기다"], "영화감독이 의자에서 일어나 배우에게 대본을 휙 던져 주는 장면"],
  ["roll", ["구르다", "굴리다"], "식탁에서 떨어진 롤케이크가 돌돌 굴러 바닥을 가로질러 가는 장면"],
];

test("활용 꼴(어간 2글자 이상)로 새던 실제 장면 2개는 null", () => {
  for (const [word, meanings, scene] of MISSED_SCENES) {
    const c = base(); c.word = word; c.meanings = meanings; c.hooks[1]!.image_prompt = scene;
    const f = assembleFront(c);
    assert.equal(f.scene, null, word);
    assert.ok(f.sceneLeak.length > 0, word);
  }
});

test("용언 활용 꼴 생성", () => {
  const has = (S: string, ...forms: string[]) => { const v = verbForms(S); for (const f of forms) assert.ok(v.includes(f), `${S}→${f} in ${v.join(",")}`); };
  has("던지", "던져", "던졌");
  has("구르", "굴러", "굴렀");
  has("굴리", "굴려", "굴렸");
  has("배우", "배워", "배웠");
  has("모으", "모아", "모어");
  has("고르", "골라");
  assert.deepEqual(verbForms("하"), []); // 뜻 없는 보조 어간
  assert.deepEqual(verbForms("시키"), []);
  assert.deepEqual(verbForms("접"), []); // 어간 한 글자 동사는 글자 규칙에서 빼고 front_scene_block.csv 에 맡긴다
  assert.deepEqual(verbForms("주"), []);
  assert.ok(meaningForms(["던지다"]).includes("던져"));
  assert.ok(!meaningForms(["접다"]).includes("접어"));
});

test("1글자 낱말·어간 한 글자 동사는 글자 규칙에서 검사하지 않는다(목록이 맡음)", () => {
  assert.deepEqual(frontLeaks("흰 쥐가 달린다", { meanings: ["쥐(큰 쥐)"], examples: [] }), []);
  assert.deepEqual(frontLeaks("폴더폰을 탁 접어", { meanings: ["접다"], examples: [] }), []);
});

test("뜻 조각의 '에서·에·까지' 등 조사는 떼고 줄기로 검사", () => {
  assert.ok(meaningStems(["학교에서"]).includes("학교"));
  assert.ok(!meaningForms(["집으로"]).includes("집")); // 1글자로 떼어지면 줄기로 쓰지 않는다
});

test("뜻 낱말이 없는 장면은 그대로 유지", () => {
  const c = base();
  c.meanings = ["졸업하다", "졸업생"];
  c.hooks[1]!.image_prompt = "학사모를 쓴 학생이 계단을 한 칸씩 뛰어올라 꼭대기에서 상장을 받는 장면";
  assert.equal(assembleFront(c).scene, c.hooks[1]!.image_prompt);
});

test("힌트 사다리는 느슨한 검사: 뜻 줄기가 들어 있어도 단계 유지, 뜻 칸 전체면 제외", () => {
  const c = base();
  c.meanings = ["유일한", "독특한"];
  c.antonyms = ["독특한 것"]; // 뜻 칸 전체 '독특한' 포함 → 제외
  c.nuance = { synonyms: ["unique", "유일 (줄기만)"], text: "x" }; // 줄기 '유일' 만 → 유지
  const f = assembleFront(c);
  assert.deepEqual(f.hints.map((h) => h.kind), ["blank", "synonyms"]);
  assert.deepEqual(f.droppedHints.map((d) => d.kind), ["antonyms"]);
});

test("뜻 노출: scene 은 null, hints 는 그 단계만 제외, hint1 은 걸림 표시", () => {
  const c = base();
  c.meanings = ["둥지", "둥"];
  c.hooks[1]!.image_prompt = "나무 위 둥지에 새가 앉은 장면"; // 줄기 '둥지' 노출
  c.antonyms = ["특별한 선물이다."]; // examples.ko 노출
  c.hint1 = "둥지 = 새 집";
  const f = assembleFront(c);
  assert.equal(f.scene, null);
  assert.deepEqual(f.hints.map((h) => h.kind), ["blank", "synonyms"]);
  assert.deepEqual(f.droppedHints.map((d) => d.kind), ["antonyms"]);
  assert.deepEqual(f.hint1Leak, ["둥지"]);
});

test("700장 전수: 앞면 문자열에 뜻 줄기·examples.ko 없음", () => {
  const files = inputFiles();
  const cards = files.flatMap((f) => readJsonl(f).map((r) => JSON.parse(r.text)));
  assert.ok(cards.length >= 700, `카드 ${cards.length}장`);
  const bad: string[] = [];
  for (const c of cards) {
    const f = assembleFront(c);
    const front = [...(f.scene ? [f.scene] : []), ...(f.hint1Leak.length ? [] : [c.hint1])];
    for (const t of front) {
      const l = frontLeaks(t, c);
      if (l.length) bad.push(`${c.id}: '${t}' ⊃ ${l.join(",")}`);
    }
    // 힌트 사다리는 느슨한 검사: 뜻 칸 글자열 전체·예문 번역 전체만 없으면 된다
    for (const h of f.hints) {
      for (const p of [...c.meanings, ...c.examples.map((e: any) => e.ko)]) {
        if (p.trim() && h.text.includes(p.trim())) bad.push(`${c.id}: 힌트 '${h.text}' ⊃ ${p}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test("목록(front_scene_block.csv) 경유: fold·rat·aside 장면은 번들에서 null", () => {
  const { dbPath } = buildBundle(mkdtempSync(join(tmpdir(), "srs-front-")));
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare("SELECT fields_json j FROM note").all() as any[];
  const byWord = new Map(rows.map((r) => { const f = JSON.parse(r.j); return [f.word, f] as const; }));
  for (const w of ["fold", "rat", "aside"]) assert.equal(byWord.get(w)?.scene, null, w);
});

test("번들 fields_json 에 scene·hints·antonyms, 통계 일치", () => {
  const { dbPath, manifest } = buildBundle(mkdtempSync(join(tmpdir(), "srs-front-")));
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare("SELECT fields_json j FROM note").all() as any[];
  const lens = [0, 0, 0, 0]; let nulls = 0; let blanks = 0;
  for (const r of rows) {
    const f = JSON.parse(r.j);
    assert.ok("scene" in f && Array.isArray(f.hints) && Array.isArray(f.antonyms));
    assert.ok(f.hints.length <= 3 && f.hints.length >= 0);
    lens[f.hints.length]!++;
    if (f.scene === null) nulls++;
    if (f.hint1 === "") blanks++;
  }
  assert.equal(manifest.front_stats.scene_null, nulls);
  assert.deepEqual(manifest.front_stats.hints_len, lens);
  assert.equal(manifest.front_stats.hint1_blank, blanks);
  assert.ok(nulls > 0);
});

test("F-12 소개 면 원본: 모든 노트에 intro_scene(고른 고리의 image_prompt)·intro_hint1(원본 hint1), 거른 카드(graduate)도 있다", () => {
  const { dbPath } = buildBundle(mkdtempSync(join(tmpdir(), "srs-front-")));
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const byId = new Map((db.prepare("SELECT id, fields_json j FROM note").all() as any[]).map((r) => [r.id, JSON.parse(r.j)] as const));
  let checked = 0, sceneFiltered = 0, hint1Filtered = 0;
  for (const file of inputFiles()) {
    for (const { text } of readJsonl(file)) {
      const c = JSON.parse(text);
      const f = byId.get(c.id);
      assert.ok(f, c.id);
      assert.equal(f.intro_scene, assembleFront(c).rawScene, c.word);
      assert.ok(typeof f.intro_scene === "string" && f.intro_scene.length > 0, c.word);
      assert.equal(f.intro_hint1, c.hint1, c.word);
      if (f.scene === null) sceneFiltered++;
      if (f.hint1 === "" && c.hint1 !== "") hint1Filtered++;
      checked++;
    }
  }
  assert.equal(checked, byId.size);
  assert.ok(sceneFiltered > 0 && hint1Filtered > 0);
  const g = [...byId.values()].find((f) => f.word === "graduate");
  assert.equal(g.scene, null);
  assert.ok(g.intro_scene.length > 0);
});
