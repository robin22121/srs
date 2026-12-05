import { Rating, type RatingValue } from './rules';
import { applyReview, newUserCard, replay, type ReviewLogRow, type UserCard } from './review';
import { buildSession } from './queue';
import { isDueOn, studyDay, studyDayOfIso, studyDayStartMs, startOfStudyDayIso } from './studyDay';

const ev = (rating: RatingValue) => ({
  card_id: 'a', hook_id: 'h1', layer: 'meaning' as const, rating, hints_used: 0, response_ms: 4000, source: 'study' as const,
});
const at = (s: string) => ({ now: () => new Date(s), uuid: () => 'u' });
const rate = (c: UserCard, rating: RatingValue, s: string) => applyReview(c, ev(rating), at(s));
const kst = (s: string) => `${s}+09:00`;

describe('학습일 함수 (한국 시각, 새벽 4시 경계)', () => {
  it('03:59와 04:00은 다른 학습일, 23:55와 다음 날 00:05는 같은 학습일', () => {
    expect(studyDayOfIso(kst('2026-12-08T04:00:00'))).toBe(studyDayOfIso(kst('2026-12-08T03:59:59')) + 1);
    expect(studyDayOfIso(kst('2026-12-08T00:05:00'))).toBe(studyDayOfIso(kst('2026-12-07T23:55:00')));
  });

  it('studyDayStartMs = 그날 한국 04:00', () => {
    const d = studyDayOfIso(kst('2026-12-08T13:00:00'));
    expect(new Date(studyDayStartMs(d)).toISOString()).toBe(new Date(kst('2026-12-08T04:00:00')).toISOString());
    expect(startOfStudyDayIso(new Date(kst('2026-12-09T02:00:00')))).toBe(new Date(kst('2026-12-08T04:00:00')).toISOString());
  });

  it('isDueOn: 복습 날짜의 학습일 ≤ 오늘 학습일', () => {
    const now = Date.parse(kst('2026-12-08T08:00:00'));
    expect(isDueOn(kst('2026-12-08T23:00:00'), now)).toBe(true);
    expect(isDueOn(kst('2026-12-09T03:59:00'), now)).toBe(true);
    expect(isDueOn(kst('2026-12-09T04:00:00'), now)).toBe(false);
  });
});

