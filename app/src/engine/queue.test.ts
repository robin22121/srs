import { buildSession, easyPoolOrder, noteOfCardId, EASY_POOL_EVERY, SAME_NOTE_GAP } from './queue';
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

  describe('복습 고정 섞기·같은 단어 떼기', () => {
    const same = (n: number) => Array.from({ length: n }, (_, i) => rev(`en:w:w${String(i).padStart(2, '0')}:meaning_recall`, 0));
    const NEXT = new Date(NOW.getTime() + 86_400_000);
    const ids = (cards: UserCard[], now = NOW) => buildSession({ cards, now });

    it('같은 날 복습 20장 순서는 card_id 오름차순이 아니다', () => {
      const cards = same(20);
      const s = ids(cards);
      expect(s).toHaveLength(20);
      expect(s).not.toEqual(cards.map((c) => c.card_id).sort());
    });

    it('같은 날 두 번 만들면 같은 순서, 다음 학습일에는 다른 순서', () => {
      const cards = same(20);
      expect(ids(cards)).toEqual(ids(cards));
      const next = cards.map((c) => ({ ...c, due: iso(0) }));
      expect(ids(next, NEXT)).not.toEqual(ids(cards));
    });

    it('같은 단어 카드는 SAME_NOTE_GAP장 이상 떨어지고 연달아 나오지 않는다', () => {
      const cards = [...same(18), rev('en:w:absorb:example_cloze', 0), rev('en:w:absorb:meaning_recall', 0)];
      const s = ids(cards);
      expect(s).toHaveLength(20);
      const a = s.findIndex((x) => x.startsWith('en:w:absorb:'));
      const b = s.length - 1 - [...s].reverse().findIndex((x) => x.startsWith('en:w:absorb:'));
      expect(b - a - 1).toBeGreaterThanOrEqual(SAME_NOTE_GAP);
      s.slice(1).forEach((x, i) => expect(noteOfCardId(x)).not.toBe(noteOfCardId(s[i])));
    });

    it('밀린 카드(어제 학습일)가 오늘 것보다 먼저 나온다', () => {
      const cards = [...same(10), rev('en:w:old1:meaning_recall', -1), rev('en:w:old2:meaning_recall', -1)];
      const s = ids(cards);
      expect(s.slice(0, 2).sort()).toEqual(['en:w:old1:meaning_recall', 'en:w:old2:meaning_recall']);
    });

    it('카드 2~3장이 전부 같은 단어여도 끝나고 장수가 유지된다', () => {
      for (const n of [2, 3]) {
        const cards = Array.from({ length: n }, (_, i) => rev(`en:w:x:k${i}`, 0));
        expect(ids(cards).sort()).toEqual(cards.map((c) => c.card_id).sort());
      }
    });

    it('새 카드 개수·전체 장수는 떼기 전과 같다', () => {
      const cards = [...same(6), ...Array.from({ length: 30 }, (_, i) => newUserCard(`en:w:n${i % 15}:k${i}`))];
      const s = ids(cards);
      expect(s).toHaveLength(6 + 20);
      expect(s.filter((x) => x.startsWith('en:w:n'))).toHaveLength(20);
    });
  });
});
