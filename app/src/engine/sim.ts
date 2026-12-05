/**
 * 모의 학습(검증용): 200장 × 60일, 단순 학습자 모델 + 시드 고정 난수.
 * 학습자 모델(엔진과 독립): 카드마다 숨은 기억 안정도 S(일)와 쉬움 k∈[0.5,1.8].
 *   회상 확률 p = 0.9^(경과일/S). 맞히면 S *= 1+1.5k, 틀리면 S = max(0.5, 0.4S)(정답을 봤으므로 다시 앎).
 *   처음 보는 카드: 25% 확률로 이미 앎(S=4k), 아니면 첫 노출 뒤 S=k.
 *   easy_pool 카드(진단 Easy): S=60k.
 */
import { mapRating, Rating, type SwipeAnswer } from './rules';
import { applyReview, newUserCard, type ReviewLogRow, type UserCard } from './review';
import { buildSession } from './queue';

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
}

export interface DayStat {
  day: number;
  total: number;
  due: number;
  fresh: number;
  pool: number;
  again: number;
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

  const ids = Array.from({ length: N }, (_, i) => `c${String(i).padStart(3, '0')}`);
  const cards = new Map<string, UserCard>(ids.map((id) => [id, newUserCard(id)]));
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

  for (let day = 0; day < D; day++) {
    const dayStart = START + day * DAY_MS;
    const session = buildSession({ cards: [...cards.values()], now: new Date(dayStart), newPerDay: opts.newPerDay ?? 20 });
    const stat: DayStat = { day: day + 1, total: session.length, due: 0, fresh: 0, pool: 0, again: 0 };
    session.forEach((id, i) => {
      const t = dayStart + i * 15_000;
      const c = cards.get(id)!;
      const k = ease.get(id)!;
      if (c.state === 'new') stat.fresh++;
      else if (c.state === 'easy_pool') stat.pool++;
      else stat.due++;

      let p: number;
      if (!S.has(id)) {
        p = 0.25;
      } else {
        p = Math.pow(0.9, (t - seen.get(id)!) / DAY_MS / S.get(id)!);
      }
      const recalled = rng() < p;
      if (!S.has(id)) S.set(id, recalled ? 4 * k : k);
      else S.set(id, recalled ? S.get(id)! * (1 + 1.5 * k) : Math.max(0.5, 0.4 * S.get(id)!));
      seen.set(id, t);

      const hintsUsed: 0 | 1 | 2 = recalled && rng() > p ? (rng() < 0.5 ? 1 : 2) : 0;
      const ans: SwipeAnswer = { knew: recalled, hintsUsed, responseMs: Math.round(1000 + rng() * 5000), firstSeen: c.state === 'new' };
      const rating = mapRating(ans);
      if (rating === Rating.Again) stat.again++;
      const r = applyReview(
        c,
        { card_id: id, hook_id: 'h1', layer: 'meaning', rating, hints_used: hintsUsed, response_ms: ans.responseMs, source: 'study' },
        { now: () => new Date(t), uuid },
      );
      cards.set(id, r.state);
      logs.push(r.log);
    });
    days.push(stat);
    if ((day + 1) % 7 === 0 || day === D - 1) weekly.push({ week: Math.ceil((day + 1) / 7), dayEnd: day + 1, dist: dist() });
  }
  return { days, weekly, logs, cards };
}

export function formatReport(r: SimResult, opts: SimOptions = {}): string {
  const lines: string[] = [];
  lines.push(`W5 모의 학습: ${opts.cards ?? 200}장 × ${opts.days ?? 60}일, 새 카드 ${opts.newPerDay ?? 20}/일, easy_pool ${opts.easyPoolCards ?? 20}장, seed ${opts.seed ?? 42}`);
  lines.push('학습자 모델: p=0.9^(경과일/S), 맞히면 S*=1+1.5k, 틀리면 S=max(0.5,0.4S), k~U[0.5,1.8], 처음 25% 이미 앎');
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
  return lines.join('\n') + '\n';
}
