// validate.ts · build.ts 공용: 저장소 경로, techniques.json, word_stages.csv, jsonl 읽기
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const TECHNIQUES_JSON = resolve(ROOT, "knowledge/techniques/techniques.json");
export const STAGES_CSV = resolve(ROOT, "data/vocab/word_stages.csv");

export interface Technique { id: string; name_ko: string; principle: string }

export function loadTechniques(): Technique[] {
  const j = JSON.parse(readFileSync(TECHNIQUES_JSON, "utf8").replace(/^﻿/, ""));
  return j.techniques;
}

// 따옴표를 지원하는 최소 CSV 파서
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ""])));
}

export interface StageRow {
  word: string; stage: number; stars: number; exam_count: number; family_head: string;
}

// word → 행. 카드의 "living room" 은 공백을 뺀 키로도 찾는다(csv 는 livingroom).
export function loadStages(path = STAGES_CSV): Map<string, StageRow> {
  const m = new Map<string, StageRow>();
  for (const r of parseCsv(readFileSync(path, "utf8"))) {
    m.set(r.word!, { word: r.word!, stage: Number(r.stage), stars: Number(r.stars), exam_count: Number(r.exam_count), family_head: r.family_head ?? "" });
  }
  return m;
}
export const stageKey = (word: string) => word.toLowerCase().replaceAll(" ", "");

// 읽어서 거른 앞면 목록(content/english/front_scene_block.csv, 넷째 열 target = scene|hint1). 파일이 없으면 빈 목록.
export const SCENE_BLOCK_CSV = resolve(ROOT, "content/english/front_scene_block.csv");
export function loadFrontBlock(path = SCENE_BLOCK_CSV): { scene: Set<string>; hint1: Set<string>; words: Set<string>; raw: string } {
  const out = { scene: new Set<string>(), hint1: new Set<string>(), words: new Set<string>(), raw: "" };
  if (!existsSync(path)) return out;
  out.raw = readFileSync(path, "utf8");
  for (const r of parseCsv(out.raw)) {
    if (r.target !== "scene" && r.target !== "hint1") throw new Error(`front_scene_block.csv: '${r.word}' 의 target 이 scene·hint1 이 아님: '${r.target}'`);
    out[r.target].add(r.word!);
    out.words.add(r.word!);
  }
  return out;
}

export function readJsonl(path: string): { line: number; text: string }[] {
  return readFileSync(path, "utf8").replace(/^﻿/, "").split(/\r?\n/)
    .map((text, i) => ({ line: i + 1, text }))
    .filter((x) => x.text.trim() !== "");
}
