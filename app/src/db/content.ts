import type { Driver } from "./driver";

// content.db(읽기 전용) 리포지토리. 쓰기 API 없음.
export interface Deck { id: string; subject_id: string; name: string; sort: number; zone_id: string }
export interface Note {
  id: string; subject_id: string; deck_id: string; type: string; sort_key: number;
  freq_star: number; difficulty_b: number; family_head: string | null; fields_json: string;
}
export interface Card { id: string; note_id: string; template: string; layer: string; unlock_box: number }
export interface Hook { id: string; note_id: string; technique_id: string; text: string; etymology: string; status: string; sort: number }
export interface DiagItem { note_id: string; choices_json: string }
export interface Technique { id: string; name_ko: string; description: string }

export function contentRepo(db: Driver) {
  return {
    listDecks: (subjectId?: string) =>
      subjectId
        ? db.all<Deck>("SELECT * FROM deck WHERE subject_id = ? ORDER BY sort", [subjectId])
        : db.all<Deck>("SELECT * FROM deck ORDER BY sort"),
    listNotesByDeck: (deckId: string) =>
      db.all<Note>("SELECT * FROM note WHERE deck_id = ? ORDER BY sort_key, id", [deckId]),
    /** 과목 전체 note(덱 순 → note 순). */
    listNotesBySubject: (subjectId: string) =>
      db.all<Note>(
        `SELECT n.* FROM note n JOIN deck d ON d.id = n.deck_id
         WHERE n.subject_id = ? ORDER BY d.sort, n.sort_key, n.id`, [subjectId]),
    getNote: (id: string) => db.get<Note>("SELECT * FROM note WHERE id = ?", [id]),
    listCardsByNote: (noteId: string) =>
      db.all<Card>("SELECT * FROM card WHERE note_id = ? ORDER BY id", [noteId]),
    listCardsByDeck: (deckId: string) =>
      db.all<Card>(
        `SELECT c.* FROM card c JOIN note n ON n.id = c.note_id
         WHERE n.deck_id = ? ORDER BY n.sort_key, n.id, c.id`, [deckId]),
    /** 과목 전체 카드(덱 순 → note 순). */
    listCardsBySubject: (subjectId: string) =>
      db.all<Card>(
        `SELECT c.* FROM card c JOIN note n ON n.id = c.note_id JOIN deck d ON d.id = n.deck_id
         WHERE n.subject_id = ? ORDER BY d.sort, n.sort_key, n.id, c.id`, [subjectId]),
    getCard: (id: string) => db.get<Card>("SELECT * FROM card WHERE id = ?", [id]),
    countCardsByDeck: (deckId: string) =>
      db.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM card c JOIN note n ON n.id = c.note_id WHERE n.deck_id = ?`, [deckId])!.n,
    listActiveHooksByNote: (noteId: string) =>
      db.all<Hook>("SELECT * FROM hook WHERE note_id = ? AND status = 'active' ORDER BY sort, id", [noteId]),
    getDiagItem: (noteId: string) =>
      db.get<DiagItem>("SELECT * FROM diag_item WHERE note_id = ?", [noteId]),
    listDiagItems: () => db.all<DiagItem>("SELECT * FROM diag_item ORDER BY note_id"),
    listTechniques: () => db.all<Technique>("SELECT * FROM technique ORDER BY id"),
    getMeta: (key: string) => db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", [key])?.value,
  };
}
