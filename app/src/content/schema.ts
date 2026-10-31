// 카드 계약(단일 원천). 앱·검증기·빌더·(나중에) 생성 서버가 같이 쓴다.
// 오류 메시지는 "RULE_NAME|설명" 형식 — validate.ts 가 규칙명을 뽑아 출력한다.
// Node 전용 기능(fs)을 쓰지 않는다: 기법 id 목록은 호출자가 넘긴다.
import { z } from "zod";

export const TARGET_TYPES = ["word_root_visible", "word_root_hidden"] as const;
export const ETYMOLOGY = ["fact", "mnemonic", "none"] as const;

// 활용형 집합(규칙 변화만) — validate_cards.py forms_of 포팅
export function formsOf(w: string): Set<string> {
  const f = new Set([w, w + "s", w + "es", w + "ed", w + "ing", w + "d"]);
  if (w.endsWith("y") && w.length > 1) {
    f.add(w.slice(0, -1) + "ies");
    f.add(w.slice(0, -1) + "ied");
  }
  if (w.endsWith("e")) f.add(w.slice(0, -1) + "ing");
  if (w.length >= 2 && !"aeiouwxy".includes(w.at(-1)!) && "aeiou".includes(w.at(-2)!)) {
    f.add(w + w.at(-1) + "ed");
    f.add(w + w.at(-1) + "ing");
  }
  return f;
}

