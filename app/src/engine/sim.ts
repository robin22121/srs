/**
 * 모의 학습(검증용): 200장 × 60일, 단순 학습자 모델 + 시드 고정 난수.
 * 학습자 모델(엔진과 독립): 카드마다 숨은 기억 안정도 S(일)와 쉬움 k∈[0.5,1.8].
 *   회상 확률 p = 0.9^(경과일/S). 맞히면 S *= 1+1.5k, 틀리면 S = max(0.5, 0.4S)(정답을 봤으므로 다시 앎).
 *   처음 보는 카드: 25% 확률로 이미 앎(S=4k), 아니면 첫 노출 뒤 S=k.
 *   easy_pool 카드(진단 Easy): S=60k.
 * learner='intro'(기본, 새 카드 면 C0): 학습 회차 = buildStudyQueue(소개·확인). 위 모델에 다음만 더한다.
 *   소개(기록 없음) = 첫 노출(위 '처음 보는 카드' 규칙으로 S 시작). 확인(기록) = 평가를 고정 분포로 뽑고 S 는 바꾸지 않는다.
 *   복습 면의 덮인 칸: 알았는데 힌트를 안 쓴 평가도 COVER_OPEN_P 확률로 칸을 열어 '힌트 쓴 뒤'(Hard).
 * learner='old': 소개·확인 없이 새 카드도 바로 평가(새 카드 면 이전 모델).
 * layers=true: 단어마다 뜻·빈칸·유의어 카드 3장. 층 카드는 앱의 eligibleCards 규칙(뜻 카드 상자 ≥ 열림 상자: 빈칸 2, 유의어 3)으로
 *   새 카드로 열린다. 층 카드의 기억값(S·쉬움·마지막 본 시각)은 그 단어 뜻 카드와 공유한다고 단순 가정한다.
 */
import { mapRating, Rating, type SwipeAnswer } from './rules';
import { applyReview, newUserCard, type ReviewLogRow, type UserCard } from './review';
import { buildSession, noteOfCardId } from './queue';
import { buildStudyQueue, eligibleCards, INTRO_GAP } from '../screens/study/session';
import type { Card } from '../db/content';
import type { UserCard as DbUserCard } from '../db/user';

/** 확인 항목의 평가 분포(C0 가정): 몰랐다 / 힌트 쓴 뒤 알았다 / 힌트 없이 알았다. 정답 확률 = 1 - 몰랐다. */
export const CHECK_DIST = { again: 0.15, hard: 0.25, good: 0.6 } as const;
/** 복습 면에서 덮인 칸(장면·실마리)을 여는 확률(C0 가정). 열면 '힌트 쓴 뒤'. */
export const COVER_OPEN_P = 0.3;

type SimRating = ReturnType<typeof mapRating>;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimOptions {
  cards?: number;
  days?: number;
  newPerDay?: number;
  easyPoolCards?: number;
  seed?: number;
  /** 학습자 모델: intro(소개·확인·덮인 칸, 기본) / old(새 카드 면 이전). */
  learner?: 'intro' | 'old';
  /** 단어당 층 카드(빈칸·유의어)도 넣는다. 기본 꺼짐(뜻 카드만). */
  layers?: boolean;
}

export interface DayStat {
  day: number;
  total: number;
  due: number;
  fresh: number;
  pool: number;
  again: number;
  /** 그 회차에서 같은 단어(note)의 카드 쌍 수(한 단어 k장이면 k(k-1)/2). */
  samePairs: number;
}

export interface SimResult {
  days: DayStat[];
  /** 주 끝 시점 분포: [new, easy_pool, box1, box2, box3, box4] */
  weekly: { week: number; dayEnd: number; dist: number[] }[];
  logs: ReviewLogRow[];
  cards: Map<string, UserCard>;
}

const DAY_MS = 86_400_000;
const START = Date.UTC(2026, 0, 5, 9, 0, 0);

