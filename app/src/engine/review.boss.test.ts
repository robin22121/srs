// 보스전 개편 B-5·B-10: 전이 함수의 보스전 분기(layer='choice')와 기록 재생. §4.3·§4.4·§4.5(단위).
import type { Card } from '../db/content';
import { nextStudyDayCount } from '../home/today';
import { eligibleCards, toDbUserCard } from '../screens/study/session';
import { BOSS_RIGHT, BOSS_WRONG } from './boss';
import { buildSession } from './queue';
import { applyReview, BOSS_CHOICE_LAYER, newUserCard, replay, type ReviewLogRow, type UserCard } from './review';
import { mulberry32 } from './sim';
import { Rating, type RatingValue } from './rules';
import { studyDay, studyDayStartMs } from './studyDay';

const kst = (s: string) => new Date(`${s}+09:00`);
const COLS = ['state', 'stability', 'difficulty', 'due', 'reps', 'lapses', 'last_review', 'box'] as const;
const pick = (c: UserCard) => Object.fromEntries(COLS.map((k) => [k, c[k]]));
let n = 0;
const deps = (at: Date) => ({ now: () => at, uuid: () => `u${n++}` });
const study = (c: UserCard, rating: RatingValue, at: Date) =>
  applyReview(c, { card_id: c.card_id, hook_id: 'h1', layer: 'meaning', rating, hints_used: 0, response_ms: 4000, source: 'study' }, deps(at));
const boss = (c: UserCard, correct: boolean, at: Date) =>
  applyReview(c, {
    card_id: c.card_id, hook_id: null, layer: BOSS_CHOICE_LAYER, rating: correct ? BOSS_RIGHT : BOSS_WRONG, hints_used: 0, response_ms: 2000, source: 'boss',
  }, deps(at));

/** 이미 배우는 카드: 첫 학습 → 다음 날 알았다 → 복습 날짜가 며칠 뒤. */
function learned(id: string, at: Date): UserCard {
  const a = study(newUserCard(id), Rating.Good, new Date(at.getTime() - 2 * 86_400_000)).state;
  return study(a, Rating.Good, new Date(at.getTime() - 86_400_000)).state;
}

describe('§4.3 보스전 답의 일정(B-5)', () => {
  const now = kst('2026-12-09T20:00:00');
  const nextStart = new Date(studyDayStartMs(studyDay(now.getTime()) + 1)).toISOString();

  test('정답: 대조 칸 8개 전부 같음(같은 객체, updated_at 도 그대로)', () => {
    const c = learned('a', now);
    const { state, log } = boss(c, true, now);
    expect(state).toBe(c);
    expect(log).toMatchObject({ rating: 3, hook_id: null, hints_used: 0, layer: 'choice', source: 'boss' });
  });
  test('오답: 복습 날짜만 다음 학습일 시작, 나머지 7칸 같음', () => {
    const c = learned('a', now);
    expect(Date.parse(c.due!)).toBeGreaterThan(Date.parse(nextStart));
    const { state, log } = boss(c, false, now);
    expect(log.rating).toBe(1);
    expect(state.due).toBe(nextStart);
    expect({ ...pick(state), due: c.due }).toEqual(pick(c));
    expect(state.chosen_hook_id).toBe(c.chosen_hook_id);
  });
  test('이미 다음 학습일 이하인 카드는 그대로(같은 객체)', () => {
    const today = { ...learned('a', now), due: new Date(studyDayStartMs(studyDay(now.getTime()))).toISOString() };
    expect(boss(today, false, now).state).toBe(today);
    const exact = { ...learned('a', now), due: nextStart };
    expect(boss(exact, false, now).state).toBe(exact);
  });
  test('쉬운 카드·보류·새 카드는 정답·오답 모두 변화 없음', () => {
    const pool = applyReview(newUserCard('a'), { card_id: 'a', hook_id: null, layer: 'meaning', rating: Rating.Easy, hints_used: 0, response_ms: 1, source: 'diagnosis' }, deps(now)).state;
    expect(pool.state).toBe('easy_pool');
    const suspended: UserCard = { ...learned('b', now), state: 'suspended' };
    for (const c of [pool, suspended, newUserCard('c')]) {
      expect(boss(c, false, now).state).toBe(c);
      expect(boss(c, true, now).state).toBe(c);
    }
  });
  test('표식 없는 옛 보스전 기록(layer meaning)은 옛 규칙(학습 평가와 같음) 그대로', () => {
    const c = learned('a', now);
    const old = applyReview(c, { card_id: 'a', hook_id: 'h1', layer: 'meaning', rating: Rating.Good, hints_used: 0, response_ms: 4000, source: 'boss' }, deps(now)).state;
    const asStudy = study(c, Rating.Good, now).state;
    expect(pick(old)).toEqual(pick(asStudy));
    expect(old.reps).toBe(c.reps + 1);
  });
});

