import { Rating, type RatingValue } from './rules';
import { applyReview, newUserCard, replay, type ReviewLogRow, type ReviewSource, type UserCard } from './review';
import { mulberry32 } from './sim';
import { studyDay, studyDayStartMs } from './studyDay';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 5, 9);

function deps(t: number, id = 'u1') {
  return { now: () => new Date(t), uuid: () => id };
}

const ev = (card_id: string, rating: RatingValue, source: ReviewSource = 'study') => ({
  card_id, hook_id: 'h1', layer: 'meaning' as const, rating, hints_used: 0, response_ms: 4000, source,
});

describe('applyReview', () => {
  it('review_log 행을 주입된 UUID·시계로 만들고 user_card를 갱신한다', () => {
    const { state, log } = applyReview(newUserCard('a'), ev('a', Rating.Good), deps(T0, 'id-1'));
    expect(log).toEqual({
      id: 'id-1', card_id: 'a', hook_id: 'h1', layer: 'meaning', rating: 3, hints_used: 0,
      response_ms: 4000, elapsed_days: 0, source: 'study', reviewed_at: new Date(T0).toISOString(),
    });
    expect(state.state).toBe('review');
    expect(state.reps).toBe(1);
    expect(state.stability).toBeGreaterThan(0);
    expect(Date.parse(state.due!)).toBeGreaterThan(T0);
    expect(state.last_review).toBe(log.reviewed_at);
    expect(state.chosen_hook_id).toBe('h1');
  });

  it('elapsed_days는 직전 복습부터 경과 일수', () => {
    const a = applyReview(newUserCard('a'), ev('a', Rating.Good), deps(T0)).state;
    const b = applyReview(a, ev('a', Rating.Good), deps(T0 + 5 * DAY + 3600_000));
    expect(b.log.elapsed_days).toBe(5);
  });

  it('Again은 lapses를 늘리고 Easy보다 짧은 일정', () => {
    const a = applyReview(newUserCard('a'), ev('a', Rating.Good), deps(T0)).state;
    const t = T0 + 4 * DAY;
    const again = applyReview(a, ev('a', Rating.Again), deps(t)).state;
    const easy = applyReview(a, ev('a', Rating.Easy), deps(t)).state;
    expect(again.lapses).toBe(1);
    expect(Date.parse(again.due!)).toBeLessThan(Date.parse(easy.due!));
  });

  it('진단 Easy → easy_pool, 맞히면 풀에 남고 Again이면 FSRS로 편입', () => {
    const p = applyReview(newUserCard('a'), ev('a', Rating.Easy, 'diagnosis'), deps(T0)).state;
    expect(p.state).toBe('easy_pool');
    const kept = applyReview(p, ev('a', Rating.Good), deps(T0 + DAY)).state;
    expect(kept.state).toBe('easy_pool');
    expect(kept.reps).toBe(0);
    expect(kept.last_review).toBe(new Date(T0 + DAY).toISOString());
    const out = applyReview(kept, ev('a', Rating.Again), deps(T0 + 2 * DAY)).state;
    expect(out.state).toBe('review');
    expect(out.reps).toBe(1);
  });

  it('진단 Easy 아닌 답은 상태를 바꾸지 않는다', () => {
    const c = newUserCard('a');
    expect(applyReview(c, ev('a', Rating.Again, 'diagnosis'), deps(T0)).state).toEqual(c);
  });
});

