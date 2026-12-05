import { firstEvalByNote, pageCount, pageSlice, searchNotes, splitViews } from './forest';

const note = (noteId: string, easy = false) => ({ noteId, easy });

test('단어 = card_id 마지막 : 앞부분, 가장 이른 시각을 고른다', () => {
  const m = firstEvalByNote([
    { card_id: 'en:w:a:meaning_recall', first_at: '2026-12-02T01:00:00Z' },
    { card_id: 'en:w:a:example_cloze', first_at: '2026-12-01T01:00:00Z' },
  ]);
  expect(m.get('en:w:a')).toBe('2026-12-01T01:00:00Z');
  expect(m.size).toBe(1);
});

test('내 나무 순서: 어제 5단어 + 오늘 3단어 → 어제 5단어의 인덱스가 그대로', () => {
  const content = Array.from({ length: 10 }, (_, i) => note(`w${String(i).padStart(2, '0')}`));
  const yesterday = ['w07', 'w02', 'w09', 'w00', 'w05'];
  const firstAt = new Map<string, string>(yesterday.map((id, i) => [id, `2026-12-04T09:00:0${i}Z`]));
  const before = splitViews(content, firstAt).mine.map((n) => n.noteId);
  expect(before).toEqual(yesterday);
  ['w01', 'w03', 'w04'].forEach((id, i) => firstAt.set(id, `2026-12-05T09:00:0${i}Z`));
  const after = splitViews(content, firstAt).mine.map((n) => n.noteId);
  expect(after.slice(0, 5)).toEqual(yesterday);
  expect(after).toHaveLength(8);
});

test('같은 시각이면 단어 id 순', () => {
  const firstAt = new Map([['b', 't'], ['a', 't'], ['c', 't']]);
  expect(splitViews([note('c'), note('b'), note('a')], firstAt).mine.map((n) => n.noteId)).toEqual(['a', 'b', 'c']);
});

test('진단으로 이미 아는 단어는 내 나무에 섞이지 않고, 평가한 단어는 이미 아는 단어에서 빠진다', () => {
  const content = [note('a', true), note('b', true), note('c'), note('d')];
  const v = splitViews(content, new Map([['b', 't'], ['c', 't']]));
  expect(v.mine.map((n) => n.noteId)).toEqual(['b', 'c']);
  expect(v.known.map((n) => n.noteId)).toEqual(['a']);
  expect(v.all).toHaveLength(4);
});

test('찾기: 단어 앞부분(대소문자·공백 무시) 먼저, 뜻 포함은 그다음, 2글자 미만은 없음, 최대 20개', () => {
  const ns = [
    { word: 'Evolve', meaning: '진화하다' }, { word: 'evident', meaning: '명백한' },
    { word: 'revolve', meaning: '회전하다, 진화시키다' }, { word: 'other', meaning: '다른' },
  ];
  expect(searchNotes(ns, '  EV ').map((n) => n.word)).toEqual(['Evolve', 'evident']);
  expect(searchNotes(ns, '진화').map((n) => n.word)).toEqual(['Evolve', 'revolve']);
  expect(searchNotes(ns, 'e')).toEqual([]);
  expect(searchNotes(Array.from({ length: 30 }, (_, i) => ({ word: `ab${i}`, meaning: '' })), 'ab')).toHaveLength(20);
});

test('묶음 나누기', () => {
  const l = Array.from({ length: 700 }, (_, i) => i);
  expect(pageCount(700)).toBe(18);
  expect(pageSlice(l, 17)).toHaveLength(20);
  expect(pageCount(0)).toBe(0);
});
