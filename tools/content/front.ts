// 앞면 문자열 조립(scene·hints) + 뜻 노출 검사(D8). build.ts·validate.ts·테스트 공용.
// 금지 부분 문자열 = meanings[*] 와 examples[*].ko (schema.leakedPhrases 규칙).
import { leakedPhrases } from "../../app/src/content/schema.ts";

export type HintKind = "blank" | "synonyms" | "antonyms";
export interface Hint { kind: HintKind; text: string }

interface FrontCard {
  word: string; meanings: string[]; hint1: string; hint2: string;
  hooks: { technique: string; image_prompt: string }[];
  examples: { en: string; ko: string }[];
  nuance: { synonyms: string[]; text: string } | null;
  antonyms?: string[];
}

export interface Front {
  /** 뜻 조각은 "___" 로 가린 채 유지. 가린 뒤에도 금지 문자열이 남으면 null. */
  scene: string | null;
  hints: Hint[];
  /** 뜻 노출 사유: scene 에서 가린 조각(sceneMasked 면 가려서 유지, 아니면 null 처리), 제외된 hints 단계 */
  sceneLeak: string[];
  sceneMasked: boolean;
  droppedHints: { kind: HintKind; leaks: string[] }[];
  /** hint1 에 examples.ko 가 들어 있는지(hint1 의 meanings 노출은 스키마가 이미 막는다) */
  hint1Leak: string[];
}

export const MASK = "___";

// 걸린 조각을 긴 것부터 "___" 로 치환(겹침 방지). 
function maskPhrases(text: string, leaked: string[]): string {
  let out = text;
  for (const p of [...new Set(leaked)].sort((a, b) => b.length - a.length)) out = out.replaceAll(p, MASK);
  return out;
}

export const forbiddenOf = (c: Pick<FrontCard, "meanings" | "examples">) => [...c.meanings, ...c.examples.map((e) => e.ko)];

export function assembleFront(c: FrontCard): Front {
  const forbidden = forbiddenOf(c);
  const leaks = (t: string) => leakedPhrases(t, forbidden);

  const hook = c.hooks.find((h) => h.technique === "visualization") ?? c.hooks[0]!;
  const sceneLeak = leaks(hook.image_prompt);
  const masked = sceneLeak.length ? maskPhrases(hook.image_prompt, sceneLeak) : hook.image_prompt;
  const scene = leaks(masked).length ? null : masked;

  const cand: Hint[] = [{ kind: "blank", text: c.hint2 }];
  const own = c.word.trim().toLowerCase();
  const syn = (c.nuance?.synonyms ?? []).filter((s) => s.trim().toLowerCase() !== own);
  if (syn.length) cand.push({ kind: "synonyms", text: syn.join(", ") });
  if (c.antonyms?.length) cand.push({ kind: "antonyms", text: c.antonyms.join(", ") });

  const hints: Hint[] = [];
  const droppedHints: Front["droppedHints"] = [];
  for (const h of cand) {
    const l = leaks(h.text);
    if (l.length) droppedHints.push({ kind: h.kind, leaks: l });
    else hints.push(h);
  }
  return { scene, hints, sceneMasked: sceneLeak.length > 0 && scene !== null, sceneLeak, droppedHints, hint1Leak: leaks(c.hint1) };
}
