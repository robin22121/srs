// 표제어 → 발음기호(IPA). CMU 발음 사전(data/raw/cmudict/cmudict.dict, 미국 발음)의 ARPAbet 을 IPA 로 바꾼다.
// 단순 변환: 강세 숫자는 떼고 모음 기호만 바꾼다(ˈ·ˌ 는 싣지 않는다). 안 강세 AH0 → ə, ER0 → ɚ 만 구분한다.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./lib.ts";

export const CMUDICT = resolve(ROOT, "data/raw/cmudict/cmudict.dict");

const IPA: Record<string, string> = {
  AA: "ɑ", AE: "æ", AH: "ʌ", AO: "ɔ", AW: "aʊ", AY: "aɪ", B: "b", CH: "tʃ", D: "d", DH: "ð", EH: "ɛ", ER: "ɝ", EY: "eɪ",
  F: "f", G: "ɡ", HH: "h", IH: "ɪ", IY: "i", JH: "dʒ", K: "k", L: "l", M: "m", N: "n", NG: "ŋ", OW: "oʊ", OY: "ɔɪ",
  P: "p", R: "r", S: "s", SH: "ʃ", T: "t", TH: "θ", UH: "ʊ", UW: "u", V: "v", W: "w", Y: "j", Z: "z", ZH: "ʒ",
};

/** ARPAbet 음소열("EH1 R AH0") → IPA("ɛrə"). 모르는 음소가 있으면 null. */
export function arpabetToIpa(phones: string): string | null {
  let out = "";
  for (const p of phones.trim().split(/\s+/)) {
    const m = /^([A-Z]+)([012])?$/.exec(p);
    if (!m) return null;
    const [, base, stress] = m;
    if (stress === "0" && base === "AH") out += "ə";
    else if (stress === "0" && base === "ER") out += "ɚ";
    else if (IPA[base!]) out += IPA[base!];
    else return null;
  }
  return out || null;
}

/** 사전 읽기: 낱말 → 첫 발음의 ARPAbet(변이형 `word(2)` 는 건너뜀). 파일이 없으면 빈 사전. */
export function loadCmudict(path = CMUDICT): Map<string, string> {
  const dict = new Map<string, string>();
  if (!existsSync(path)) return dict;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const i = line.indexOf(" ");
    if (i <= 0) continue;
    const w = line.slice(0, i);
    if (w.endsWith(")")) continue;
    if (!dict.has(w)) dict.set(w, line.slice(i + 1));
  }
  return dict;
}

/** 표제어의 IPA("/…/" 기호 없이). 두 낱말 이상이면 낱말마다 찾아 공백으로 잇고, 하나라도 없으면 null. */
export function ipaOf(dict: Map<string, string>, word: string): string | null {
  const parts: string[] = [];
  for (const w of word.toLowerCase().split(/\s+/).filter(Boolean)) {
    const ph = dict.get(w);
    const ipa = ph ? arpabetToIpa(ph) : null;
    if (!ipa) return null;
    parts.push(ipa);
  }
  return parts.length ? parts.join(" ") : null;
}
