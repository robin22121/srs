import { buildSession, easyPoolOrder, noteOfCardId, EASY_POOL_EVERY } from './queue';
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

  describe('복습 고정 섞기·한 단어당 하루 한 장', () => {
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

    it('같은 단어 뜻·빈칸이 둘 다 오늘 예정이면 더 밀린 것 하나만 나온다', () => {
      const cards = [rev('en:w:absorb:meaning_recall', 0), rev('en:w:absorb:example_cloze', -1)];
      expect(ids(cards)).toEqual(['en:w:absorb:example_cloze']);
    });

    it('밀린 정도가 같으면 뜻 → 빈칸 → 유의어 순으로 하나', () => {
      const k = (t: string) => rev(`en:w:absorb:${t}`, 0);
      expect(ids([k('nuance_choice'), k('example_cloze'), k('meaning_recall')])).toEqual(['en:w:absorb:meaning_recall']);
      expect(ids([k('nuance_choice'), k('example_cloze')])).toEqual(['en:w:absorb:example_cloze']);
    });

    it('미룬 카드는 날짜가 그대로여서 다음 학습일 회차에 나온다', () => {
      const cards = [rev('en:w:absorb:meaning_recall', -1), rev('en:w:absorb:example_cloze', 0)];
      expect(ids(cards)).toEqual(['en:w:absorb:meaning_recall']);
      // 오늘 뜻 카드를 복습해 날짜가 미래로 갔다고 보면, 미룬 빈칸 카드가 다음 학습일에 후보가 된다
      const after = [rev('en:w:absorb:meaning_recall', 5), cards[1]];
      expect(ids(after, NEXT)).toEqual(['en:w:absorb:example_cloze']);
    });

    it('복습이 든 단어의 새 카드는 오늘 안 나오고 하루 새 카드 수도 깎지 않는다', () => {
      const cards = [
        rev('en:w:absorb:meaning_recall', 0), newUserCard('en:w:absorb:example_cloze'),
        newUserCard('en:w:n1:meaning_recall'), newUserCard('en:w:n2:meaning_recall'),
      ];
      expect(buildSession({ cards, now: NOW, newPerDay: 2 })).toEqual(['en:w:absorb:meaning_recall', 'en:w:n1:meaning_recall', 'en:w:n2:meaning_recall']);
    });

    it('새 카드끼리 같은 단어면 첫 장만 나오고 한도는 실제 장수로 센다', () => {
      const cards = [
        newUserCard('en:w:a:meaning_recall'), newUserCard('en:w:a:example_cloze'),
        newUserCard('en:w:b:meaning_recall'), newUserCard('en:w:c:meaning_recall'),
      ];
      expect(buildSession({ cards, now: NOW, newPerDay: 2 })).toEqual(['en:w:a:meaning_recall', 'en:w:b:meaning_recall']);
    });

    it('회차에 같은 단어 카드가 두 장 이상 없다', () => {
      const cards = [
        ...same(10), rev('en:w:absorb:example_cloze', 0), rev('en:w:absorb:meaning_recall', -1), rev('en:w:absorb:nuance_choice', 0),
        ...Array.from({ length: 30 }, (_, i) => newUserCard(`en:w:n${i % 15}:k${i}`)),
      ];
      const notes = ids(cards).map(noteOfCardId);
      expect(new Set(notes).size).toBe(notes.length);
    });

    it('밀린 카드(어제 학습일)가 오늘 것보다 먼저 나온다', () => {
      const cards = [...same(10), rev('en:w:old1:meaning_recall', -1), rev('en:w:old2:meaning_recall', -1)];
      const s = ids(cards);
      expect(s.slice(0, 2).sort()).toEqual(['en:w:old1:meaning_recall', 'en:w:old2:meaning_recall']);
    });

    it('새 카드는 서로 다른 단어로 한도(20장)까지 채운다', () => {
      const cards = [...same(6), ...Array.from({ length: 60 }, (_, i) => newUserCard(`en:w:n${i % 30}:k${i}`))];
      const s = ids(cards);
      expect(s).toHaveLength(6 + 20);
      expect(s.filter((x) => x.startsWith('en:w:n'))).toHaveLength(20);
    });
  });
});