describe('간격 계산은 학습일 차이로 (7차 M-2·M-3)', () => {
  it('처음 본 카드: Again·Hard·Good → 1번 상자', () => {
    for (const r of [Rating.Again, Rating.Hard, Rating.Good]) {
      expect(rate(newUserCard('a'), r, kst('2026-12-07T22:00:00')).state.box).toBe(1);
    }
  });

  it('① 월 22:00 Good(안정도 약 2.31) → 화 08:00 Good: 지난 날 1 → 안정도가 는다', () => {
    const mon = rate(newUserCard('a'), Rating.Good, kst('2026-12-07T22:00:00')).state;
    expect(mon.stability).toBeCloseTo(2.31, 2);
    const tue = rate(mon, Rating.Good, kst('2026-12-08T08:00:00'));
    expect(tue.log.elapsed_days).toBe(1);
    expect(tue.state.stability).toBeCloseTo(7.32, 1);
    // 화 21:00(같은 학습일)과 같은 결과
    expect(rate(mon, Rating.Good, kst('2026-12-08T21:00:00')).state.stability).toBe(tue.state.stability);
  });

  it('복습 날짜 = 그 학습일이 시작하는 시각(시·분이 실리지 않는다), 실제 시각은 그대로', () => {
    const { state, log } = rate(newUserCard('a'), Rating.Good, kst('2026-12-07T22:13:00'));
    expect(state.due).toBe(new Date(kst('2026-12-08T04:00:00')).toISOString()); // 새 카드 첫 평가 = 다음 학습일(F-11)
    expect(state.last_review).toBe(new Date(kst('2026-12-07T22:13:00')).toISOString());
    expect(log.reviewed_at).toBe(state.last_review);
  });

  it('② 월 23:55 → 화 00:05(같은 학습일): 복습으로 잡히지 않고, 억지로 평가해도 지난 날 0', () => {
    const mon = rate(newUserCard('a'), Rating.Again, kst('2026-12-07T23:55:00')).state;
    expect(buildSession({ cards: [mon], now: new Date(kst('2026-12-08T00:05:00')) })).toEqual([]);
    const forced = rate(mon, Rating.Good, kst('2026-12-08T00:05:00'));
    expect(forced.log.elapsed_days).toBe(0);
    expect(forced.state.stability).toBeCloseTo(mon.stability, 5); // 지난 날 0 → 안정도 그대로
  });

  it('③ 월 03:50 → 월 04:10(학습일이 바뀜): 지난 날 1', () => {
    const a = rate(newUserCard('a'), Rating.Again, kst('2026-12-07T03:50:00')).state;
    const b = rate(a, Rating.Good, kst('2026-12-07T04:10:00'));
    expect(b.log.elapsed_days).toBe(1);
    expect(b.state.stability).toBeGreaterThan(a.stability);
  });

  it('M-11 시계가 거꾸로: 마지막 복습이 오늘 학습일보다 뒤 → 지난 날 0, 오늘 볼 것에서 빠짐', () => {
    const fut = rate(newUserCard('a'), Rating.Again, kst('2026-12-10T22:00:00')).state;
    const now = kst('2026-12-08T22:00:00');
    expect(buildSession({ cards: [fut], now: new Date(now) })).toEqual([]);
    const back = rate(fut, Rating.Good, now);
    expect(back.log.elapsed_days).toBe(0);
    expect(back.state.stability).toBeCloseTo(fut.stability, 5);
    expect(studyDayOfIso(back.state.due!)).toBeGreaterThan(studyDay(Date.parse(now)));
  });

  it('easy_pool + Again → 첫 학습 편입도 학습일 기준 복습 날짜', () => {
    const p = applyReview(newUserCard('a'), { ...ev(Rating.Easy), source: 'diagnosis' }, at(kst('2026-12-07T10:00:00'))).state;
    expect(p.state).toBe('easy_pool');
    const out = rate(p, Rating.Again, kst('2026-12-08T23:30:00')).state;
    expect(out.state).toBe('review');
    expect(out.due).toBe(new Date(kst('2026-12-09T04:00:00')).toISOString()); // 새 카드 Again = 1일
  });

  it('④ 기록 재생 결과는 기기 시간대와 무관(같은 기록 → 같은 상태)', () => {
    const times = ['2026-12-07T22:00:00', '2026-12-08T08:00:00', '2026-12-08T23:55:00', '2026-12-09T00:05:00', '2026-12-12T03:50:00', '2026-12-12T04:10:00'];
    const ratings = [Rating.Good, Rating.Good, Rating.Again, Rating.Good, Rating.Hard, Rating.Good];
    let c = newUserCard('a');
    const logs: ReviewLogRow[] = [];
    times.forEach((t, i) => {
      const r = rate(c, ratings[i], kst(t));
      c = r.state;
      logs.push(r.log);
    });
    expect(logs.map((l) => l.elapsed_days)).toEqual([0, 1, 0, 0, 3, 1]);
    expect(replay(logs).get('a')).toEqual(c);
    // 시간대와 무관한 고정값(TZ=America/New_York·Asia/Seoul 실행 모두 같아야 한다)
    expect(c.due).toBe('2026-12-16T19:00:00.000Z'); // = 12-17 04:00 한국
    expect(c.reps).toBe(6);
  });
});

describe('고르기·한도 기준 (7차 M-4·M-5)', () => {
  it('어제 22시에 평가한 카드(몰랐다 → 1일)가 오늘 08시 회차에 들어온다', () => {
    const c = rate(newUserCard('a'), Rating.Again, kst('2026-12-07T22:00:00')).state;
    expect(buildSession({ cards: [c], now: new Date(kst('2026-12-08T08:00:00')) })).toEqual(['a']);
    expect(buildSession({ cards: [c], now: new Date(kst('2026-12-08T03:59:00')) })).toEqual([]);
  });

  it('23:50에 평가한 카드가 00:10에 다시 잡히지 않는다', () => {
    const c = rate(newUserCard('a'), Rating.Again, kst('2026-12-07T23:50:00')).state;
    expect(buildSession({ cards: [c], now: new Date(kst('2026-12-08T00:10:00')) })).toEqual([]);
  });

  it('옛 방식으로 저장된 복습 날짜(시·분 실림)도 학습일로 읽는다', () => {
    const old: UserCard = {
      ...newUserCard('a'), state: 'review', reps: 1, stability: 1,
      due: new Date(kst('2026-12-08T22:13:00')).toISOString(), last_review: new Date(kst('2026-12-07T22:13:00')).toISOString(),
    };
    expect(buildSession({ cards: [old], now: new Date(kst('2026-12-08T08:00:00')) })).toEqual(['a']);
  });

  it('하루 새 카드 한도의 기준 시각: 03:50 도입분은 04:10의 오늘에 들지 않는다', () => {
    const since = startOfStudyDayIso(new Date(kst('2026-12-08T04:10:00')));
    expect(Date.parse(kst('2026-12-08T03:50:00')) < Date.parse(since)).toBe(true);
    expect(Date.parse(kst('2026-12-08T04:05:00')) >= Date.parse(since)).toBe(true);
    // 새벽 1시의 '오늘'은 전날 04:00부터 → 전날 22시 도입분이 오늘 한도에 든다
    expect(startOfStudyDayIso(new Date(kst('2026-12-09T01:00:00')))).toBe(new Date(kst('2026-12-08T04:00:00')).toISOString());
  });
});
