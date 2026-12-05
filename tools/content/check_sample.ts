// 일회성 점검: 변환 표본 jsonl 의 앞면 뜻 노출(assembleFront 와 같은 규칙)을 센다. 사용법: tsx tools/content/check_sample.ts <file>
import { readFileSync } from "node:fs";
import { assembleFront, frontLeaks } from "./front.ts";

const file = process.argv[2];
let sceneNull = 0, hint1Leak = 0, dropped = 0;
for (const line of readFileSync(file, "utf8").split("\n").filter((l) => l.trim())) {
  const c = JSON.parse(line);
  const f = assembleFront(c);
  const h1 = frontLeaks(c.hint1, c);
  if (f.scene === null) { sceneNull++; console.log("장면 뺌", c.word, "|", f.sceneLeak.join(",")); }
  if (h1.length) { hint1Leak++; console.log("실마리 노출", c.word, "|", c.hint1, "|", h1.join(",")); }
  if (f.droppedHints.length) { dropped++; console.log("힌트 단계 뺌", c.word, JSON.stringify(f.droppedHints)); }
}
console.log(`장면 뺌 ${sceneNull} / 실마리 노출 ${hint1Leak} / 힌트 단계 뺌 ${dropped}`);
