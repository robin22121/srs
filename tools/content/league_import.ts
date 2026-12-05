// 리그 DB(읽기 전용) → 앱 카드 초안 표본 30단어. 계획서 docs/work-plans/2026-12-05-리그-앱카드-변환.md V-2~V-6.
// 사용: npm run content:league-sample [-- <league.db 경로>] [--final <최종 판정 csv>]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ROOT, readJsonl } from "./lib.ts";

export const DEFAULT_DB = "/Users/gim-yeonho/w/srs/content/english/league/db/league.db";
export const OUT_DIR = resolve(ROOT, "content/english/league_import");
export type Lane = "sound" | "scene" | "origin";
const LANE_ORDER: Lane[] = ["sound", "scene", "origin"];
const TECHNIQUE: Record<Lane, string> = { sound: "keyword_sound", scene: "visualization", origin: "root_affix" };

// 한 단어의 (암기법 + 판정) 한 줄
export interface Row {
  round: number; session: string; word: string; lane: Lane;
  link: string; scene: string; image_prompt: string; fact_source: string;
  uses_real_ip: number; ip_note: string | null;
  points: number; rank: number; flag: string | null;
}
export interface Selection {
  hooks: Row[];            // 첫 고리가 맨 앞
  filledByRank2: boolean;
  swappedForRealIp: boolean;
  firstReason: string;
  excluded?: string;       // 표본에서 뺀 이유
}

// 실격·중복 판단: 0점이거나 flag 에 "중복"·"실격" 이 들어 있으면 제외(판정자 메모만 있는 것은 포함)
export function isEligible(r: Row): boolean {
  return r.points !== 0 && !/중복|실격/.test(r.flag ?? "");
}

const byRound = (a: Row, b: Row) => a.round - b.round || a.session.localeCompare(b.session);

// 회차별 1위(통과한 것)를 모으고, 2개 미만이면 통과한 2위로 채운다. 최대 3개.
export function collectHooks(rows: Row[]): { hooks: Row[]; filledByRank2: boolean } {
  const ok = rows.filter(isEligible);
  const hooks = ok.filter((r) => r.rank === 1).sort(byRound).slice(0, 3);
  let filled = false;
  if (hooks.length < 2) {
    for (const r of ok.filter((x) => x.rank === 2).sort(byRound)) {
      if (hooks.length >= 2) break;
      hooks.push(r);
      filled = true;
    }
  }
  return { hooks: hooks.sort(byRound), filledByRank2: filled };
}

// 첫 고리 우선순위: 실존 소재 아님 > sound > scene > origin > 나중 회차. 작을수록 먼저.
export function firstCompare(a: Row, b: Row): number {
  return a.uses_real_ip - b.uses_real_ip
    || LANE_ORDER.indexOf(a.lane) - LANE_ORDER.indexOf(b.lane)
    || b.round - a.round;
}

export function orderHooks(hooks: Row[]): Row[] {
  const first = [...hooks].sort(firstCompare)[0]!;
  return [first, ...hooks.filter((h) => h !== first).sort(byRound)];
}

// 한 단어의 모든 판정 행 → 고른 고리. 실존 소재 조건(V-4)까지 적용.
export function selectHooks(rows: Row[]): Selection {
  const { hooks, filledByRank2 } = collectHooks(rows);
  if (hooks.length < 2) return { hooks, filledByRank2, swappedForRealIp: false, firstReason: "", excluded: "통과한 고리가 2개 미만" };
  let chosen = hooks;
  let swapped = false;
  if (chosen.every((h) => h.uses_real_ip === 1)) {
    const alt = rows
      .filter((r) => isEligible(r) && r.rank <= 2 && r.uses_real_ip !== 1 && !chosen.includes(r))
      .sort((a, b) => a.rank - b.rank || LANE_ORDER.indexOf(a.lane) - LANE_ORDER.indexOf(b.lane) || b.round - a.round)[0];
    if (!alt) return { hooks: chosen, filledByRank2, swappedForRealIp: false, firstReason: "", excluded: "고리가 전부 실존 소재이고 바꿀 고리 없음" };
    // 첫 고리 우선순위가 가장 낮은 것을 바꾼다
    const sorted = [...chosen].sort(firstCompare);
    sorted[sorted.length - 1] = alt;
    chosen = sorted.sort(byRound);
    swapped = true;
  }
  const ordered = orderHooks(chosen);
  const f = ordered[0]!;
  const firstReason = `${f.uses_real_ip ? "실존 소재" : "실존 소재 아님"} → ${f.lane} → ${f.round}회차`;
  return { hooks: ordered, filledByRank2, swappedForRealIp: swapped, firstReason };
}