const TOKEN = /[a-z]+(?:'[a-z]+)*/g;

// 문장 안 표제어(활용형 포함) 출현 횟수. 여러 단어 표제어는 구 전체, 마지막 단어만 활용 허용.
export function countHeadword(word: string, text: string): number {
  const toks = text.toLowerCase().replaceAll("’", "'").match(TOKEN) ?? [];
  const parts = word.toLowerCase().match(TOKEN) ?? [];
  if (parts.length === 0) return 0;
  const head = parts.slice(0, -1);
  const last = formsOf(parts.at(-1)!);
  const n = parts.length;
  let c = 0;
  for (let i = 0; i + n <= toks.length; i++) {
    if (head.every((h, j) => toks[i + j] === h) && last.has(toks[i + n - 1]!)) c++;
  }
  return c;
}

export const NOTE_ID = /^en:w:[a-z][a-z'_-]*(~\d+)?$/;
export const HOOK_ID = /^(en:w:[a-z][a-z'_-]*(?:~\d+)?)#h(\d+)$/;

// 표제어 → note id 의 기본형 (공백은 `_`)
export const noteIdOf = (word: string) => "en:w:" + word.trim().toLowerCase().replaceAll(" ", "_");

const nonEmpty = (rule: string, msg: string) =>
  z.string({ error: `${rule}|${msg}` }).refine((s) => s.trim() !== "", { error: `${rule}|${msg}` });

// 글이 뜻(들)을 그대로 담고 있는지: 담고 있는 뜻 목록. 힌트·앞면 뜻 노출 검사 공용.
export function leakedPhrases(text: string, phrases: readonly string[]): string[] {
  return phrases.map((m) => m.trim()).filter((m) => m && text.includes(m));
}

export function makeCardSchema(techniqueIds: readonly string[]) {
  const tech = new Set(techniqueIds);
  const Hook = z.object(
    {
      id: z.string({ error: "HOOK_ID_FORMAT|hook.id 없음" }),
      technique: z.string({ error: "HOOK_TECHNIQUE|technique 없음" })
        .refine((t) => tech.has(t), { error: "HOOK_TECHNIQUE|기법 id 가 techniques.json 에 없음" }),
      text: nonEmpty("HOOK_TEXT", "hook.text 비어 있음"),
      image_prompt: nonEmpty("HOOK_TEXT", "hook.image_prompt 비어 있음"),
      etymology: z.enum(ETYMOLOGY, { error: "HOOK_ETYMOLOGY|etymology 는 fact/mnemonic/none" }),
    },
    { error: "HOOKS_COUNT|hook 은 객체여야 함" },
  ).strict();

  const Example = z.object(
    {
      en: nonEmpty("EXAMPLE_SHAPE", "example.en 비어 있음"),
      ko: nonEmpty("EXAMPLE_SHAPE", "example.ko 비어 있음"),
    },
    { error: "EXAMPLE_SHAPE|example 은 {en, ko} 객체" },
  ).strict();

  const Nuance = z.object(
    {
      synonyms: z.array(nonEmpty("NUANCE", "synonyms 항목 비어 있음"), { error: "NUANCE|synonyms 는 문자열 목록" })
        .min(2, { error: "NUANCE|synonyms 2개 이상" }),
      text: nonEmpty("NUANCE", "nuance.text 비어 있음"),
    },
    { error: "NUANCE|nuance 는 null 또는 {synonyms, text}" },
  ).strict();

  const RootWord = z.object(
    {
      word: nonEmpty("ROOTS_SHAPE", "roots 단어 비어 있음"),
      meaning: nonEmpty("ROOTS_SHAPE", "roots 단어 뜻 비어 있음"),
    },
    { error: "ROOTS_SHAPE|roots 단어는 {word, meaning} 객체" },
  ).strict();

  const Root = z.object(
    {
      root: nonEmpty("ROOTS_SHAPE", "root 비어 있음"),
      gloss: nonEmpty("ROOTS_SHAPE", "root 뜻(gloss) 비어 있음"),
      words: z.array(RootWord, { error: "ROOTS_SHAPE|root.words 는 배열" })
        .min(2, { error: "ROOTS_SHAPE|root.words 는 2~4개" })
        .max(4, { error: "ROOTS_SHAPE|root.words 는 2~4개" }),
    },
    { error: "ROOTS_SHAPE|roots 항목은 {root, gloss, words} 객체" },
  ).strict();

  return z
    .object(
      {
        id: z.string({ error: "ID_FORMAT|id 없음" }).regex(NOTE_ID, { error: "ID_FORMAT|id 는 en:w:<lemma>[~n]" }),
        word: nonEmpty("WORD", "word 비어 있음"),
        pos: nonEmpty("POS", "pos 비어 있음"),
        meanings: z.array(nonEmpty("MEANINGS_COUNT", "뜻이 비어 있음"), { error: "MEANINGS_COUNT|meanings 는 문자열 1~2개" })
          .min(1, { error: "MEANINGS_COUNT|meanings 는 1~2개" })
          .max(2, { error: "MEANINGS_COUNT|meanings 는 1~2개" }),
        target_type: z.enum(TARGET_TYPES, { error: "TARGET_TYPE|target_type 값 오류" }),
        hooks: z.array(Hook, { error: "HOOKS_COUNT|hooks 는 배열" })
          .min(2, { error: "HOOKS_COUNT|hooks 는 2~3개" })
          .max(3, { error: "HOOKS_COUNT|hooks 는 2~3개" }),
        hint1: nonEmpty("HINT_EMPTY", "hint1 비어 있음"),
        hint2: nonEmpty("HINT_EMPTY", "hint2 비어 있음"),
        examples: z.array(Example, { error: "EXAMPLES_COUNT|examples 는 정확히 2개" })
          .length(2, { error: "EXAMPLES_COUNT|examples 는 정확히 2개" }),
        collocations: z.array(nonEmpty("COLLOCATIONS", "collocation 비어 있음"), { error: "COLLOCATIONS|collocations 는 문자열 3개" })
          .length(3, { error: "COLLOCATIONS|collocations 는 정확히 3개" }),
        nuance: Nuance.nullable(),
        derived: z.array(nonEmpty("DERIVED", "derived 항목 비어 있음"), { error: "DERIVED|derived 는 문자열 목록" })
          .max(3, { error: "DERIVED|derived 는 3개 이하" }),
        // 선택: 반의어 0~2개. 없으면 [].
        antonyms: z.array(nonEmpty("ANTONYMS", "antonyms 항목 비어 있음"), { error: "ANTONYMS|antonyms 는 문자열 목록" })
          .max(2, { error: "ANTONYMS|antonyms 는 2개 이하" })
          .default([]),
        // 선택: 같은 어근 단어(어근 고리 카드용). 없어도 유효.
        roots: z.array(Root, { error: "ROOTS_SHAPE|roots 는 배열" })
          .min(1, { error: "ROOTS_SHAPE|roots 는 1~3개" })
          .max(3, { error: "ROOTS_SHAPE|roots 는 1~3개" })
          .optional(),
        // 허용되는 부가 키(검증·빌드는 무시, 번들에 안 넣음)
        review: z.unknown().optional(),
        model: z.string().optional(),
        batch: z.string().optional(),
      },
      { error: "KEYS|카드는 객체여야 함" },
    )
    .strict()
    .superRefine((c, ctx) => {
      const add = (path: (string | number)[], rule: string, msg: string) =>
        ctx.addIssue({ code: "custom", path, message: `${rule}|${msg}` });
      // id ↔ word 일치: 기본형 + 선택적 ~n
      if (typeof c.id === "string" && typeof c.word === "string" && NOTE_ID.test(c.id)) {
        const base = noteIdOf(c.word);
        if (c.id.replace(/~\d+$/, "") !== base) add(["id"], "ID_FORMAT", `id 가 word 와 안 맞음 (기대 ${base})`);
      }
      // hook id: <noteId>#h<n>
      c.hooks.forEach((h, i) => {
        const m = HOOK_ID.exec(h.id);
        if (!m || m[1] !== c.id) add(["hooks", i, "id"], "HOOK_ID_FORMAT", `hook id 는 ${c.id}#h<n> 이어야 함: ${h.id}`);
      });
      // hint 가 뜻을 그대로 담으면 안 됨
      for (const k of ["hint1", "hint2"] as const) {
        for (const m of leakedPhrases(c[k], c.meanings)) add([k], "HINT_LEAKS_MEANING", `${k} 에 뜻 '${m}' 그대로 들어 있음`);
      }
      // roots: 자기 표제어를 묶음에 넣지 않는다
      const own = c.word.trim().toLowerCase();
      c.roots?.forEach((r, i) => r.words.forEach((w, j) => {
        if (w.word.trim().toLowerCase() === own) add(["roots", i, "words", j, "word"], "ROOTS_SELF", `roots 에 표제어 '${c.word}' 가 들어 있음`);
      }));
      // 예문: 15단어 이하 + 표제어 정확히 1회
      c.examples.forEach((e, i) => {
        const n = e.en.split(/\s+/).filter(Boolean).length;
        if (n > 15) add(["examples", i, "en"], "EXAMPLE_LENGTH", `examples[${i + 1}].en ${n}단어 (15 이하)`);
        const k = countHeadword(c.word, e.en);
        if (k !== 1) add(["examples", i, "en"], "EXAMPLE_HEADWORD", `examples[${i + 1}].en 에 표제어 ${k}회 (정확히 1회)`);
      });
    });
}

export type Card = z.infer<ReturnType<typeof makeCardSchema>>;
