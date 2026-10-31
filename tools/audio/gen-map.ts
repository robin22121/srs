// app/assets/audio/<noteId 파일명화>/{word,ex1,ex2}.mp3 를 훑어 app/src/content/audioMap.ts 를 만든다.
// 사용법: npm run audio:map
// 폴더 이름은 되돌릴 수 없어(living_room 의 '_' 등) 카드 입력의 noteId 로 폴더를 찾는다. 카드에 없는 폴더는 경고만.
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, readJsonl } from "../content/lib.ts";
import { inputFiles } from "../content/build.ts";
import { AUDIO_DIR, noteDir, type AudioKind } from "./tts.ts";

const OUT = resolve(ROOT, "app/src/content/audioMap.ts");
const KINDS: AudioKind[] = ["word", "ex1", "ex2"];

export function renderMap(entries: [string, AudioKind[]][]): string {
  const lines = entries.map(([id, kinds]) => {
    const dir = noteDir(id);
    const parts = kinds.map((k) => `${k}: require(${JSON.stringify(`../../assets/audio/${dir}/${k}.mp3`)})`);
    return `  ${JSON.stringify(id)}: { ${parts.join(", ")} },`;
  });
  return [
    "// 생성 파일 — tools/audio/gen-map.ts 가 만든다. 손으로 고치지 않는다.",
    "export type AudioKind = 'word' | 'ex1' | 'ex2';",
    lines.length
      ? `export const audioMap: Record<string, Partial<Record<AudioKind, number>>> = {\n${lines.join("\n")}\n};`
      : "export const audioMap: Record<string, Partial<Record<AudioKind, number>>> = {};",
    "",
  ].join("\n");
}

function main() {
  const ids = inputFiles().flatMap((f) => readJsonl(f).map(({ text }) => JSON.parse(text).id as string)).sort();
  const byDir = new Map(ids.map((id) => [noteDir(id), id]));
  const entries: [string, AudioKind[]][] = [];
  const orphans: string[] = [];
  const dirs = existsSync(AUDIO_DIR) ? readdirSync(AUDIO_DIR).filter((d) => statSync(join(AUDIO_DIR, d)).isDirectory()) : [];
  for (const d of dirs) if (!byDir.has(d)) orphans.push(d);
  for (const id of ids) {
    const dir = join(AUDIO_DIR, noteDir(id));
    if (!existsSync(dir)) continue;
    const kinds = KINDS.filter((k) => existsSync(join(dir, `${k}.mp3`)));
    if (kinds.length) entries.push([id, kinds]);
  }
  writeFileSync(OUT, renderMap(entries));
  const clips = entries.reduce((s, [, k]) => s + k.length, 0);
  const partial = entries.filter(([, k]) => k.length < KINDS.length).map(([id]) => id);
  console.log(`audioMap.ts: 노트 ${entries.length} · 클립 ${clips}`);
  if (partial.length) console.log(`클립이 3개가 안 되는 노트 ${partial.length}: ${partial.join(", ")}`);
  if (orphans.length) console.warn(`카드에 없는 폴더 ${orphans.length}(맵에서 뺌): ${orphans.join(", ")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
