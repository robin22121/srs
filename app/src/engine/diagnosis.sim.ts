/// <reference types="node" />
/**
 * W7 진단 모의(tsx로 실행: `npm run sim:diag`). 문항 풀 = app/assets/content/content.db(먼저 루트에서 `npm run content:build`).
 * 모의 학생: 수준을 고르게(4개 중 무작위) 고르고, 참 θ ~ N(μ_수준, PRIOR_SD²) — 사전 분포가 맞게 설정된 경우.
 * 응답: P(맞힘) = σ(θ − b) (1모수 모델 그대로, 찍기 없음 = '모르겠어요'를 누름).
 * 판정: 10문항 후 |θ̂ − θ| ≤ 0.5 인 비율. 결과는 diagnosis-sim-report.txt에도 쓴다.
 */
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIAG_LEVELS, PRIOR_SD, pKnow, runDiagnosis, type DiagPoolItem } from './diagnosis';
import { mulberry32 } from './sim';

const N = 1000;
const SEED = 7;
const TOL = 0.5;

function gauss(rng: () => number) {
  const u = Math.max(rng(), 1e-12), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function simulate(pool: readonly DiagPoolItem[], items: number, priorSd = PRIOR_SD, seed = SEED) {
  const rng = mulberry32(seed);
  let ok = 0, sumAbs = 0;
  const byLevel = DIAG_LEVELS.map(() => ({ n: 0, ok: 0 }));
  for (let s = 0; s < N; s++) {
    const li = Math.floor(rng() * DIAG_LEVELS.length);
    const mu = DIAG_LEVELS[li].prior;
    const truth = mu + priorSd * gauss(rng);
    const r = runDiagnosis(pool, mu, (it) => rng() < pKnow(truth, it.b), rng, items, priorSd);
    const err = Math.abs(r.theta - truth);
    sumAbs += err;
    byLevel[li].n++;
    if (err <= TOL) { ok++; byLevel[li].ok++; }
  }
  return { rate: ok / N, mae: sumAbs / N, byLevel };
}

const dbPath = join(__dirname, '../../assets/content/content.db');
const db = new DatabaseSync(dbPath, { readOnly: true });
const current = db
  .prepare('SELECT d.note_id AS noteId, n.difficulty_b AS b FROM diag_item d JOIN note n ON n.id = d.note_id ORDER BY n.id')
  .all() as unknown as DiagPoolItem[];
const bs = current.map((x) => x.b);

// 비교용 합성 풀: 설계 전체 범위(단계 0~3 × ★1~3, b = −1.5 + 단계 + (2 − ★)×0.25), 칸마다 30개
const full: DiagPoolItem[] = [];
for (let st = 0; st <= 3; st++)
  for (let star = 1; star <= 3; star++)
    for (let k = 0; k < 30; k++) full.push({ noteId: `s${st}-${star}-${k}`, b: -1.5 + st + (2 - star) * 0.25 });

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const lines: string[] = [];
const out = (s: string) => { lines.push(s); console.log(s); };

out(`W7 진단 모의: 학생 ${N}명, seed ${SEED}, 판정 |θ̂−θ| ≤ ${TOL}, 사전 N(μ_수준, ${PRIOR_SD}²), EAP 격자`);
out(`현재 풀: content.db 진단 문항 ${current.length}개, b 범위 [${Math.min(...bs)}, ${Math.max(...bs)}]`);
const main = simulate(current, 10);
out(`[판정] 현재 풀, 10문항: ±${TOL} 이내 ${pct(main.rate)} (평균 절대오차 ${main.mae.toFixed(3)})`);
out(`  수준별: ${main.byLevel.map((l, i) => `${DIAG_LEVELS[i].name} ${pct(l.ok / l.n)}(${l.n})`).join(' · ')}`);
out('');
out('참고(판정 아님):');
out(`  문항 0개(사전만):           ${pct(simulate(current, 0).rate)}`);
const f10 = simulate(full, 10);
out(`  합성 전체 범위 풀, 10문항:  ${pct(f10.rate)} (MAE ${f10.mae.toFixed(3)})`);
out(`  합성 풀, 10문항, 사전 SD 0.5(학생도 SD 0.5): ${pct(simulate(full, 10, 0.5).rate)}`);
for (const k of [20, 30, 40, 50]) out(`  합성 풀, ${k}문항:            ${pct(simulate(full, k).rate)}`);
out('  이론: 1모수(기울기 1) 문항 정보량 ≤ 0.25 → 10문항 사후 SD ≥ 1/√(1/SD₀² + 2.5). SD₀=1이면 ≈0.53 → ±0.5 이내 ≈65%.');

writeFileSync(join(__dirname, 'diagnosis-sim-report.txt'), lines.join('\n') + '\n', 'utf8');
