/**
 * 진단 엔진(순수 함수, DB·UI 의존 없음). 전체구조 §2.3:
 *   1모수 로지스틱 P(앎) = σ(θ − b), b = note.difficulty_b(단계·★로 초기화).
 *   수준 선택 → 사전 분포 N(μ_수준, PRIOR_SD²). 10문항 적응 선택, '모르겠어요' = 오답.
 *
 * θ 추정 = EAP(사후 평균) — θ 격자 [−5, 5] 0.02 간격에서 사전 × 우도를 직접 적분.
 *   MAP 대신 EAP를 쓴 이유: 모두 맞히거나 모두 틀려도 유한한 값이 나오고, 격자라 수치가 안정적이다.
 * 문항 선택 = 현재 θ̂에서 피셔 정보량 P(1−P)가 가장 큰 문항 = |b − θ̂|가 가장 작은 문항.
 *   같은 b가 여럿이면 rng로 고른다(앱은 Math.random, 모의는 시드 난수). 이미 낸 문항은 다시 내지 않는다.
 * 분류(θ̂ 점추정 기준): P ≥ 0.9 → easy_pool, 0.4 ≤ P < 0.9 → 학습 대상, P < 0.4 → 나중.
 *   학습 대상 순서 = P 내림차순(아는 쪽에 가까운 단어 먼저: 첫 회차 성공률이 높고, 기획안 '40~90% 단어부터'와 맞는다).
 *   같은 P는 입력 순서(덱 → note 순) 유지.
 *   예외: 진단에서 틀린(또는 '모르겠어요') 단어는 P와 무관하게 학습 대상(easy_pool·나중으로 보내지 않음).
 */

/** 수준 = 덱 4개. 사전 평균 μ = 단계 − 1.5 = 그 단계 b의 중심(그 단계 단어의 절반쯤 아는 학생). */
export const DIAG_LEVELS = [
  { deckId: 'en:s0', name: '기초 점검', prior: -1.5 },
  { deckId: 'en:s1', name: '고1 필수', prior: -0.5 },
  { deckId: 'en:s2', name: '고2 핵심', prior: 0.5 },
  { deckId: 'en:s3', name: '고3·수능 실전', prior: 1.5 },
] as const;
export type DiagLevel = (typeof DIAG_LEVELS)[number];

/** 사전 표준편차: 수준 한 칸(=θ 1) 정도의 자기 선택 오차를 허용. */
export const PRIOR_SD = 1;
export const DIAG_ITEM_COUNT = 10;
export const P_TARGET_MIN = 0.4;
export const P_EASY_MIN = 0.9;

const GRID_MIN = -5;
const GRID_MAX = 5;
const GRID_STEP = 0.02;
const GRID: number[] = Array.from(
  { length: Math.round((GRID_MAX - GRID_MIN) / GRID_STEP) + 1 },
  (_, i) => GRID_MIN + i * GRID_STEP,
);

export const pKnow = (theta: number, b: number) => 1 / (1 + Math.exp(-(theta - b)));

export interface DiagPoolItem { noteId: string; b: number }
export interface DiagResponse { noteId: string; b: number; correct: boolean }

/** EAP 추정. sd = 사후 표준편차. */
export function estimateTheta(
  priorMean: number,
  responses: readonly DiagResponse[],
  priorSd: number = PRIOR_SD,
): { theta: number; sd: number } {
  // 로그 공간에서 계산 후 최댓값으로 정규화(언더플로 방지)
  const logw = GRID.map((t) => {
    let l = -((t - priorMean) ** 2) / (2 * priorSd * priorSd);
    for (const r of responses) {
      const p = pKnow(t, r.b);
      l += Math.log(r.correct ? p : 1 - p);
    }
    return l;
  });
  const max = Math.max(...logw);
  let sw = 0, s1 = 0, s2 = 0;
  for (let i = 0; i < GRID.length; i++) {
    const w = Math.exp(logw[i] - max);
    sw += w;
    s1 += w * GRID[i];
    s2 += w * GRID[i] * GRID[i];
  }
  const theta = s1 / sw;
  return { theta, sd: Math.sqrt(Math.max(0, s2 / sw - theta * theta)) };
}

/** 다음 문항: 안 낸 문항 중 |b − θ| 최소, 동률은 rng. 남은 문항이 없으면 null. */
export function nextItem<T extends DiagPoolItem>(
  pool: readonly T[],
  askedNoteIds: ReadonlySet<string>,
  theta: number,
  rng: () => number,
): T | null {
  let best = Infinity;
  let ties: T[] = [];
  for (const it of pool) {
    if (askedNoteIds.has(it.noteId)) continue;
    const d = Math.abs(it.b - theta);
    if (d < best - 1e-9) { best = d; ties = [it]; }
    else if (d <= best + 1e-9) ties.push(it);
  }
  if (ties.length === 0) return null;
  return ties[Math.min(ties.length - 1, Math.floor(rng() * ties.length))];
}

export interface Classified {
  /** 학습 대상: P 내림차순. */
  targets: { noteId: string; p: number }[];
  easy: string[];
  later: string[];
}

/** notes 순서 = 덱 → note 순(동률 정렬 기준). */
export function classifyNotes(
  notes: readonly DiagPoolItem[],
  theta: number,
  responses: readonly DiagResponse[],
): Classified {
  const missed = new Set(responses.filter((r) => !r.correct).map((r) => r.noteId));
  const targets: { noteId: string; p: number; i: number }[] = [];
  const easy: string[] = [];
  const later: string[] = [];
  notes.forEach((n, i) => {
    const p = pKnow(theta, n.b);
    if (p >= P_EASY_MIN && !missed.has(n.noteId)) easy.push(n.noteId);
    else if (p >= P_TARGET_MIN || missed.has(n.noteId)) targets.push({ noteId: n.noteId, p, i });
    else later.push(n.noteId);
  });
  targets.sort((a, b) => b.p - a.p || a.i - b.i);
  return { targets: targets.map(({ noteId, p }) => ({ noteId, p })), easy, later };
}

/** 모의/테스트용: 사전 평균과 응답 함수로 10문항 진단 전체를 돌린다. */
export function runDiagnosis(
  pool: readonly DiagPoolItem[],
  priorMean: number,
  answer: (item: DiagPoolItem) => boolean,
  rng: () => number,
  items: number = DIAG_ITEM_COUNT,
  priorSd: number = PRIOR_SD,
): { theta: number; sd: number; responses: DiagResponse[] } {
  const responses: DiagResponse[] = [];
  const asked = new Set<string>();
  let est = { theta: priorMean, sd: priorSd };
  for (let k = 0; k < items; k++) {
    const it = nextItem(pool, asked, est.theta, rng);
    if (!it) break;
    asked.add(it.noteId);
    responses.push({ noteId: it.noteId, b: it.b, correct: answer(it) });
    est = estimateTheta(priorMean, responses, priorSd);
  }
  return { ...est, responses };
}