export function simulate(opts: SimOptions = {}): SimResult {
  const N = opts.cards ?? 200;
  const D = opts.days ?? 60;
  const rng = mulberry32(opts.seed ?? 42);
  let seq = 0;
  const uuid = () => `sim-${(++seq).toString().padStart(8, '0')}`;

  const intro = (opts.learner ?? 'intro') === 'intro';
  const layers = opts.layers ?? false;
  const ids = Array.from({ length: N }, (_, i) => `c${String(i).padStart(3, '0')}:meaning_recall`);
  // 카드 정의(앱의 eligibleCards 입력). layers 꺼짐이면 뜻 카드뿐.
  const defs: Card[] = ids.flatMap((id) => {
    const note = noteOfCardId(id);
    const kinds: [string, string, number][] = layers
      ? [['meaning_recall', 'meaning', 1], ['example_cloze', 'example', 2], ['nuance_choice', 'nuance', 3]]
      : [['meaning_recall', 'meaning', 1]];
    return kinds.map(([template, layer, unlock_box]) => ({ id: `${note}:${template}`, note_id: note, template, layer, unlock_box }));
  });
  const cards = new Map<string, UserCard>(defs.map((d) => [d.id, newUserCard(d.id)]));
  const baseOf = (id: string) => `${noteOfCardId(id)}:meaning_recall`;
  const ease = new Map(ids.map((id) => [id, 0.5 + 1.3 * rng()]));
  const S = new Map<string, number>();
  const seen = new Map<string, number>();
  const logs: ReviewLogRow[] = [];

  // 진단: 앞쪽 easyPoolCards 장은 진단 Easy → easy_pool
  const poolN = opts.easyPoolCards ?? 20;
  ids.slice(0, poolN).forEach((id, i) => {
    const t = START - DAY_MS + i * 1000;
    const r = applyReview(
      cards.get(id)!,
      { card_id: id, hook_id: null, layer: 'meaning', rating: Rating.Easy, hints_used: 0, response_ms: 1500, source: 'diagnosis' },
      { now: () => new Date(t), uuid },
    );
    cards.set(id, r.state);
    logs.push(r.log);
    S.set(id, 60 * ease.get(id)!);
    seen.set(id, t);
  });

  const days: DayStat[] = [];
  const weekly: SimResult['weekly'] = [];
  const dist = () => {
    const d = [0, 0, 0, 0, 0, 0];
    for (const c of cards.values()) {
      if (c.state === 'new') d[0]++;
      else if (c.state === 'easy_pool') d[1]++;
      else d[1 + c.box]++;
    }
    return d;
  };

  const log = (c: UserCard, id: string, t: number, rating: SimRating, hintsUsed: 0 | 1 | 2, responseMs: number) => {
    const r = applyReview(
      c,
      { card_id: id, hook_id: 'h1', layer: 'meaning', rating, hints_used: hintsUsed, response_ms: responseMs, source: 'study' },
      { now: () => new Date(t), uuid },
    );
    cards.set(id, r.state);
    logs.push(r.log);
  };

  for (let day = 0; day < D; day++) {
    const dayStart = START + day * DAY_MS;
    const input = layers
      ? eligibleCards(defs, [...cards.values()].filter((c) => c.state !== 'new') as unknown as DbUserCard[])
      : [...cards.values()];
    const session = buildSession({ cards: input, now: new Date(dayStart), newPerDay: opts.newPerDay ?? 20 });
    const perNote = new Map<string, number>();
    for (const id of session) perNote.set(noteOfCardId(id), (perNote.get(noteOfCardId(id)) ?? 0) + 1);
    const samePairs = [...perNote.values()].reduce((a, k) => a + (k * (k - 1)) / 2, 0);
    const stat: DayStat = { day: day + 1, total: session.length, due: 0, fresh: 0, pool: 0, again: 0, samePairs };
    const items = intro ? buildStudyQueue(session, [...cards.values()]) : session.map((cardId) => ({ cardId, kind: 'review' as const }));
    items.forEach(({ cardId: id, kind }, i) => {
      const t = dayStart + i * 15_000;
      const c = cards.get(id)!;
      const base = baseOf(id);
      const k = ease.get(base)!;
      if (kind === 'practice') return;
      if (kind === 'intro') {
        // 소개 = 첫 노출(기록 없음)
        stat.fresh++;
        S.set(base, rng() < 0.25 ? 4 * k : k);
        seen.set(base, t);
        return;
      }
      if (kind === 'check') {
        // 확인 = 고정 분포로 평가(기억 모델 S 는 그대로)
        const u = rng();
        const knew = u >= CHECK_DIST.again;
        const hintsUsed: 0 | 1 = knew && u < CHECK_DIST.again + CHECK_DIST.hard ? 1 : 0;
        const rating = mapRating({ knew, hintsUsed, responseMs: 4000, firstSeen: true });
        if (rating === Rating.Again) stat.again++;
        log(c, id, t, rating, hintsUsed, 4000);
        return;
      }
      if (c.state === 'new') stat.fresh++;
      else if (c.state === 'easy_pool') stat.pool++;
      else stat.due++;

      let p: number;
      if (!S.has(base)) {
        p = 0.25;
      } else {
        p = Math.pow(0.9, (t - seen.get(base)!) / DAY_MS / S.get(base)!);
      }
      const recalled = rng() < p;
      if (!S.has(base)) S.set(base, recalled ? 4 * k : k);
      else S.set(base, recalled ? S.get(base)! * (1 + 1.5 * k) : Math.max(0.5, 0.4 * S.get(base)!));
      seen.set(base, t);

      let hintsUsed: 0 | 1 | 2 = recalled && rng() > p ? (rng() < 0.5 ? 1 : 2) : 0;
      if (intro && recalled && hintsUsed === 0 && rng() < COVER_OPEN_P) hintsUsed = 1;
      const ans: SwipeAnswer = { knew: recalled, hintsUsed, responseMs: Math.round(1000 + rng() * 5000), firstSeen: c.state === 'new' };
      const rating = mapRating(ans);
      if (rating === Rating.Again) stat.again++;
      log(c, id, t, rating, hintsUsed, ans.responseMs);
    });
    days.push(stat);
    if ((day + 1) % 7 === 0 || day === D - 1) weekly.push({ week: Math.ceil((day + 1) / 7), dayEnd: day + 1, dist: dist() });
  }
  return { days, weekly, logs, cards };
}

