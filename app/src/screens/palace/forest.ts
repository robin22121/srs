// 숲 화면의 순수 로직: 보기(내 나무·이미 아는 단어·전체) 가르기, 내 나무 순서, 찾기, 묶음 나누기.
export const GROVE = 40; // 한 번에 보이는 나무(숲 하나)
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 20;

export type ViewKey = 'mine' | 'known' | 'all';

/** card_id 별 가장 이른 평가 시각 → 단어(note)별 가장 이른 시각. 단어 = card_id 에서 마지막 ':' 뒤를 뗀 앞부분. */
export function firstEvalByNote(rows: readonly { card_id: string; first_at: string }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) {
    const i = r.card_id.lastIndexOf(':');
    const note = i < 0 ? r.card_id : r.card_id.slice(0, i);
    const cur = m.get(note);
    if (cur === undefined || r.first_at < cur) m.set(note, r.first_at);
  }
  return m;
}

/**
 * 보기별 목록. notes 는 콘텐츠 순서.
 * mine = 평가 기록이 있는 단어, 처음 평가한 시각 오름차순(같으면 단어 id 순) — 새 나무는 맨 뒤에 붙고 자리 잡은 나무는 안 움직인다.
 * known = 뜻 카드가 easy_pool 이고 mine 이 아닌 단어(콘텐츠 순서). all = 전부(콘텐츠 순서).
 */
export function splitViews<T extends { noteId: string; easy: boolean }>(notes: readonly T[], firstAt: ReadonlyMap<string, string>) {
  const mine = notes.filter((n) => firstAt.has(n.noteId)).sort((a, b) => {
    const x = firstAt.get(a.noteId)!, y = firstAt.get(b.noteId)!;
    if (x !== y) return x < y ? -1 : 1;
    return a.noteId < b.noteId ? -1 : a.noteId > b.noteId ? 1 : 0;
  });
  const known = notes.filter((n) => n.easy && !firstAt.has(n.noteId));
  return { mine, known, all: [...notes] };
}

/** 영어 단어 앞부분 일치(대소문자·앞뒤 공백 무시) 먼저, 그다음 우리말 뜻에 포함. 2글자 미만이면 빈 목록. */
export function searchNotes<T extends { word: string; meaning: string }>(notes: readonly T[], query: string, limit = SEARCH_MAX): T[] {
  const q = query.trim().toLowerCase();
  if (q.length < SEARCH_MIN) return [];
  const byWord = notes.filter((n) => n.word.trim().toLowerCase().startsWith(q));
  const byMeaning = notes.filter((n) => !byWord.includes(n) && n.meaning.toLowerCase().includes(q));
  return [...byWord, ...byMeaning].slice(0, limit);
}

export const pageCount = (n: number) => Math.ceil(n / GROVE);
export const pageSlice = <T,>(list: readonly T[], page: number): T[] => list.slice(page * GROVE, (page + 1) * GROVE);
