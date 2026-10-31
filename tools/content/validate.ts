// 카드 JSONL 검증기. 사용법: npm run content:validate -- <files...>
// 실패 한 건 = "file:line word RULE_NAME message" 한 줄. 하나라도 있으면 종료 코드 1.
// 규칙: schema.ts(키·개수·enum·id·예문·힌트) + csv 존재 + 파일 간 id 중복. etymology=fact 고리는 별도 목록.
import { pathToFileURL } from "node:url";
import { makeCardSchema } from "../../app/src/content/schema.ts";
import { loadStages, loadTechniques, readJsonl, stageKey } from "./lib.ts";
import { assembleFront } from "./front.ts";

const REQUIRED = ["id", "word", "pos", "meanings", "target_type", "hooks", "hint1", "hint2",
  "examples", "collocations", "nuance", "derived"];

export interface Failure { file: string; line: number; word: string; rule: string; message: string }
export interface FactHook { file: string; line: number; word: string; hookId: string; text: string }
export interface Result { total: number; passed: number; failures: Failure[]; warnings: Failure[]; facts: FactHook[] }

export function validateFiles(files: string[], opts: { stagesCsv?: string } = {}): Result {
  const schema = makeCardSchema(loadTechniques().map((t) => t.id));
  const stages = loadStages(opts.stagesCsv);
  const failures: Failure[] = [];
  const warnings: Failure[] = [];
  const facts: FactHook[] = [];
  const seenId = new Map<string, string>(); // id → "file:line"
  let total = 0, passed = 0;

  for (const file of files) {
    for (const { line, text } of readJsonl(file)) {
      total++;
      const before = failures.length;
      const fail = (word: string, rule: string, message: string) =>
        failures.push({ file, line, word, rule, message });
      let raw: any;
      try { raw = JSON.parse(text); } catch (e) { fail("?", "JSON_PARSE", String(e)); continue; }
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) { fail("?", "KEYS", "객체 아님"); continue; }
      const word = typeof raw.word === "string" ? raw.word : "?";

      // 필수 키 누락은 KEYS 한 건으로만 알린다(필드별 잡음 방지)
      const missing = REQUIRED.filter((k) => !(k in raw));
      if (missing.length) fail(word, "KEYS", `키 없음: ${missing.join(", ")}`);
      else {
        const r = schema.safeParse(raw);
        if (!r.success) {
          for (const iss of r.error.issues) {
            if (iss.code === "unrecognized_keys") {
              fail(word, "KEYS", `허용되지 않은 키: ${iss.keys.join(", ")}`);
              continue;
            }
            const [rule, msg] = iss.message.includes("|") ? iss.message.split("|", 2) : ["SCHEMA", iss.message];
            fail(word, rule!, `${msg} (${iss.path.join(".") || "카드"})`);
          }
        }
      }

      if (typeof raw.word === "string" && !stages.has(raw.word) && !stages.has(stageKey(raw.word))) {
        fail(word, "WORD_NOT_IN_CSV", "word_stages.csv 에 없는 단어");
      }
      const ids = [raw.id, ...(Array.isArray(raw.hooks) ? raw.hooks.map((h: any) => h?.id) : [])];
      for (const id of ids) {
        if (typeof id !== "string") continue;
        const prev = seenId.get(id);
        if (prev) fail(word, "DUPLICATE_ID", `id ${id} 중복 (처음: ${prev})`);
        else seenId.set(id, `${file}:${line}`);
      }
      if (failures.length === before) {
        passed++;
        // 앞면 뜻 노출(D8)은 빌드가 scene 마스킹(실패 시 null)·단계 제외로 처리하므로 오류가 아니라 경고
        const front = assembleFront(schema.parse(raw));
        const warn = (rule: string, message: string) => warnings.push({ file, line, word, rule, message });
        if (front.sceneLeak.length) warn("SCENE_LEAKS_MEANING", `scene 에 '${front.sceneLeak.join("', '")}' 들어 있음 → 빌드가 ${front.scene === null ? "scene 을 null 로 처리(가려도 남음)" : "___ 로 가림"}`);
        for (const d of front.droppedHints) warn("HINTS_LEAK_MEANING", `hints ${d.kind} 에 '${d.leaks.join("', '")}' 들어 있음 → 빌드가 그 단계 제외`);
        if (front.hint1Leak.length) warn("HINT1_LEAKS_EXAMPLE", `hint1 에 '${front.hint1Leak.join("', '")}' 들어 있음`);
        for (const h of raw.hooks) if (h.etymology === "fact") facts.push({ file, line, word, hookId: h.id, text: h.text });
      }
    }
  }
  return { total, passed, failures, warnings, facts };
}

function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("사용법: npm run content:validate -- <jsonl...>");
    process.exit(2);
  }
  const { total, passed, failures, warnings, facts } = validateFiles(files);
  for (const f of failures) console.log(`${f.file}:${f.line} ${f.word} ${f.rule} ${f.message}`);
  for (const f of warnings) console.log(`경고 ${f.file}:${f.line} ${f.word} ${f.rule} ${f.message}`);
  if (facts.length) {
    console.log(`\n[etymology=fact 고리 ${facts.length}개 — 메인이 표본 사실 확인]`);
    for (const h of facts) console.log(`${h.hookId}\t${h.text}`);
  }
  console.log(`\n${passed}/${total} 통과, 실패 ${failures.length}건`);
  process.exit(failures.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
