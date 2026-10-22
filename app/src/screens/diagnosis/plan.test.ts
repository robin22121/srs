import { newUserCard, replay, type UserCard } from '../../engine';
import { orderCardsByDiagnosis } from '../study/session';
import { classifyFromRow, meaningCardId, planDiagnosisWrites, type DiagItemRecord } from './plan';
import type { Note } from '../../db/content';

let n = 0;
const uuid = () => `u${n++}`;
const item = (noteId: string, correct: boolean, at: string): DiagItemRecord =>
  ({ noteId, b: 0, picked: correct ? 0 : null, correct, responseMs: 1500, answeredAt: at, theta: 0 });

describe('진단 저장 계획', () => {
  it('문항 행 + easy Easy(4) 행, user_card 는 easy_pool 만 바뀌고 replay 와 일치', () => {
    const studied: UserCard = { ...newUserCard(meaningCardId('en:w:b')), state: 'review', reps: 1, stability: 5,
      difficulty: 5, due: '2026-10-30T00:00:00.000Z', last_review: '2026-10-20T00:00:00.000Z', box: 2, updated_at: '2026-10-20T00:00:00.000Z' };
    const { logs, upserts } = planDiagnosisWrites({
      items: [item('en:w:a', true, '2026-10-22T01:00:00.000Z'), item('en:w:c', false, '2026-10-22T01:00:05.000Z')],
      easyNoteIds: ['en:w:a', 'en:w:b', 'en:w:d'],
      userCards: new Map([[studied.card_id, studied]]),
      finishedAt: new Date('2026-10-22T01:01:00.000Z'),
      uuid,
    });
    expect(logs.map((l) => [l.card_id, l.rating, l.source])).toEqual([
      ['en:w:a:meaning_recall', 3, 'diagnosis'],
      ['en:w:c:meaning_recall', 1, 'diagnosis'],
      ['en:w:a:meaning_recall', 4, 'diagnosis'],
      ['en:w:d:meaning_recall', 4, 'diagnosis'],
    ]);
    expect(upserts.map((u) => [u.card_id, u.state])).toEqual([
      ['en:w:a:meaning_recall', 'easy_pool'], ['en:w:d:meaning_recall', 'easy_pool'],
    ]);
    // replay: 바뀐 카드는 일치, 상태가 안 바뀐 카드는 new(= user_card 행 없음과 같은 뜻)
    const re = replay(logs);
    for (const u of upserts) expect(re.get(u.card_id)).toEqual(u);
    expect(re.get('en:w:c:meaning_recall')?.state).toBe('new');
    // 로그 순서가 섞여도(같은 시각, id 순 정렬) 같은 결과
    expect(replay([...logs].reverse()).get('en:w:a:meaning_recall')?.state).toBe('easy_pool');
  });

  it('저장된 진단 → 학습 대상 순서로 카드 정렬', () => {
    const note = (id: string, b: number) => ({ id, difficulty_b: b }) as Note;
    const notes = [note('x', 2), note('y', 0), note('z', -0.5)];
    const cls = classifyFromRow(notes, { id: 'd', taken_at: 't', level_chosen: 'en:s1', theta: 0.2, items_json: '[]' });
    expect(cls.targets.map((t) => t.noteId)).toEqual(['z', 'y']);
    const cards = ['x', 'y', 'z'].flatMap((id) => [{ note_id: id, id: `${id}:1` }, { note_id: id, id: `${id}:2` }]);
    expect(orderCardsByDiagnosis(cards, ['z', 'y']).map((c) => c.id)).toEqual(['z:1', 'z:2', 'y:1', 'y:2', 'x:1', 'x:2']);
  });
});