describe('F-11 처음 보는 카드의 첫 학습 평가 → 다음 학습일', () => {
  // T0 = 2026-01-05 09:00Z = 한국 18:00 → 학습일 studyDay(T0), 다음 학습일 시작 = 다음 날 04:00 KST
  const nextDayStart = new Date(studyDayStartMs(studyDay(T0) + 1)).toISOString();

  it.each([Rating.Again, Rating.Hard, Rating.Good])('평가 %p → 복습 날짜만 다음 학습일, 안정도·난이도·상자는 라이브러리 값', (rating) => {
    const { state, log } = applyReview(newUserCard('a'), ev('a', rating), deps(T0));
    expect(state.due).toBe(nextDayStart);
    expect(state.state).toBe('review');
    expect(state.reps).toBe(1);
    expect(log.elapsed_days).toBe(0);
    // 라이브러리 값 그대로인지: 같은 평가를 진단 아닌 '보스전' 출처(규칙 밖)로 준 결과와 비교
    const lib = applyReview(newUserCard('a'), ev('a', rating, 'boss'), deps(T0)).state;
    expect(state.stability).toBe(lib.stability);
    expect(state.difficulty).toBe(lib.difficulty);
    expect(state.box).toBe(lib.box);
    expect(state.lapses).toBe(lib.lapses);
  });

  it('바뀌기 전 간격과 실제로 다르다(알았다 = 라이브러리로는 다음 학습일보다 뒤)', () => {
    const lib = applyReview(newUserCard('a'), ev('a', Rating.Good, 'boss'), deps(T0)).state;
    expect(Date.parse(lib.due!)).toBeGreaterThan(Date.parse(nextDayStart));
  });

  it('두 번째 평가부터는 라이브러리 간격', () => {
    const first = applyReview(newUserCard('a'), ev('a', Rating.Good), deps(T0)).state;
    const t = T0 + DAY;
    const second = applyReview(first, ev('a', Rating.Good), deps(t)).state;
    const viaBoss = applyReview(first, ev('a', Rating.Good, 'boss'), deps(t)).state;
    expect(second.due).toBe(viaBoss.due);
    expect(Date.parse(second.due!)).toBeGreaterThan(studyDayStartMs(studyDay(t) + 1));
  });

  it('보스전 출처·쉬운 카드(easy_pool) 편입 경로는 바꾸지 않는다', () => {
    const boss = applyReview(newUserCard('a'), ev('a', Rating.Good, 'boss'), deps(T0)).state;
    expect(boss.due).not.toBe(nextDayStart);
    const pool = applyReview(newUserCard('a'), ev('a', Rating.Easy, 'diagnosis'), deps(T0)).state;
    const joined = applyReview(pool, ev('a', Rating.Again), deps(T0)).state;
    const joinedBoss = applyReview(pool, ev('a', Rating.Again, 'boss'), deps(T0)).state;
    expect(joined).toEqual(joinedBoss);
  });

  it('기록 재생 = 저장 상태', () => {
    const logs: ReviewLogRow[] = [];
    let c = newUserCard('a');
    for (const [i, r] of [Rating.Hard, Rating.Good, Rating.Again, Rating.Good].entries()) {
      const out = applyReview(c, ev('a', r), deps(T0 + i * 3 * DAY, `l${i}`));
      c = out.state;
      logs.push(out.log);
    }
    expect(replay(logs).get('a')).toEqual(c);
  });
});

describe('REPLAY: review_log만으로 user_card 재계산 = 저장 값', () => {
  it.each([1, 2, 3, 4, 5])('무작위 시퀀스 seed %p (카드 60장, 로그 ~1500행)', (seed) => {
    const rng = mulberry32(seed);
    const ids = Array.from({ length: 60 }, (_, i) => `k${i}`);
    // 저장소 흉내: JSON 왕복(=DB 행 저장·읽기)
    const store = new Map<string, string>();
    const logs: ReviewLogRow[] = [];
    let t = T0;
    let n = 0;
    let poolSeen = 0;
    for (let step = 0; step < 1500; step++) {
      t += 1 + Math.floor(rng() * 2 * DAY);
      const id = ids[Math.floor(rng() * ids.length)];
      const cur: UserCard = store.has(id) ? JSON.parse(store.get(id)!) : newUserCard(id);
      const src: ReviewSource = rng() < (cur.state === 'new' ? 0.5 : 0.05) ? 'diagnosis' : rng() < 0.1 ? 'boss' : 'study';
      const rating = (1 + Math.floor(rng() * 4)) as RatingValue;
      const { state, log } = applyReview(
        cur,
        { card_id: id, hook_id: rng() < 0.5 ? 'h1' : 'h2', layer: 'meaning', rating, hints_used: Math.floor(rng() * 3), response_ms: Math.floor(rng() * 8000), source: src },
        { now: () => new Date(t), uuid: () => `log-${++n}` },
      );
      if (state.state === 'easy_pool') poolSeen++;
      store.set(id, JSON.stringify(state));
      logs.push(JSON.parse(JSON.stringify(log)));
    }
    // 로그 순서를 섞어도(시간순 정렬) 같은 결과
    const shuffled = [...logs].sort(() => rng() - 0.5);
    const re = replay(shuffled);
    expect(re.size).toBe(store.size);
    for (const [id, json] of store) expect(re.get(id)).toEqual(JSON.parse(json));
    expect(poolSeen).toBeGreaterThan(20); // easy_pool 경로도 거쳤다
  });
});