export function formatReport(r: SimResult, opts: SimOptions = {}): string {
  const lines: string[] = [];
  const intro = (opts.learner ?? 'intro') === 'intro';
  lines.push(`W5 모의 학습: ${opts.cards ?? 200}장 × ${opts.days ?? 60}일, 새 카드 ${opts.newPerDay ?? 20}/일, easy_pool ${opts.easyPoolCards ?? 20}장, seed ${opts.seed ?? 42}`);
  lines.push('학습자 모델: p=0.9^(경과일/S), 맞히면 S*=1+1.5k, 틀리면 S=max(0.5,0.4S), k~U[0.5,1.8], 처음 25% 이미 앎');
  lines.push('규칙: 새 카드 첫 학습 평가 → 다음 학습일(F-11)');
  if (opts.layers) lines.push('층 카드: 단어당 뜻·빈칸·유의어 3장(뜻 카드 상자 2 이상이면 빈칸, 3 이상이면 유의어가 새 카드로 열림). 층 카드의 기억값(S·쉬움·마지막 본 시각)은 그 단어 뜻 카드와 공유한다고 가정');
  if (intro) {
    lines.push(`새 카드 면(C0): 새 카드는 소개(기록 없음, 첫 노출) → 같은 회차 확인(기록, 소개 뒤 다른 항목 ${INTRO_GAP}개 뒤, 모자라면 회차 끝). `
      + `확인 평가 분포 몰랐다 ${CHECK_DIST.again} / 힌트 쓴 뒤 ${CHECK_DIST.hard} / 힌트 없이 ${CHECK_DIST.good}(정답 ${1 - CHECK_DIST.again}), 확인은 S 를 바꾸지 않음`);
    lines.push(`복습 면 덮인 칸: 알았고 힌트를 안 쓴 평가도 ${COVER_OPEN_P} 확률로 칸을 열어 '힌트 쓴 뒤'`);
  } else {
    lines.push('학습자: 옛 모델(소개·확인·덮인 칸 없음)');
  }
  lines.push('');
  lines.push('주별 상자 분포 (주 끝 시점)');
  lines.push('week  day  new  pool  box1  box2  box3  box4');
  for (const w of r.weekly) {
    lines.push([w.week, w.dayEnd, ...w.dist].map((v, i) => String(v).padStart(i === 0 ? 4 : 5)).join(' '));
  }
  lines.push('');
  lines.push('일별 복습량 (total = due 복습 + 새 카드 + easy_pool, again = Again 수)');
  lines.push(' day total  due  new pool again');
  for (const d of r.days) {
    lines.push([d.day, d.total, d.due, d.fresh, d.pool, d.again].map((v) => String(v).padStart(4)).join(' '));
  }
  const tot = r.days.map((d) => d.total);
  const due = r.days.map((d) => d.due);
  const s = (a: number[]) => `min ${Math.min(...a)} / avg ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)} / max ${Math.max(...a)}`;
  const studyLogs = r.logs.filter((l) => l.source === 'study');
  const againRate = studyLogs.filter((l) => l.rating === Rating.Again).length / studyLogs.length;
  lines.push('');
  lines.push(`일일 total: ${s(tot)}`);
  lines.push(`일일 due 복습: ${s(due)}`);
  lines.push(`전체 study 로그 ${studyLogs.length}행, Again 비율 ${(againRate * 100).toFixed(1)}%`);
  lines.push(`요약: ${formatSummary(summarize(r))}`);
  return lines.join('\n') + '\n';
}

