import type { Card } from '../../db/content';
import type { UserCard } from '../../db/user';
import {
  addRatingStats, afterRating, doneCounts, eligibleCards, grownInSession, undoChange, type BoxChange, initialQueue, orderCardsByStartLevel, responseMs, noteUndone, reratePolicy, undoAfterRating, undoRatingStats, uuidV4, writesLog,
} from './session';

const card = (note: string, template: string, unlock_box: number): Card => ({
  id: `${note}:${template}`, note_id: note, template, layer: template.split('_')[0], unlock_box,
});
const uc = (card_id: string, box: number, state: UserCard['state'] = 'review'): UserCard => ({
  card_id, state, chosen_hook_id: null, stability: 1, difficulty: 5, due: '2026-10-22T00:00:00.000Z',
  reps: 1, lapses: 0, last_review: '2026-10-21T00:00:00.000Z', box, updated_at: '2026-10-21T00:00:00.000Z',
});

describe('eligibleCards', () => {
  const cards = [
    card('a', 'meaning_recall', 1), card('a', 'example_cloze', 2), card('a', 'nuance_choice', 3),
    card('b', 'meaning_recall', 1), card('b', 'example_cloze', 2),
  ];
  test('새 note 는 meaning 카드만 열린다', () => {
    expect(eligibleCards(cards, []).map((c) => c.card_id)).toEqual(['a:meaning_recall', 'b:meaning_recall']);
  });
  test('meaning 상자 2 → example 열림, 3 → nuance 열림; suspended 제외', () => {
    const ids = eligibleCards(cards, [uc('a:meaning_recall', 3), uc('b:meaning_recall', 2, 'suspended')])
      .map((c) => [c.card_id, c.state]);
    expect(ids).toEqual([
      ['a:meaning_recall', 'review'], ['a:example_cloze', 'new'], ['a:nuance_choice', 'new'], ['b:example_cloze', 'new'],
    ]);
  });
});

describe('대기열', () => {
  test('본 회차 몰랐다 → 끝에 연습 한 번, 연습은 기록 안 함·다시 안 넣음', () => {
    let q = initialQueue(['x', 'y']);
    q = afterRating(q, 0, false);
    q = afterRating(q, 1, true);
    expect(q).toEqual([
      { cardId: 'x', practice: false }, { cardId: 'y', practice: false }, { cardId: 'x', practice: true },
    ]);
    expect(q.map(writesLog)).toEqual([true, true, false]);
    expect(afterRating(q, 2, false)).toHaveLength(3);
  });
});

describe('평가 되돌리기', () => {
  test('알았다 되돌리기 → 대기열 그대로', () => {
    const q0 = initialQueue(['x', 'y']);
    const q1 = afterRating(q0, 0, true);
    expect(undoAfterRating(q1, 0, true)).toEqual(q0);
  });
  test('몰랐다 되돌리기 → 끝의 연습 항목 제거', () => {
    const q0 = initialQueue(['x', 'y']);
    const q1 = afterRating(q0, 0, false);
    expect(q1).toHaveLength(3);
    expect(undoAfterRating(q1, 0, false)).toEqual(q0);
  });
  test('연습 카드 항목은 건드리지 않는다', () => {
    const q = [{ cardId: 'x', practice: false }, { cardId: 'x', practice: true }];
    expect(undoAfterRating(q, 1, false)).toEqual(q);
  });
  test('되돌린 뒤 다시 평가 → 정상', () => {
    const q0 = initialQueue(['x', 'y']);
    const back = undoAfterRating(afterRating(q0, 0, false), 0, false);
    expect(afterRating(back, 0, true)).toEqual(q0);
    expect(afterRating(back, 0, false)).toEqual([...q0, { cardId: 'x', practice: true }]);
  });
  test('통계 되돌리기', () => {
    const s0 = { logged: 2, knew: 1, again: 1 };
    expect(undoRatingStats(addRatingStats(s0, true), true)).toEqual(s0);
    expect(undoRatingStats(addRatingStats(s0, false), false)).toEqual(s0);
  });
});

describe('되돌린 카드 재평가', () => {
  test('되돌린 적 없으면 그대로', () => {
    expect(reratePolicy(undefined, 1, false)).toEqual({ hintsUsed: 1, firstSeen: false });
  });
  test('되돌린 카드는 Easy 막기(firstSeen) + 힌트 수는 되돌리기 전보다 적지 않게', () => {
    expect(reratePolicy(0, 0, false)).toEqual({ hintsUsed: 0, firstSeen: true });
    expect(reratePolicy(2, 0, false)).toEqual({ hintsUsed: 2, firstSeen: true });
    expect(reratePolicy(1, 2, false)).toEqual({ hintsUsed: 2, firstSeen: true });
  });
  test('되돌림 → 재평가 → 또 되돌림에서도 최대 힌트 수 유지', () => {
    let u = noteUndone(new Map(), 'x', 2);
    const second = reratePolicy(u.get('x'), 0, false);
    expect(second.hintsUsed).toBe(2);
    u = noteUndone(u, 'x', second.hintsUsed);
    expect(reratePolicy(u.get('x'), 1, false)).toEqual({ hintsUsed: 2, firstSeen: true });
    expect(u.size).toBe(1);
  });
});

