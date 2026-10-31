// 카드 음성 합성: Google Cloud Text-to-Speech(REST, API 키) → app/assets/audio/<noteId 파일명화>/{word,ex1,ex2}.mp3
// 사용법: npm run audio:tts -- [--dry-run] [--limit N] [--only en:w:evolve,en:w:unique] [--force]
// API 키: 환경변수 GOOGLE_TTS_API_KEY, 없으면 tools/audio/.api-key(한 줄, gitignore). 합성할 것이 있을 때만 필요.
// 캐시: tools/audio/cache.json — 키 = sha256(입력 + 음색 + 속도 + SSML 여부 + 인코딩). 키가 같고 파일이 있으면 건너뛴다.
// 단어 클립은 heteronyms.json 에 있는 단어면 품사별 IPA 를 SSML phoneme 으로, 예문은 항상 plain text.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ROOT, readJsonl } from "../content/lib.ts";
import { inputFiles } from "../content/build.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const AUDIO_DIR = resolve(ROOT, "app/assets/audio");
const CACHE_JSON = join(HERE, "cache.json");
const KEY_FILE = join(HERE, ".api-key");
const HETERONYMS_JSON = join(HERE, "heteronyms.json");
const ENDPOINT = "https://texttospeech.googleapis.com/v1/text:synthesize";

// 음색 고정(D5). 바꾸면 캐시 키가 바뀌어 전부 다시 합성된다.
export const VOICE = { languageCode: "en-US", name: "en-US-Neural2-F" } as const;
export const AUDIO_CONFIG = { audioEncoding: "MP3", sampleRateHertz: 24000, speakingRate: 1.0 } as const;
const KBPS = 32; // Google MP3 = 32kbps CBR → 길이 추정용
const CONCURRENCY = 4;
const RETRIES = 3;
export const MIN_SEC = 0.3, MAX_SEC = 15;

export type AudioKind = "word" | "ex1" | "ex2";
export interface Clip { noteId: string; kind: AudioKind; input: string; ssml: boolean; rel: string }
export interface CacheEntry { path: string; bytes: number; created_at: string }
export type Heteronyms = Record<string, Record<string, string>>;

// noteId → 폴더 이름: ':' → '_', '~' → '-'
export const noteDir = (noteId: string) => noteId.replaceAll(":", "_").replaceAll("~", "-");

export const cacheKey = (input: string, ssml: boolean) =>
  createHash("sha256").update([input, VOICE.name, String(AUDIO_CONFIG.speakingRate), ssml ? "ssml" : "text",
    `${AUDIO_CONFIG.audioEncoding}@${AUDIO_CONFIG.sampleRateHertz}`].join("\0")).digest("hex");

// 카드 pos("동", "명·동" …) → IPA. 정확히 같은 키, 없으면 첫 품사로 찾는다.
export function lookupIpa(h: Heteronyms, word: string, pos: string): string | undefined {
  const m = h[word.toLowerCase()];
  if (!m) return undefined;
  return m[pos] ?? m[pos.split("·")[0]!.trim()];
}

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export const phonemeSsml = (word: string, ipa: string) =>
  `<speak><phoneme alphabet="ipa" ph="${xmlEscape(ipa)}">${xmlEscape(word)}</phoneme></speak>`;

export function loadHeteronyms(path = HETERONYMS_JSON): Heteronyms {
  return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, "")).words;
}

export function clipsFor(card: any, h: Heteronyms): Clip[] {
  const dir = noteDir(card.id);
  const ipa = lookupIpa(h, card.word, card.pos);
  const mk = (kind: AudioKind, input: string, ssml: boolean): Clip =>
    ({ noteId: card.id, kind, input, ssml, rel: `${dir}/${kind}.mp3` });
  return [
    ipa ? mk("word", phonemeSsml(card.word, ipa), true) : mk("word", card.word, false),
    mk("ex1", card.examples[0].en, false),
    mk("ex2", card.examples[1].en, false),
  ];
}

