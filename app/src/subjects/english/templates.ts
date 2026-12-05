// 영어 템플릿 3종의 순수 로직(렌더러가 쓰는 데이터 만들기). UI·DB 의존 없음 → Jest 대상.
import { formsOf } from '../../content/schema';

export type Template = 'meaning_recall' | 'example_cloze' | 'nuance_choice';

/** note.fields_json (빌드 산출, image_prompt 없음). */
export interface WordFields {
  word: string;
  pos: string;
  meanings: string[];
  hint1: string;
  hint2: string;
  examples: { en: string; ko: string }[];
  collocations: string[];
  nuance: { synonyms: string[]; text: string } | null;
  derived: string[];
  /** 그림 자리 임시 문장(이미지화 고리의 image_prompt). 뜻이 비치면 null. */
  scene: string | null;
  /** 힌트 사다리(빌드가 조립, 순서 고정). 앱은 인덱스만 렌더. */
  hints: { kind: 'blank' | 'synonyms' | 'antonyms'; text: string }[];
  /** 반의어 0~2개. */
  antonyms: string[];
  /** 소개 면용 원본 장면(거르기 전 image_prompt, F-12). 번들 스키마 4부터. */
  intro_scene?: string;
  /** 소개 면용 원본 실마리(거르기 전 hint1, F-12). 번들 스키마 4부터. */
  intro_hint1?: string;
  /** 발음기호(IPA, "/ /" 없이). CMU 발음 사전(미국 발음)에서 빌드가 채운다. 번들 스키마 5부터, 사전에 없으면 없음. */
  ipa?: string;
  /** 같은 어근 단어(선택). */
  roots?: { root: string; gloss: string; words: { word: string; meaning: string }[] }[];
}

export const BLANK = '_____';

/** 앞면 실마리 줄 라벨: 어근·접사 고리가 있는 카드만 "어원", 나머지는 "실마리". */
export function clueLabel(hooks: readonly { technique_id: string }[]): '어원' | '실마리' {
  return hooks.some((h) => h.technique_id === 'root_affix') ? '어원' : '실마리';
}

const TOKEN = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

/**
 * 예문에서 표제어(활용형 포함, 여러 단어면 구 전체)를 빈칸으로 바꾼다.
 * 규칙은 schema.countHeadword 와 같다: 앞 단어들은 그대로, 마지막 단어만 규칙 활용 허용. 대소문자 무시.
 * answers = 빈칸에 들어갔던 원문 조각(등장 순).
 */
export function clozeBlank(sentence: string, word: string): { text: string; answers: string[] } {
  const toks = [...sentence.matchAll(TOKEN)].map((m) => ({
    s: m.index!, e: m.index! + m[0].length, w: m[0].toLowerCase().replaceAll('’', "'"),
  }));
  const parts = word.toLowerCase().match(TOKEN) ?? [];
  if (parts.length === 0) return { text: sentence, answers: [] };
  const head = parts.slice(0, -1);
  const last = formsOf(parts.at(-1)!);
  const n = parts.length;
  const spans: [number, number][] = [];
  for (let i = 0; i + n <= toks.length; i++) {
    if (head.every((h, j) => toks[i + j].w === h) && last.has(toks[i + n - 1].w)) {
      spans.push([toks[i].s, toks[i + n - 1].e]);
      i += n - 1;
    }
  }
  let text = '';
  let at = 0;
  const answers: string[] = [];
  for (const [s, e] of spans) {
    text += sentence.slice(at, s) + BLANK;
    answers.push(sentence.slice(s, e));
    at = e;
  }
  return { text: text + sentence.slice(at), answers };
}

/** 문자열 → 32비트 시드 (FNV-1a). */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 시드 고정 셔플(mulberry32 + Fisher–Yates). 같은 시드 → 같은 순서. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface ClozePrompt { text: string; ko: string; answers: string[] }