// 앞면 장면 문장으로도 쓰이므로 앱 고리의 image_prompt 는 리그 scene(한글). 비었거나 한글이 없으면 리그 image_prompt.
export const sceneUsable = (r: Row) => /[가-힣]/.test(r.scene ?? "");

// 새 고리 id: 기존 카드 고리 id 중 가장 큰 #h 번호 + 1 부터 차례로(옛 id 가 새 고리를 가리키지 않게)
export function newHookIds(word: string, existing: { id: string }[], count: number): string[] {
  const max = Math.max(0, ...existing.map((h) => Number(/#h(\d+)$/.exec(h.id)?.[1] ?? 0)));
  const base = `en:w:${word.trim().toLowerCase().replaceAll(" ", "_")}`;
  return Array.from({ length: count }, (_, i) => `${base}#h${max + 1 + i}`);
}

// 앱 카드의 고리 객체
export function toAppHook(r: Row, id: string) {
  return {
    id,
    technique: TECHNIQUE[r.lane],
    text: r.link,
    image_prompt: sceneUsable(r) ? r.scene : r.image_prompt,
    etymology: r.lane === "origin" && r.fact_source.trim() !== "" ? "fact" : "none",
  };
}

export function toDraftCard(card: Record<string, unknown>, hooks: Row[]) {
  const ids = newHookIds(card.word as string, (card.hooks as { id: string }[]) ?? [], hooks.length);
  const out: Record<string, unknown> = { ...card, hooks: hooks.map((h, i) => toAppHook(h, ids[i]!)), hint1: "", hint2: "" };
  if (!hooks.some((h) => h.lane === "origin")) delete out.roots;
  if ("batch" in card) out.batch = "league-sample-030";
  return out;
}

// 표본 후보: 앱 카드 순서에서, 세 회차 판정이 모두 있는 단어만 모아 인덱스 0,3,6,…
export function sampleCandidates(appWords: string[], judged: Map<string, Set<number>>, step = 3): string[] {
  const all = appWords.filter((w) => [1, 2, 3].every((r) => judged.get(w)?.has(r)));
  return all.filter((_, i) => i % step === 0);
}

// 최종 판정 한 줄: first/second/third 는 "회차:세션", 비어 있을 수 있음
export interface FinalRow { word: string; verdict: string; picks: string[] }

// 따옴표·쉼표·줄바꿈을 아는 최소 CSV 파서(BOM 허용)
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); cell = ""; out.push(row); row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim() !== ""));
}

export function parseFinal(text: string): FinalRow[] {
  const [head, ...body] = parseCsv(text);
  const col = (r: string[], name: string) => (r[head!.indexOf(name)] ?? "").trim();
  return body.map((r) => ({
    word: col(r, "word"),
    verdict: col(r, "verdict"),
    picks: ["first", "second", "third"].map((k) => col(r, k)).filter((x) => x !== ""),
  }));
}