test('응답 시간: 먼저 드러낸 때 기준, 없으면 평가 때', () => {
  expect(responseMs(1000, 2500, 9000)).toBe(1500);
  expect(responseMs(1000, null, 4000)).toBe(3000);
});

describe('orderCardsByStartLevel', () => {
  const levels = ['en:s0', 'en:s1', 'en:s2', 'en:s3'];
  const deckOf = new Map([['a', 'en:s0'], ['b', 'en:s1'], ['c', 'en:s2'], ['c2', 'en:s2'], ['d', 'en:s3'], ['x', 'en:other']]);
  const cards = ['a', 'b', 'c', 'c2', 'd', 'x'].map((n) => card(n, 'meaning_recall', 1));
  const notes = (start: string) => orderCardsByStartLevel(cards, deckOf, levels, start).map((c) => c.note_id);
  test('고른 수준 → 위 수준 → 아래 수준(가까운 순), 수준 밖은 맨 뒤', () => {
    expect(notes('en:s2')).toEqual(['c', 'c2', 'd', 'b', 'a', 'x']);
    expect(notes('en:s0')).toEqual(['a', 'b', 'c', 'c2', 'd', 'x']);
    expect(notes('en:s3')).toEqual(['d', 'c', 'c2', 'b', 'a', 'x']);
  });
  test('모르는 수준이면 원래 순서', () => {
    expect(notes('en:zz')).toEqual(['a', 'b', 'c', 'c2', 'd', 'x']);
  });
});

test('uuidV4 형식', () => {
  expect(uuidV4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

const ch = (word: string, boxBefore: number, boxAfter: number, wasNew = false): BoxChange => ({ noteId: `n:${word}`, word, boxBefore, boxAfter, wasNew });

describe('grownInSession', () => {
  it('상자 1→2 는 새싹으로 포함, 변화 없음은 제외', () => {
    expect(grownInSession([ch('a', 1, 2), ch('b', 2, 2)])).toEqual({ grown: [{ noteId: 'n:a', word: 'a', box: 2 }], planted: 0 });
  });
  it('처음 배운 카드는 planted 로만 센다', () => {
    expect(grownInSession([ch('a', 1, 1, true), ch('b', 1, 2, true), ch('c', 2, 3)])).toEqual({ grown: [{ noteId: 'n:c', word: 'c', box: 3 }], planted: 2 });
  });
  it('같은 단어가 두 번 평가돼도 한 번, 가장 높은 상자로', () => {
    expect(grownInSession([ch('a', 1, 2), ch('a', 2, 3)]).grown).toEqual([{ noteId: 'n:a', word: 'a', box: 3 }]);
  });
  it('올라간 폭 큰 순, 같으면 나중 평가 먼저', () => {
    const r = grownInSession([ch('a', 1, 2), ch('b', 1, 3), ch('c', 2, 3), ch('d', 1, 2)]);
    expect(r.grown.map((g) => g.word)).toEqual(['b', 'd', 'c', 'a']);
  });
  it('되돌린 카드는 목록에서 빠진다', () => {
    const r = grownInSession(undoChange([ch('a', 1, 2), ch('b', 2, 3)]));
    expect(r.grown.map((g) => g.word)).toEqual(['a']);
    expect(undoChange([])).toEqual([]);
  });
});

describe('doneCounts', () => {
  it('몰랐다가 아닌 평가 수와 몰랐다 카드 수(같은 카드는 한 번)', () => {
    const logs = [{ card_id: 'a', rating: 3 }, { card_id: 'b', rating: 1 }, { card_id: 'b', rating: 1 }, { card_id: 'c', rating: 2 }];
    expect(doneCounts(logs, null)).toEqual({ done: 2, missed: 1 });
  });
  it('쥐고 있는 마지막 평가를 더한다', () => {
    expect(doneCounts([{ card_id: 'a', rating: 3 }], { card_id: 'b', rating: 4 })).toEqual({ done: 2, missed: 0 });
    expect(doneCounts([{ card_id: 'a', rating: 3 }], { card_id: 'b', rating: 1 })).toEqual({ done: 1, missed: 1 });
  });
  it('기록이 없으면 0', () => expect(doneCounts([], null)).toEqual({ done: 0, missed: 0 }));
});
