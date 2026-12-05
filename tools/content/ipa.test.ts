// ARPAbet → IPA 변환과 표제어 찾기
import test from "node:test";
import assert from "node:assert/strict";
import { arpabetToIpa, ipaOf } from "./ipa.ts";

test("ARPAbet → IPA: era · evolve · glance", () => {
  assert.equal(arpabetToIpa("EH1 R AH0"), "ɛrə");
  assert.equal(arpabetToIpa("IH0 V AA1 L V"), "ɪvɑlv");
  assert.equal(arpabetToIpa("G L AE1 N S"), "ɡlæns");
});

test("모르는 음소는 null", () => {
  assert.equal(arpabetToIpa("XX1"), null);
});

test("ipaOf: 두 낱말은 공백으로 잇고, 하나라도 없으면 null, 대소문자 무시", () => {
  const d = new Map([["living", "L IH1 V IH0 NG"], ["room", "R UW1 M"]]);
  assert.equal(ipaOf(d, "living room"), "lɪvɪŋ rum");
  assert.equal(ipaOf(d, "Living"), "lɪvɪŋ");
  assert.equal(ipaOf(d, "living nothing"), null);
});
