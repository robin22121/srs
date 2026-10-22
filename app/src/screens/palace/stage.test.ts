import { displayBox, noteBox } from './stage';
import type { UserCard } from '../../db/user';

const uc = (card_id: string, state: UserCard['state'], box: number): UserCard => ({
  card_id, state, chosen_hook_id: null, stability: 0, difficulty: 0, due: null, reps: 0, lapses: 0, last_review: null, box, updated_at: null as never,
});

test('상자 → 단계: 없으면 1, 1~4 그대로, easy_pool 은 4', () => {
  expect(displayBox(undefined)).toBe(1);
  expect([1, 2, 3, 4].map((b) => displayBox({ state: 'review', box: b }))).toEqual([1, 2, 3, 4]);
  expect(displayBox({ state: 'easy_pool', box: 1 })).toBe(4);
});

test('note 단계는 뜻 카드 상자를 따른다(예문 카드는 무관)', () => {
  const m = new Map([uc('n:meaning_recall', 'review', 3), uc('n:example_cloze', 'review', 1)].map((c) => [c.card_id, c]));
  expect(noteBox('n', m)).toBe(3);
  expect(noteBox('other', m)).toBe(1);
});
