import { classifyNotes, estimateTheta, nextItem, pKnow, runDiagnosis, type DiagPoolItem } from './diagnosis';
import { mulberry32 } from './sim';

const pool: DiagPoolItem[] = [-2, -1, -0.5, 0, 0.5, 1, 2].flatMap((b, i) =>
  [0, 1].map((k) => ({ noteId: `n${i}-${k}`, b })));

describe('진단 엔진', () => {
  it('P = σ(θ − b)', () => {
    expect(pKnow(0, 0)).toBeCloseTo(0.5);
    expect(pKnow(2, 0)).toBeCloseTo(1 / (1 + Math.exp(-2)));
  });

  it('응답이 없으면 EAP = 사전 평균, 맞히면 오르고 틀리면 내려간다', () => {
    expect(estimateTheta(0.5, []).theta).toBeCloseTo(0.5, 3);
    expect(estimateTheta(0.5, []).sd).toBeCloseTo(1, 2);
    const up = estimateTheta(0, [{ noteId: 'a', b: 0, correct: true }]);
    const down = estimateTheta(0, [{ noteId: 'a', b: 0, correct: false }]);
    expect(up.theta).toBeGreaterThan(0);
    expect(down.theta).toBeCloseTo(-up.theta, 6);
    expect(up.sd).toBeLessThan(1);
    // 전부 맞혀도 유한
    const all = estimateTheta(0, pool.map((p) => ({ ...p, correct: true })));
    expect(Number.isFinite(all.theta)).toBe(true);
  });

  it('다음 문항 = θ에 가장 가까운 b, 이미 낸 문항은 다시 내지 않는다', () => {
    const rng = mulberry32(1);
    const a = nextItem(pool, new Set(), 0.45, rng)!;
    expect(a.b).toBe(0.5);
    const b = nextItem(pool, new Set(['n4-0', 'n4-1']), 0.45, rng)!;
    expect(b.b).toBe(0);
    expect(nextItem(pool, new Set(pool.map((p) => p.noteId)), 0, rng)).toBeNull();
  });

  it('10문항 진단: 중복 없음, 진행할수록 SD 감소', () => {
    const r = runDiagnosis(pool, 0, (it) => it.b < 0.7, mulberry32(3));
    expect(r.responses).toHaveLength(10);
    expect(new Set(r.responses.map((x) => x.noteId)).size).toBe(10);
    expect(r.sd).toBeLessThan(0.75);
  });

  it('분류: ≥0.9 easy, 0.4~0.9 학습 대상(P 내림차순), <0.4 나중, 틀린 단어는 항상 학습 대상', () => {
    const notes: DiagPoolItem[] = [
      { noteId: 'hard', b: 2 }, { noteId: 'mid2', b: 0.5 }, { noteId: 'easy', b: -3 },
      { noteId: 'mid1', b: 0 }, { noteId: 'missedEasy', b: -3 }, { noteId: 'missedHard', b: 3 },
    ];
    const c = classifyNotes(notes, 0.5, [
      { noteId: 'missedEasy', b: -3, correct: false }, { noteId: 'missedHard', b: 3, correct: false },
    ]);
    expect(c.easy).toEqual(['easy']);
    expect(c.later).toEqual(['hard']);
    expect(c.targets.map((t) => t.noteId)).toEqual(['missedEasy', 'mid1', 'mid2', 'missedHard']);
    for (let i = 1; i < c.targets.length; i++) expect(c.targets[i - 1].p).toBeGreaterThanOrEqual(c.targets[i].p);
  });
});
