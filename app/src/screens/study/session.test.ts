import type { Card } from '../../db/content';
import type { UserCard } from '../../db/user';
import { mapRating } from '../../engine';
import {
  addRatingStats, afterRating, buildStudyQueue, doneCounts, INTRO_GAP, type StudyItem, eligibleCards, grownInSession, hintsUsedOf, undoChange, type BoxChange, initialQueue, orderCardsByStartLevel, responseMs, noteUndone, reratePolicy, undoAfterRating, undoRatingStats, uuidV4, writesLog,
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
      { cardId: 'x', kind: 'review' }, { cardId: 'y', kind: 'review' }, { cardId: 'x', kind: 'practice' },
    ]);
    expect(q.map(writesLog)).toEqual([true, true, false]);
    expect(afterRating(q, 2, false)).toHaveLength(3);
  });
});

describe('buildStudyQueue (F-2 소개·확인, F-5 대표 카드)', () => {
  const m = (w: string) => `${w}:meaning_recall`;
  const fresh = (...ws: string[]) => ws.map((w) => ({ card_id: m(w), state: 'new' as const }));
  const rev = (...ws: string[]) => ws.map((w) => ({ card_id: m(w), state: 'review' as const }));
  const show = (q: StudyItem[]) => q.map((i) => `${i.kind[0]}:${i.cardId.split(':')[0]}`);
  /** 확인 항목마다 (소개와 확인 사이 다른 항목 수) */
  const gaps = (q: StudyItem[]) => q.flatMap((it, i) =>
    it.kind === 'check' ? [i - q.findIndex((x) => x.kind === 'intro' && x.cardId === it.cardId) - 1] : []);

  test('새 카드 1장뿐 → 소개 바로 뒤 확인(간격 0)', () => {
    expect(show(buildStudyQueue([m('a')], fresh('a')))).toEqual(['i:a', 'c:a']);
  });

  test('새 카드 3장뿐 → 남은 항목이 모자라 확인은 회차 끝(소개 순서대로)', () => {
    expect(show(buildStudyQueue(['a', 'b', 'c'].map(m), fresh('a', 'b', 'c')))).toEqual(['i:a', 'i:b', 'i:c', 'c:a', 'c:b', 'c:c']);
  });

  test('새 카드 20장 → 확인 20개, 모두 소개 뒤 INTRO_GAP 개 뒤(끝에 몰린 것만 짧음), 소개·확인 기록 규칙', () => {
    const ws = Array.from({ length: 20 }, (_, i) => `w${i}`);
    const q = buildStudyQueue(ws.map(m), fresh(...ws));
    expect(q).toHaveLength(40);
    expect(q.filter((i) => i.kind === 'intro')).toHaveLength(20);
    expect(q.filter((i) => i.kind === 'check').map((i) => i.cardId)).toEqual(ws.map(m));
    expect(q.filter(writesLog)).toHaveLength(20); // 기록은 확인 20개만
    expect(show(q).slice(0, 8)).toEqual(['i:w0', 'i:w1', 'i:w2', 'i:w3', 'i:w4', 'i:w5', 'c:w0', 'c:w1']);
    const g = gaps(q);
    expect(g.slice(0, 18).every((x) => x === INTRO_GAP)).toBe(true);
    expect(g.slice(18)).toEqual([1, 1]); // 마지막 두 장은 회차 끝
    expect(show(q).slice(-2)).toEqual(['c:w18', 'c:w19']);
  });

  test('복습과 섞이면 복습도 1개로 센다', () => {
    const ids = ['r1', 'r2', 'n1', 'n2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'].map(m);
    const q = buildStudyQueue(ids, [...rev('r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'), ...fresh('n1', 'n2')]);
    expect(show(q)).toEqual(['r:r1', 'r:r2', 'i:n1', 'i:n2', 'r:r3', 'r:r4', 'r:r5', 'r:r6', 'c:n1', 'c:n2', 'r:r7', 'r:r8']);
    expect(gaps(q)).toEqual([INTRO_GAP, INTRO_GAP]);
  });

  test('대표 카드는 소개 바로 뒤 확인, 나머지 새 카드는 평소대로', () => {
    const ids = ['f1', 'f2', 'f3', 'n4', 'n5', 'r1', 'r2', 'r3', 'r4', 'r5'].map(m);
    const q = buildStudyQueue(ids, [...fresh('f1', 'f2', 'f3', 'n4', 'n5'), ...rev('r1', 'r2', 'r3', 'r4', 'r5')], new Set(['f1', 'f2', 'f3'].map(m)));
    expect(show(q)).toEqual([
      'i:f1', 'c:f1', 'i:f2', 'c:f2', 'i:f3', 'c:f3', 'i:n4', 'i:n5', 'r:r1', 'r:r2', 'r:r3', 'r:r4', 'c:n4', 'c:n5', 'r:r5',
    ]);
  });

  test('뜻 카드가 아닌 새 카드·쉬운 카드·상태를 모르는 카드는 그대로 평가 항목', () => {
    const q = buildStudyQueue(['a:example_cloze', m('p'), m('x')], [
      { card_id: 'a:example_cloze', state: 'new' }, { card_id: m('p'), state: 'easy_pool' },
    ]);
    expect(q.map((i) => i.kind)).toEqual(['review', 'review', 'review']);
  });

  test('확인에서 몰랐다 → 끝에 연습, 되돌리면 그 연습만 떨어짐 / 소개는 대기열을 바꾸지 않음', () => {
    const q0 = buildStudyQueue([m('a'), m('b')], fresh('a', 'b'));
    expect(show(q0)).toEqual(['i:a', 'i:b', 'c:a', 'c:b']);
    expect(afterRating(q0, 0, false)).toEqual(q0); // 소개
    const q1 = afterRating(q0, 2, false);
    expect(q1).toEqual([...q0, { cardId: m('a'), kind: 'practice' }]);
    const q2 = afterRating(q1, 3, false);
    expect(undoAfterRating(q2, 3, false)).toEqual(q1);
    expect(undoAfterRating(q1, 2, false)).toEqual(q0);
    expect(afterRating(q0, 2, true)).toEqual(q0);
    expect(q1.map(writesLog)).toEqual([false, false, true, true, false]);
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
    const q: StudyItem[] = [{ cardId: 'x', kind: 'review' }, { cardId: 'x', kind: 'practice' }];
    expect(undoAfterRating(q, 1, false)).toEqual(q);
  });
  test('되돌린 뒤 다시 평가 → 정상', () => {
    const q0 = initialQueue(['x', 'y']);
    const back = undoAfterRating(afterRating(q0, 0, false), 0, false);
    expect(afterRating(back, 0, true)).toEqual(q0);
    expect(afterRating(back, 0, false)).toEqual([...q0, { cardId: 'x', kind: 'practice' }]);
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

describe('doneCounts (F-8 카드별 마지막 평가)', () => {
  const at = (min: number) => `2026-12-07T1${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}:00.000Z`;
  it('고정 기록 묶음: 같은 카드 두 번, 힌트 쓴 것, 몰랐다, 쥐고 있는 평가', () => {
    const logs = [
      { card_id: 'a', rating: 1, reviewed_at: at(1) }, { card_id: 'a', rating: 3, reviewed_at: at(5) }, // 몰랐다 → 알았다 = 알았다(힌트 없이)
      { card_id: 'b', rating: 3, reviewed_at: at(2) }, { card_id: 'b', rating: 1, reviewed_at: at(6) }, // 알았다 → 몰랐다 = 몰랐다
      { card_id: 'c', rating: 2, reviewed_at: at(3) }, // 힌트 쓴 뒤
      { card_id: 'd', rating: 4, reviewed_at: at(4) }, // 쉽게
      { card_id: 'e', rating: 3, reviewed_at: at(7) }, // 쥐고 있는 평가로 몰랐다가 됨
    ];
    expect(doneCounts(logs, null)).toEqual({ done: 4, noHint: 3, missed: 2 });
    expect(doneCounts(logs, { card_id: 'e', rating: 1 })).toEqual({ done: 3, noHint: 2, missed: 3 });
    expect(doneCounts(logs, { card_id: 'f', rating: 2 })).toEqual({ done: 5, noHint: 3, missed: 2 });
  });
  it('마지막 평가는 reviewed_at 순(입력 순서가 섞여도)', () => {
    const logs = [{ card_id: 'a', rating: 3, reviewed_at: at(9) }, { card_id: 'a', rating: 1, reviewed_at: at(1) }];
    expect(doneCounts(logs, null)).toEqual({ done: 1, noHint: 1, missed: 1 });
  });
  it('기록이 없으면 0', () => expect(doneCounts([], null)).toEqual({ done: 0, noHint: 0, missed: 0 }));
});

describe('hintsUsedOf (F-4 힌트 수 = 연 덮인 칸 + 본 힌트 단계, 2로 자름)', () => {
  const rate = (knew: boolean, covers: number, ladder: number) =>
    mapRating({ knew, hintsUsed: hintsUsedOf(covers, ladder), responseMs: 5000, firstSeen: true });
  test('칸 1 + 힌트 1 = 2', () => expect(hintsUsedOf(1, 1)).toBe(2));
  test('칸 2 + 힌트 2 = 2(잘림)', () => expect(hintsUsedOf(2, 2)).toBe(2));
  test('아무것도 안 열면 0(스피커는 세지 않는다)', () => expect(hintsUsedOf(0, 0)).toBe(0));
  test('칸만 열고 몰랐다 → 평가 1', () => expect(rate(false, 1, 0)).toBe(1));
  test('칸 안 열고 알았다 → 3(처음 보는 카드 최대 3), 칸 하나 열고 알았다 → 2', () => {
    expect(rate(true, 0, 0)).toBe(3);
    expect(rate(true, 1, 0)).toBe(2);
  });
});
