// tts.ts 순수 함수 단위 테스트(네트워크 호출 없음): 캐시 키, 폴더 이름, SSML 조립, 동형이의어 조회, audioMap 렌더
import test from "node:test";
import assert from "node:assert/strict";
import { cacheKey, clipsFor, estSeconds, loadHeteronyms, lookupIpa, noteDir, phonemeSsml } from "./tts.ts";
import { renderMap } from "./gen-map.ts";

const H = loadHeteronyms();

test("noteDir: ':' → '_', '~' → '-'", () => {
  assert.equal(noteDir("en:w:evolve"), "en_w_evolve");
  assert.equal(noteDir("en:w:light~2"), "en_w_light-2");
  assert.equal(noteDir("en:w:living_room"), "en_w_living_room");
});

test("cacheKey: 같은 입력 같은 키, 입력·SSML 여부가 다르면 다른 키", () => {
  assert.equal(cacheKey("evolve", false), cacheKey("evolve", false));
  assert.match(cacheKey("evolve", false), /^[0-9a-f]{64}$/);
  assert.notEqual(cacheKey("evolve", false), cacheKey("evolve", true));
  assert.notEqual(cacheKey("evolve", false), cacheKey("evolves", false));
});

test("lookupIpa: 품사 정확 일치, 복합 품사는 첫 품사, 없으면 undefined", () => {
  assert.equal(lookupIpa(H, "record", "명"), "ˈɹɛkɚd");
  assert.equal(lookupIpa(H, "record", "동"), "ɹɪˈkɔɹd");
  assert.equal(lookupIpa(H, "desert", "명·동"), "ˈdɛzɚt");
  assert.equal(lookupIpa(H, "protest", "동·명"), "pɹəˈtɛst");
  assert.equal(lookupIpa(H, "Record", "명"), "ˈɹɛkɚd");
  assert.equal(lookupIpa(H, "evolve", "동"), undefined);
  assert.equal(lookupIpa(H, "tear", "명"), undefined);
});

test("phonemeSsml: phoneme 태그로 감싸고 XML 이스케이프", () => {
  assert.equal(phonemeSsml("record", "ˈɹɛkɚd"), '<speak><phoneme alphabet="ipa" ph="ˈɹɛkɚd">record</phoneme></speak>');
  assert.equal(phonemeSsml("a&b", "x\"y"), '<speak><phoneme alphabet="ipa" ph="x&quot;y">a&amp;b</phoneme></speak>');
});

test("clipsFor: 동형이의어는 단어만 SSML, 예문은 plain text, 경로는 폴더/종류.mp3", () => {
  const card = { id: "en:w:desert", word: "desert", pos: "명·동", examples: [{ en: "A hot desert." }, { en: "They deserted him." }] };
  const [w, e1, e2] = clipsFor(card, H);
  assert.deepEqual([w!.ssml, e1!.ssml, e2!.ssml], [true, false, false]);
  assert.equal(w!.input, phonemeSsml("desert", "ˈdɛzɚt"));
  assert.equal(e1!.input, "A hot desert.");
  assert.deepEqual([w!.rel, e1!.rel, e2!.rel], ["en_w_desert/word.mp3", "en_w_desert/ex1.mp3", "en_w_desert/ex2.mp3"]);
  const plain = clipsFor({ ...card, id: "en:w:evolve", word: "evolve", pos: "동" }, H)[0]!;
  assert.deepEqual([plain.ssml, plain.input], [false, "evolve"]);
});

test("heteronyms.json: 모든 IPA 가 비어 있지 않고 품사 키는 명·동·형·부", () => {
  for (const [w, m] of Object.entries(H)) {
    assert.ok(Object.keys(m).length > 0, w);
    for (const [pos, ipa] of Object.entries(m)) {
      assert.ok(["명", "동", "형", "부"].includes(pos), `${w} ${pos}`);
      assert.ok(ipa.length > 0 && !/[<>&"]/.test(ipa), `${w} ${pos}`);
    }
  }
});

test("estSeconds: 32kbps CBR = 4000B/초", () => {
  assert.equal(estSeconds(4000), 1);
});

test("renderMap: 빈 목록은 빈 객체, 항목은 require 경로", () => {
  assert.match(renderMap([]), /= \{\};\n$/);
  const s = renderMap([["en:w:evolve", ["word", "ex1"]]]);
  assert.ok(s.includes(`"en:w:evolve": { word: require("../../assets/audio/en_w_evolve/word.mp3"), ex1: require("../../assets/audio/en_w_evolve/ex1.mp3") },`));
});
