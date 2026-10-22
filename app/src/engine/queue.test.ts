import { buildSession, easyPoolOrder, EASY_POOL_EVERY } from './queue';
import { newUserCard, type UserCard } from './review';

const NOW = new Date(Date.UTC(2026, 0, 10, 9));
const iso = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString();

const rev = (id: string, dueDays: number): UserCard => ({ ...newUserCard(id), state: 'review', reps: 1, stability: 1, due: iso(dueDays), last_review: iso(-3) });
const pool = (id: string, last: number | null): UserCard => ({ ...newUserCard(id), state: 'easy_pool', last_review: last === null ? null : iso(last) });

describe('buildSession', () => {
  it('기한 지난 복습(오래된 순) → 새 카드(입력 순), 미래 기한·suspended 제외', () => {
    const cards = [
      newUserCard('n1'), rev('r-late', -1), rev('future', 2), newUserCard('n2'), rev('r-old', -5),
      { ...rev('s', -9), state: 'suspended' as const },
    ];
    expect(buildSession({ cards, now: NOW })).toEqual(['r-old', 'r-late', 'n1', 'n2']);
  });

  it('새 카드는 하루 한도(이미 도입한 수 차감)까지만', () => {
    const cards = Array.from({ length: 30 }, (_, i) => newUserCard(`n${i}`));
    expect(buildSession({ cards, now: NOW, newPerDay: 5 })).toHaveLength(5);
    expect(buildSession({ cards, now: NOW, newPerDay: 5, newIntroducedToday: 3 })).toEqual(['n0', 'n1']);
    expect(buildSession({ cards, now: NOW, newPerDay: 5, newIntroducedToday: 9 })).toEqual([]);
  });

  it('easy_pool은 10장 중 1장 (10·20번째 자리), 순환 순서대로', () => {
    const main = Array.from({ length: 20 }, (_, i) => rev(`r${String(i).padStart(2, '0')}`, -20 + i));
    const cards = [...main, pool('pB', -1), pool('pA', null), pool('pC', -7)];
    const s = buildSession({ cards, now: NOW });
    expect(s).toHaveLength(22);
    expect(s[EASY_POOL_EVERY - 1]).toBe('pA');
    expect(s[2 * EASY_POOL_EVERY - 1]).toBe('pC');
    expect(s.filter((x) => x.startsWith('r'))).toEqual(main.map((c) => c.card_id));
  });

  it('easy_pool 순환: 안 본 카드 먼저, 맞혀 last_review가 갱신된 카드는 맨 뒤', () => {
    const order = easyPoolOrder([pool('x', -1), pool('y', null), pool('z', -30)]).map((c) => c.card_id);
    expect(order).toEqual(['y', 'z', 'x']);
    const after = easyPoolOrder([pool('x', -1), pool('y', 0), pool('z', -30)]).map((c) => c.card_id);
    expect(after).toEqual(['z', 'x', 'y']);
  });
});
