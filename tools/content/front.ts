// 앞면 문자열 조립(scene·hints) + 뜻 노출 검사(D8). build.ts·validate.ts·테스트 공용.
// 노출 = 뜻 낱말 줄기(meaningStems) 포함 또는 examples[*].ko 문장 전체 포함. 카드 형식 검사(schema.leakedPhrases)와는 별개.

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
  /** 뜻 낱말이 노출되면 null(가리지 않고 통째로 뺀다). */
  scene: string | null;
  hints: Hint[];
  /** 뜻 노출 사유: scene 에서 걸린 조각, 제외된 hints 단계 */
  sceneLeak: string[];
  droppedHints: { kind: HintKind; leaks: string[] }[];
  /** hint1 에 걸린 조각(있으면 번들 hint1 을 빈 글로 싣는다) */
  hint1Leak: string[];
}

const ENDINGS = ["으로", "에서", "에게", "까지", "부터", "처럼", "만큼", "로", "에", "시키다", "스럽다", "스러운", "롭다", "로운", "하다", "되다", "이다", "적인", "하는", "하게", "적", "다", "한", "인", "의", "을", "를", "이", "가", "은", "는"];

/** 뜻 칸들에서 낱말 줄기를 뽑는다(2글자 이상). 예: "졸업하다"→졸업, "작가, 저자"→작가·저자 */
export function meaningStems(meanings: string[]): string[] {
  const out = new Set<string>();
  for (const m of meanings) {
    for (const part of m.split(/[,·/;]/)) {
      const piece = part.replace(/\([^)]*\)/g, "").replace(/[~〜…]/g, " ").trim();
      if (!piece) continue;
      const cands = new Set<string>([piece, ...piece.split(/\s+/)]);
      for (const c of cands) {
        if (!c) continue;
        const end = ENDINGS.filter((e) => c.endsWith(e)).sort((a, b) => b.length - a.length)[0];
        const stripped = (end ? c.slice(0, c.length - end.length) : c).trim();
        if (stripped.length >= 2) out.add(stripped);
        else if (c.length >= 2) out.add(c);
      }
    }
  }
  return [...out];
}