describe('§4.4 다음 학습일: 오답 단어는 오늘 학습 묶음엔 없고 다음 학습일 묶음엔 있다(단어 기준)', () => {
  const now = kst('2026-12-09T20:00:00');
  const tomorrow = new Date(studyDayStartMs(studyDay(now.getTime()) + 1) + 3_600_000);
  const cardOf = (word: string, kind: string, layer: string, unlock: number): Card =>
    ({ id: `en:w:${word}:${kind}`, note_id: `en:w:${word}`, template: kind, layer, unlock_box: unlock });
  const ordered: Card[] = ['a', 'b', 'c'].flatMap((w) => [cardOf(w, 'meaning_recall', 'meaning', 1), cardOf(w, 'example_cloze', 'example', 1)]);

  test('뜻 카드가 보스전에서 틀린 단어: 오늘 0장, 다음 학습일 그 단어 1장, 홈의 내일 수와 일치', () => {
    const base = ordered.map((c) => learned(c.id, now));
    // b 단어의 빈칸 카드도 다음 학습일에 복습 → 같은 단어 둘째 장은 하루 한 장 규칙으로 빠진다
    const bEx = { ...base[3], due: new Date(studyDayStartMs(studyDay(now.getTime()) + 1)).toISOString() };
    const wrong = boss(base[2], false, now).state; // b 뜻 카드 오답
    const cards = [base[0], base[1], wrong, bEx, base[4], base[5]];
    const db = cards.map((c) => toDbUserCard(c, now.toISOString()));
    const today = buildSession({ cards: eligibleCards(ordered, db), now, newPerDay: 0 });
    expect(today.filter((id) => id.startsWith('en:w:b:'))).toEqual([]);
    const next = buildSession({ cards: eligibleCards(ordered, db), now: tomorrow, newPerDay: 0 });
    expect(next.filter((id) => id.startsWith('en:w:b:'))).toEqual(['en:w:b:meaning_recall']);
    expect(nextStudyDayCount(ordered, db, 0, now)).toBe(next.length);
    // 보스전 전(오답 전)에는 내일 묶음에 b 뜻 카드가 없었다
    const before = buildSession({ cards: eligibleCards(ordered, [base[0], base[1], base[2], bEx, base[4], base[5]].map((c) => toDbUserCard(c, now.toISOString()))), now: tomorrow, newPerDay: 0 });
    expect(before).toEqual(['en:w:b:example_cloze']);
  });
});

describe('§4.5 기록 재생(단위)', () => {
  test('학습 → 보스 오답 → 학습 → 보스 정답 → 재도전(다음 날 오답) 순서: 매 단계 대조 어긋남 0', () => {
    const logs: ReviewLogRow[] = [];
    let c = newUserCard('a');
    const steps: [string, (x: UserCard, at: Date) => { state: UserCard; log: ReviewLogRow }][] = [
      ['2026-12-07T20:00:00', (x, at) => study(x, Rating.Good, at)],
      ['2026-12-08T21:00:00', (x, at) => boss(x, false, at)],
      ['2026-12-09T08:00:00', (x, at) => study(x, Rating.Good, at)],
      ['2026-12-09T21:00:00', (x, at) => boss(x, true, at)],
      ['2026-12-10T21:00:00', (x, at) => boss(x, false, at)],
      ['2026-12-11T08:00:00', (x, at) => study(x, Rating.Hard, at)],
    ];
    for (const [t, f] of steps) {
      const r = f(c, kst(t));
      c = r.state;
      logs.push(r.log);
      expect(pick(replay(logs).get('a')!)).toEqual(pick(c));
    }
  });
  test('무작위 기록 2000건(학습·진단·옛 보스·새 보스 섞음): 재생 = 저장', () => {
    const rng = mulberry32(7);
    const ids = ['a', 'b', 'c', 'd'];
    const cur = new Map(ids.map((id) => [id, newUserCard(id)]));
    const logs: ReviewLogRow[] = [];
    let t = kst('2026-12-07T10:00:00').getTime();
    for (let i = 0; i < 2000; i++) {
      t += Math.floor(rng() * 20 * 3_600_000);
      const id = ids[Math.floor(rng() * ids.length)];
      const c = cur.get(id)!;
      const k = rng();
      const rating = (1 + Math.floor(rng() * 4)) as RatingValue;
      const src = k < 0.1 ? 'diagnosis' : k < 0.2 ? 'boss' : 'study';
      const r = k >= 0.2 && k < 0.45
        ? boss(c, rng() < 0.5, new Date(t))
        : applyReview(c, { card_id: id, hook_id: 'h', layer: 'meaning', rating, hints_used: 0, response_ms: 3000, source: src }, deps(new Date(t)));
      cur.set(id, r.state);
      logs.push(r.log);
    }
    const re = replay(logs);
    for (const id of ids) expect(pick(re.get(id)!)).toEqual(pick(cur.get(id)!));
  });
});