/** example_cloze: 첫 예문의 표제어를 빈칸으로. */
export function buildExampleCloze(f: WordFields): ClozePrompt {
  const ex = f.examples[0];
  return { ...clozeBlank(ex.en, f.word), ko: ex.ko };
}

export interface NuanceChoice { text: string; ko: string; choices: string[]; correct: string; note: string }

/**
 * nuance_choice: 문장(둘째 예문, 없으면 첫째)의 표제어를 비우고 nuance 유의어 중 맞는 단어를 고르게 한다.
 * 보기 = 유의어(중복 제거, 표제어 반드시 포함), seed 로 고정 셔플. nuance 없으면 null.
 */
export function buildNuanceChoice(f: WordFields, seed: string): NuanceChoice | null {
  if (!f.nuance) return null;
  const ex = f.examples[1] ?? f.examples[0];
  const { text } = clozeBlank(ex.en, f.word);
  const key = (s: string) => s.trim().toLowerCase();
  const seen = new Set<string>();
  const pool: string[] = [];
  for (const s of [f.word, ...f.nuance.synonyms]) {
    if (!seen.has(key(s))) { seen.add(key(s)); pool.push(s.trim()); }
  }
  return { text, ko: ex.ko, choices: seededShuffle(pool, hashSeed(seed)), correct: f.word, note: f.nuance.text };
}

export const isCorrectChoice = (c: NuanceChoice, picked: string) =>
  picked.trim().toLowerCase() === c.correct.trim().toLowerCase();

/** 빈칸 카드 보기 후보가 되는 다른 단어(표제어·품사). */
export interface ClozePoolWord { word: string; pos: string }

const CLOZE_CHOICES = 4;
const lowerKey = (s: string) => s.trim().toLowerCase();

/**
 * example_cloze 보기: 정답(표제어) + 다른 단어 3개, 모두 표제어 그대로. 같은 씨앗이면 같은 결과.
 * 다른 단어는 같은 품사에서 고르고(3개가 안 되면 품사 무관하게 채운다), 문장에 들어맞을 수 있는 말은 뺀다:
 * 이 단어의 유의어·반의어·같은 어근 단어, 표제어와 철자가 같거나 앞 4글자가 같은 단어.
 */
export function buildClozeChoices(f: WordFields, pool: readonly ClozePoolWord[], seed: string): string[] {
  const head = lowerKey(f.word);
  const banned = new Set<string>([
    ...(f.nuance?.synonyms ?? []), ...f.antonyms, ...(f.roots ?? []).flatMap((r) => r.words.map((w) => w.word)),
  ].map(lowerKey));
  const seen = new Set<string>([head]);
  const ok: ClozePoolWord[] = [];
  for (const w of pool) {
    const k = lowerKey(w.word);
    if (seen.has(k) || banned.has(k) || k.slice(0, 4) === head.slice(0, 4)) continue;
    seen.add(k);
    ok.push(w);
  }
  const s = hashSeed(seed);
  const mixed = seededShuffle(ok, s);
  const same = mixed.filter((w) => w.pos === f.pos);
  const other = mixed.filter((w) => w.pos !== f.pos);
  const picks = [...same, ...other].slice(0, CLOZE_CHOICES - 1).map((w) => w.word.trim());
  return seededShuffle([f.word.trim(), ...picks], s ^ 0x9e3779b9);
}

export const isClozeCorrect = (f: WordFields, picked: string) => lowerKey(picked) === lowerKey(f.word);

/** 고르는 고리 기본값: 저장된 선택이 아직 active 면 그것 → 소리 고리 첫 번째 → 장면 고리 첫 번째 → 첫 고리. */
export function defaultHookId(hooks: readonly { id: string; technique_id: string }[], chosen: string | null): string | null {
  if (chosen && hooks.some((h) => h.id === chosen)) return chosen;
  const pick = (t: string) => hooks.find((h) => h.technique_id === t);
  return (pick('keyword_sound') ?? pick('visualization') ?? hooks[0])?.id ?? null;
}