export const estSeconds = (bytes: number) => (bytes * 8) / (KBPS * 1000);

function loadCards(only?: Set<string>, limit?: number): any[] {
  let cards = inputFiles().flatMap((f) => readJsonl(f).map(({ text }) => JSON.parse(text)));
  if (only) {
    const missing = [...only].filter((id) => !cards.some((c) => c.id === id));
    if (missing.length) throw new Error(`--only 에 없는 noteId: ${missing.join(", ")}`);
    cards = cards.filter((c) => only.has(c.id));
  }
  if (limit !== undefined) cards = cards.slice(0, limit);
  // 폴더 이름 충돌(예: a~1 과 a-1) 방지
  const seen = new Map<string, string>();
  for (const c of cards) {
    const d = noteDir(c.id);
    if (seen.has(d)) throw new Error(`폴더 이름 충돌: ${seen.get(d)} / ${c.id} → ${d}`);
    seen.set(d, c.id);
  }
  return cards;
}

function loadCache(): Record<string, CacheEntry> {
  return existsSync(CACHE_JSON) ? JSON.parse(readFileSync(CACHE_JSON, "utf8")) : {};
}
function saveCache(cache: Record<string, CacheEntry>) {
  const sorted = Object.fromEntries(Object.entries(cache).sort(([, a], [, b]) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
  writeFileSync(CACHE_JSON, JSON.stringify(sorted, null, 1) + "\n");
}

function apiKey(): string {
  const env = process.env.GOOGLE_TTS_API_KEY?.trim();
  if (env) return env;
  if (existsSync(KEY_FILE)) {
    const k = readFileSync(KEY_FILE, "utf8").trim();
    if (k) return k;
  }
  console.error("API 키가 없습니다. 환경변수 GOOGLE_TTS_API_KEY 를 두거나 tools/audio/.api-key 에 키 한 줄을 넣으세요(tools/audio/README.md).");
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function synthesize(key: string, clip: Clip): Promise<Buffer> {
  const body = JSON.stringify({ input: clip.ssml ? { ssml: clip.input } : { text: clip.input }, voice: VOICE, audioConfig: AUDIO_CONFIG });
  for (let attempt = 0; ; attempt++) {
    let status = 0, detail = "";
    try {
      const res = await fetch(`${ENDPOINT}?key=${encodeURIComponent(key)}`, {
        method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body,
      });
      status = res.status;
      if (res.ok) {
        const j = (await res.json()) as { audioContent?: string };
        if (!j.audioContent) throw new Error(`${clip.rel}: 응답에 audioContent 없음`);
        return Buffer.from(j.audioContent, "base64");
      }
      detail = (await res.text()).slice(0, 300);
      if (status !== 429 && status < 500) throw new Error(`${clip.rel}: HTTP ${status} ${detail}`);
    } catch (e) {
      if (status !== 0 && status !== 429 && status < 500) throw e; // 4xx 는 재시도하지 않는다
      detail ||= String(e);
    }
    if (attempt >= RETRIES) throw new Error(`${clip.rel}: 재시도 ${RETRIES}회 실패 (HTTP ${status || "네트워크"}) ${detail}`);
    const wait = 1000 * 2 ** attempt;
    console.warn(`  ${clip.rel}: HTTP ${status || "네트워크"} → ${wait}ms 뒤 재시도(${attempt + 1}/${RETRIES})`);
    await sleep(wait);
  }
}

interface Opts { dryRun: boolean; force: boolean; limit?: number; only?: Set<string> }

function parseArgs(args: string[]): Opts {
  const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
  const lim = opt("--limit");
  const only = opt("--only");
  if (lim !== undefined && !(Number(lim) >= 0)) throw new Error(`--limit 값이 숫자가 아님: ${lim}`);
  return {
    dryRun: args.includes("--dry-run"), force: args.includes("--force"),
    limit: lim === undefined ? undefined : Number(lim),
    only: only ? new Set(only.split(",").map((s) => s.trim()).filter(Boolean)) : undefined,
  };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const h = loadHeteronyms();
  const cards = loadCards(o.only, o.limit);
  const clips = cards.flatMap((c) => clipsFor(c, h));
  const cache = loadCache();

  const isFresh = (c: Clip) => {
    const e = cache[cacheKey(c.input, c.ssml)];
    return !o.force && e !== undefined && e.path === c.rel && existsSync(join(AUDIO_DIR, c.rel));
  };
  const todo = clips.filter((c) => !isFresh(c));
  const chars = (cs: Clip[]) => cs.reduce((s, c) => s + c.input.length, 0);
  const ssmlCount = clips.filter((c) => c.ssml).length;

  console.log(`노트 ${cards.length} · 클립 ${clips.length} (SSML phoneme ${ssmlCount}) · 총 글자 ${chars(clips)}`);
  console.log(`합성 필요 ${todo.length}건 / 글자 ${chars(todo)} · 캐시 건너뜀 ${clips.length - todo.length}건`);
  if (o.dryRun) {
    console.log(`(dry-run) API 요청 ${todo.length}건 예정, 호출하지 않음. 음색 ${VOICE.name}, 속도 ${AUDIO_CONFIG.speakingRate}`);
    if (ssmlCount) console.log("SSML 단어: " + clips.filter((c) => c.ssml).map((c) => c.noteId).join(", "));
    return;
  }

  let made = 0, done = 0, unsaved = 0;
  if (todo.length) {
    const key = apiKey();
    let next = 0, failed = false;
    const worker = async () => {
      while (!failed && next < todo.length) {
        const c = todo[next++]!;
        let buf: Buffer;
        try { buf = await synthesize(key, c); } catch (e) { failed = true; throw e; }
        const abs = join(AUDIO_DIR, c.rel);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, buf);
        // 같은 파일을 가리키던 옛 캐시 항목은 지운다(입력이 바뀐 경우)
        for (const [k, e] of Object.entries(cache)) if (e.path === c.rel) delete cache[k];
        cache[cacheKey(c.input, c.ssml)] = { path: c.rel, bytes: buf.length, created_at: new Date().toISOString() };
        made++; done++;
        if (++unsaved >= 50) { saveCache(cache); unsaved = 0; }
        console.log(`[${done}/${todo.length}] ${c.rel} ${buf.length}B`);
      }
    };
    // 한 건이라도 실패하면 남은 작업을 멈추고, 진행 중이던 요청까지 끝난 뒤 만든 것만 캐시에 남긴다
    const results = await Promise.allSettled(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
    saveCache(cache);
    const err = results.find((r) => r.status === "rejected");
    if (err) throw (err as PromiseRejectedResult).reason;
  }

  // 요약: 파일 크기로 길이 추정(32kbps CBR)
  let bytes = 0;
  const out: string[] = [];
  for (const c of clips) {
    const abs = join(AUDIO_DIR, c.rel);
    if (!existsSync(abs)) { out.push(`${c.rel} 파일 없음`); continue; }
    const b = statSync(abs).size;
    bytes += b;
    const s = estSeconds(b);
    if (s < MIN_SEC || s > MAX_SEC) out.push(`${c.rel} ${s.toFixed(2)}초`);
  }
  console.log(`\n요약: 노트 ${cards.length} · 클립 ${clips.length} · 새로 합성 ${made} · 건너뜀 ${clips.length - made}`);
  console.log(`총 글자 ${chars(clips)} (이번 요청 ${chars(todo)}) · 총 ${bytes}B (${(bytes / 1024 / 1024).toFixed(2)}MB)`);
  console.log(out.length ? `${MIN_SEC}~${MAX_SEC}초 범위 밖 ${out.length}건:\n  ` + out.join("\n  ") : `${MIN_SEC}~${MAX_SEC}초 범위 밖 0건`);
  console.log(`다음: npm run audio:map (${relative(ROOT, AUDIO_DIR)} → app/src/content/audioMap.ts)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); });
}