// 1글자 낱말 앞뒤 경계: 앞은 공백·따옴표·괄호, 뒤는 공백·문장부호·끝 또는 조사(으 는 '으로' 첫 글자)
const BEFORE = /[\s"'“”‘’(\[「『]/;
const AFTER = /[\s.,!?;:…~"'“”‘’)\]」』·—-]/;
const JOSA = "가이를을은는의에도와과로만까처부들으";
// 1글자 낱말로 보는 조각을 뗄 때 쓴 조사(이것으로 뗀 경우 또는 떼지 않은 경우만 1글자 낱말 규칙을 쓴다)
const SINGLE_ENDINGS = ["으로", "에서", "에게", "까지", "부터", "처럼", "만큼", "로", "에"];
const NO_STEM = new Set(["하", "되", "시키", "이"]);
const SUFFIX1 = ["어", "아", "여", "고", "는", "은", "을", "지", "게", "며", "면", "자", "니", "서", "도", "기", "음"];

const isHangul = (ch: string | undefined) => !!ch && ch >= "가" && ch <= "힣";
const split = (ch: string) => { const n = ch.charCodeAt(0) - 0xac00; return { cho: Math.floor(n / 588), jung: Math.floor(n / 28) % 21, jong: n % 28 }; };
const join = (cho: number, jung: number, jong: number) => String.fromCharCode(0xac00 + cho * 588 + jung * 28 + jong);
const JUNG = { ㅏ: 0, ㅓ: 4, ㅕ: 6, ㅗ: 8, ㅘ: 9, ㅜ: 13, ㅝ: 14, ㅡ: 18, ㅣ: 20 };
const JONG = { ㄴ: 4, ㄹ: 8, ㅆ: 20 };

/** 용언 어간 S(다 앞부분)로 만드는 활용 꼴: 던지→던져·던졌, 구르→굴러, 쓰→써, 배우→배워, 보→봐, 접→접어·접는 */
export function verbForms(S: string): string[] {
  if (!S || NO_STEM.has(S)) return [];
  const out = new Set<string>();
  if (S.length >= 2) out.add(S);
  const last = S[S.length - 1]!;
  if (!isHangul(last)) return [...out];
  const head = S.slice(0, -1);
  const { cho, jung, jong } = split(last);
  const addPast = (h: string, c: number, j: number, past: boolean) => { out.add(h + join(c, j, 0)); if (past) out.add(h + join(c, j, JONG.ㅆ)); };
  if (jong === 0) {
    if (jung === JUNG.ㅣ) addPast(head, cho, JUNG.ㅕ, true);
    else if (jung === JUNG.ㅡ) {
      addPast(head, cho, JUNG.ㅓ, true); addPast(head, cho, JUNG.ㅏ, true);
      if (head) { out.add(head + "아"); out.add(head + "어"); }
    } else if (jung === JUNG.ㅜ) addPast(head, cho, JUNG.ㅝ, true);
    else if (jung === JUNG.ㅗ) addPast(head, cho, JUNG.ㅘ, true);
    if (last === "르" && head && isHangul(head[head.length - 1])) {
      const p = split(head[head.length - 1]!);
      if (p.jong === 0) {
        const h = head.slice(0, -1) + join(p.cho, p.jung, JONG.ㄹ);
        for (const e of ["러", "라", "렀", "랐"]) out.add(h + e);
      }
    }
  }
  if (S.length === 1) {
    for (const e of SUFFIX1) out.add(S + e);
    if (jong === 0) for (const j of [JONG.ㅆ, JONG.ㄴ, JONG.ㄹ]) out.add(join(cho, jung, j));
  }
  return [...out];
}

/** 뜻 칸들에서 노출 검사용 조각을 뽑는다: subs=글에 그대로 들어 있으면 노출, singles=1글자 낱말(경계 규칙으로 검사) */
export function meaningForms(meanings: string[]): { subs: string[]; singles: string[] } {
  const subs = new Set<string>(meaningStems(meanings));
  const singles = new Set<string>();
  for (const m of meanings) {
    for (const part of m.split(/[,·/;]/)) {
      const piece = part.replace(/\([^)]*\)/g, "").replace(/[~〜…]/g, " ").trim();
      if (!piece) continue;
      for (const c of new Set<string>([piece, ...piece.split(/\s+/)])) {
        if (!c) continue;
        if (c.endsWith("다") && c.length >= 2) { for (const f of verbForms(c.slice(0, -1))) subs.add(f); continue; }
        const end = SINGLE_ENDINGS.filter((e) => c.endsWith(e)).sort((a, b) => b.length - a.length)[0];
        const stem = end ? c.slice(0, c.length - end.length).trim() : c;
        if (stem.length === 1 && isHangul(stem) && (end || !ENDINGS.some((e) => c.endsWith(e)))) singles.add(stem);
      }
    }
  }
  return { subs: [...subs], singles: [...singles] };
}

/** 1글자 낱말이 글에서 낱말 첫 글자로 쓰이고 바로 뒤가 공백·부호·끝·조사이면 true */
export function hasSingleWord(text: string, ch: string): boolean {
  for (let i = text.indexOf(ch); i >= 0; i = text.indexOf(ch, i + 1)) {
    const before = i === 0 || BEFORE.test(text[i - 1]!);
    const next = text[i + ch.length];
    if (before && (next === undefined || AFTER.test(next) || JOSA.includes(next))) return true;
  }
  return false;
}

/** 앞면 글에 노출된 조각(줄기·활용 꼴·1글자 낱말 또는 예문 번역 전체). 없으면 빈 배열. */
export function frontLeaks(text: string, c: Pick<FrontCard, "meanings" | "examples">): string[] {
  const { subs, singles } = meaningForms(c.meanings);
  const phrases = [...subs, ...c.examples.map((e) => e.ko)];
  const hit = phrases.filter((p) => p.length > 0 && text.includes(p));
  for (const w of singles) if (hasSingleWord(text, w)) hit.push(w);
  return [...new Set(hit)];
}

export function assembleFront(c: FrontCard): Front {
  const leaks = (t: string) => frontLeaks(t, c);
  // 힌트 사다리(눌러야 나오고 평가가 깎이는 단계)는 느슨한 검사: 뜻 칸 글자열 전체 또는 예문 번역 문장 전체가 들어 있을 때만 뺀다
  // (app/src/content/schema.ts leakedPhrases 와 같은 규칙). 엄격한 검사는 scene·hint1 에만 쓴다.
  const ladderLeaks = (t: string) => [...c.meanings, ...c.examples.map((e) => e.ko)].map((m) => m.trim()).filter((m) => m && t.includes(m));

  const hook = c.hooks.find((h) => h.technique === "visualization") ?? c.hooks[0]!;
  const sceneLeak = leaks(hook.image_prompt);
  const scene = sceneLeak.length ? null : hook.image_prompt;

  const cand: Hint[] = [{ kind: "blank", text: c.hint2 }];
  const own = c.word.trim().toLowerCase();
  const syn = (c.nuance?.synonyms ?? []).filter((s) => s.trim().toLowerCase() !== own);
  if (syn.length) cand.push({ kind: "synonyms", text: syn.join(", ") });
  if (c.antonyms?.length) cand.push({ kind: "antonyms", text: c.antonyms.join(", ") });

  const hints: Hint[] = [];
  const droppedHints: Front["droppedHints"] = [];
  for (const h of cand) {
    const l = ladderLeaks(h.text);
    if (l.length) droppedHints.push({ kind: h.kind, leaks: l });
    else hints.push(h);
  }
  return { scene, hints, sceneLeak, droppedHints, hint1Leak: leaks(c.hint1) };
}