// 최종 판정 순서(first, second, third; 빈 칸은 건너뜀)대로 리그 행을 고른다. DB 에 없으면 오류.
export function selectFinal(rows: Row[], fin: FinalRow): Row[] {
  return fin.picks.map((p) => {
    const [round, session] = p.split(":");
    const r = rows.find((x) => x.word === fin.word && String(x.round) === round && x.session === session);
    if (!r) throw new Error(`최종 판정 행이 DB 에 없음: ${fin.word} ${p}`);
    return r;
  });
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

function main() {
  const args = process.argv.slice(2);
  const fi = args.indexOf("--final");
  const finalPath = fi >= 0 ? args.splice(fi, 2)[1] : undefined;
  if (fi >= 0 && !finalPath) throw new Error("--final 뒤에 csv 경로가 필요함");
  const finals = finalPath ? parseFinal(readFileSync(resolve(ROOT, finalPath), "utf8")) : undefined;
  const dbPath = args[0] ?? DEFAULT_DB;
  const db = new DatabaseSync(dbPath, { readOnly: true });

  const files = [resolve(ROOT, "content/english/p1/cards.jsonl")];
  const p2 = resolve(ROOT, "content/english/p2/validated");
  if (existsSync(p2)) files.push(...readdirSync(p2).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join(p2, f)));
  const cards: Record<string, any>[] = files.flatMap((f) => readJsonl(f).map((x) => JSON.parse(x.text)));
  const cardOf = new Map(cards.map((c) => [c.word as string, c]));

  const judged = new Map<string, Set<number>>();
  for (const r of db.prepare("SELECT DISTINCT word, round FROM score").all() as { word: string; round: number }[]) {
    if (!judged.has(r.word)) judged.set(r.word, new Set());
    judged.get(r.word)!.add(r.round);
  }
  const candidates = sampleCandidates(cards.map((c) => c.word), judged);

  const q = db.prepare(
    `SELECT m.round, m.session, m.word, m.lane, m.link, m.scene, m.image_prompt, m.fact_source, m.uses_real_ip, m.ip_note,
            s.points, s.rank, s.flag
     FROM mnemonic m JOIN score s ON s.round = m.round AND s.word = m.word AND s.session = m.session
     WHERE m.word = ?`,
  );

  const draft: string[] = [];
  const picks: string[] = [(finals ? "verdict," : "") + "word,picked_hooks,first_reason,real_ip_hooks,excluded_note,gen_prompts"];
  let englishScene = 0;
  const firstLanes: Record<Lane, number> = { sound: 0, scene: 0, origin: 0 };
  let realIpHooks = 0, filled = 0, count = 0;
  const dropped: string[] = [];

  const targets = finals ? finals.map((f) => f.word) : candidates;
  for (const word of targets) {
    if (count >= 30) break;
    const rows = q.all(word) as unknown as Row[];
    const fin = finals?.find((f) => f.word === word);
    let sel: Selection;
    if (fin) {
      const hooks = selectFinal(rows, fin);
      const allIp = hooks.length > 0 && hooks.every((h) => h.uses_real_ip === 1);
      const f = hooks[0];
      sel = {
        hooks, filledByRank2: false, swappedForRealIp: false,
        firstReason: f ? `${f.uses_real_ip ? "실존 소재" : "실존 소재 아님"} → ${f.lane} → ${f.round}회차${allIp ? " [경고: 고리가 전부 실존 소재]" : ""}` : "",
        excluded: hooks.length < 1 ? "최종 판정에 고리 없음" : undefined,
      };
    } else sel = selectHooks(rows);
    const vcell = fin ? [fin.verdict] : [];
    if (sel.excluded) {
      dropped.push(`${word} (${sel.excluded})`);
      picks.push([...vcell, word, "", "", "", `표본에서 뺌: ${sel.excluded}`].map(csvCell).join(","));
      continue;
    }
    count++;
    const card = cardOf.get(word)!;
    const ids = newHookIds(word, card.hooks ?? [], sel.hooks.length);
    draft.push(JSON.stringify(toDraftCard(card, sel.hooks)));
    firstLanes[sel.hooks[0]!.lane]++;
    const ipHooks = sel.hooks.filter((h) => h.uses_real_ip === 1);
    realIpHooks += ipHooks.length;
    if (sel.filledByRank2) filled++;
    const engHooks = sel.hooks.filter((h) => !sceneUsable(h));
    englishScene += engHooks.length;
    const notes = [
      sel.filledByRank2 ? "2위로 채움" : "",
      sel.swappedForRealIp ? "실존 소재 없는 고리로 하나 바꿈" : "",
      engHooks.length ? `장면 영어: ${engHooks.map((h) => ids[sel.hooks.indexOf(h)]).join(",")}` : "",
    ].filter(Boolean).join("; ");
    picks.push([
      ...vcell,
      word,
      sel.hooks.map((h, i) => `${ids[i]}=${h.round}:${h.session}:${h.lane}:${h.rank}`).join(";"),
      sel.firstReason,
      ipHooks.map((h) => `${ids[sel.hooks.indexOf(h)]}=${h.ip_note ?? ""}`).join(";"),
      notes,
      sel.hooks.map((h, i) => `${ids[i]}=${h.image_prompt}`).join(" ;; "),
    ].map(csvCell).join(","));
  }
  db.close();

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, "sample-030.draft.jsonl"), draft.join("\n") + "\n");
  writeFileSync(join(OUT_DIR, "sample-030.picks.csv"), "﻿" + picks.join("\n") + "\n");

  console.log(`표본 수: ${count}`);
  console.log(`첫 고리 길 분포: sound ${firstLanes.sound} / scene ${firstLanes.scene} / origin ${firstLanes.origin}`);
  console.log(`실존 소재 고리 수: ${realIpHooks}`);
  console.log(`2위로 채운 단어 수: ${filled}`);
  console.log(`장면이 영어로 남은 고리 수: ${englishScene}`);
  console.log(`뺀 단어: ${dropped.length ? dropped.join(", ") : "없음"}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) main();