export interface SimSummary {
  maxDay: number; day30: number; day60: number; totalReviews: number; totalAgain: number;
  /** 마지막 날 끝 [new, easy_pool, box1..box4] */
  lastDist: number[]; box4Ratio: number;
  /** 카드별 두 번째 학습 기록(= 첫 실제 복습, 첫 평가 다음 학습일 이후)의 '몰랐다' 비율 */
  firstReviewAgainRate: number;
}

export function summarize(r: SimResult): SimSummary {
  const at = (d: number) => r.days.find((x) => x.day === d)?.total ?? 0;
  const study = r.logs.filter((l) => l.source === 'study');
  const nth = new Map<string, number>();
  let second = 0, secondAgain = 0;
  for (const l of study) {
    const n = (nth.get(l.card_id) ?? 0) + 1;
    nth.set(l.card_id, n);
    if (n === 2) { second++; if (l.rating === Rating.Again) secondAgain++; }
  }
  const lastDist = r.weekly[r.weekly.length - 1]?.dist ?? [];
  const n = lastDist.reduce((a, b) => a + b, 0);
  return {
    maxDay: Math.max(...r.days.map((d) => d.total)), day30: at(30), day60: at(60),
    totalReviews: study.length, totalAgain: study.filter((l) => l.rating === Rating.Again).length,
    lastDist, box4Ratio: n ? (lastDist[5] ?? 0) / n : 0, firstReviewAgainRate: second ? secondAgain / second : 0,
  };
}

export const formatSummary = (s: SimSummary) =>
  `하루 최대 ${s.maxDay} / 30일째 ${s.day30} / 60일째 ${s.day60} / 60일 합계 복습 ${s.totalReviews} / 합계 몰랐다 ${s.totalAgain}`
  + ` / 60일째 상자[new,pool,1,2,3,4] ${s.lastDist.join(',')} (4번 ${(s.box4Ratio * 100).toFixed(1)}%)`
  + ` / 첫 실제 복습 몰랐다 ${(s.firstReviewAgainRate * 100).toFixed(1)}%`;
