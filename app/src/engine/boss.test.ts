import {
  BOSS_CAP, BOSS_MIN, bossBattleCopy, bossChoices, bossResult, bossState, bossWeekId, bossWeekIdAt, bossWeekLastDay,
  bossWeekStartDay, bossWeekStartDayOfId, meaningPieces, openWeeklyBattle, pickBossCards, type BossBattleRow, type BossChoiceWord,
} from './boss';
import { studyDay } from './studyDay';

/** 한국 시각 문자열 → Date. */
const K = (s: string) => new Date(`${s}+09:00`);
const dayK = (s: string) => studyDay(K(s).getTime());

const L = (card_id: string, rating: 1 | 2 | 3 | 4, reviewed_at: Date, source: 'study' | 'boss' | 'diagnosis' = 'study') =>
  ({ card_id, rating, source, reviewed_at: reviewed_at.toISOString() });
const U = (card_id: string, box: number, state: 'review' | 'easy_pool' | 'new' = 'review') => ({ card_id, box, state });
const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `en:w:w${String(i + from).padStart(2, '0')}:meaning_recall`);

class FakeStore {
  rows = new Map<string, BossBattleRow>();
  getBattle = (w: string) => this.rows.get(w);
  insertBattle = (r: BossBattleRow) => { if (this.rows.has(r.week_id)) throw new Error('dup'); this.rows.set(r.week_id, r); };
  updateBattleCards = (w: string, json: string, hp: number) => { this.rows.set(w, { ...this.rows.get(w)!, card_ids_json: json, hp }); };
}

describe('§4.6 주 경계: 한국 시각 월요일 04:00, ISO 주 번호', () => {
  test('월 01:00·03:59:59 → 지난주, 04:00 → 새 주', () => {
    expect(bossWeekIdAt(K('2026-12-14T01:00:00'))).toBe('2026-W50');
    expect(bossWeekIdAt(K('2026-12-14T03:59:59'))).toBe('2026-W50');
    expect(bossWeekIdAt(K('2026-12-14T04:00:00'))).toBe('2026-W51');
    expect(bossWeekIdAt(K('2026-12-07T04:00:00'))).toBe('2026-W50');
    expect(bossWeekIdAt(K('2026-12-13T23:59:00'))).toBe('2026-W50'); // 일요일 밤
  });
  test('해 경계: 2027-01-04 03:59 → 2026-W53, 04:00 → 2027-W01', () => {
    expect(bossWeekIdAt(K('2027-01-04T03:59:00'))).toBe('2026-W53');
    expect(bossWeekIdAt(K('2027-01-04T04:00:00'))).toBe('2027-W01');
    expect(bossWeekIdAt(K('2026-12-31T12:00:00'))).toBe('2026-W53');
    expect(bossWeekIdAt(K('2025-12-29T04:00:00'))).toBe('2026-W01'); // 2025-12-29(월)는 2026년 1주
    expect(bossWeekIdAt(K('2025-12-29T03:00:00'))).toBe('2025-W52');
  });
  test('주 시작·마지막 학습일과 주 id 의 역(3년치 모든 학습일)', () => {
    const from = dayK('2025-01-01T12:00:00');
    for (let d = from; d < from + 3 * 366; d++) {
      const start = bossWeekStartDay(d);
      expect(d - start).toBeGreaterThanOrEqual(0);
      expect(d - start).toBeLessThan(7);
      expect(bossWeekLastDay(d)).toBe(start + 6);
      expect(bossWeekStartDayOfId(bossWeekId(d))).toBe(start);
      expect(bossWeekId(start)).toBe(bossWeekId(start + 6));
      expect(bossWeekId(start - 1)).not.toBe(bossWeekId(start));
    }
    expect(bossWeekStartDay(dayK('2026-12-10T12:00:00'))).toBe(dayK('2026-12-07T12:00:00'));
  });
  test('기기 시간대를 바꿔도 같다: 시간대 API 를 쓰지 않으므로 고정값(TZ=America/New_York·Asia/Seoul 실행 모두 같아야 한다)', () => {
    expect(bossWeekIdAt(new Date('2027-01-03T18:59:00Z'))).toBe('2026-W53'); // = 2027-01-04 03:59 한국
    expect(bossWeekIdAt(new Date('2027-01-03T19:00:00Z'))).toBe('2027-W01');
    expect(bossWeekStartDay(studyDay(Date.parse('2026-12-13T18:59:59Z')))).toBe(studyDay(Date.parse('2026-12-07T00:00:00Z')));
  });
});

describe('pickBossCards (B-9)', () => {
  const now = K('2026-12-10T20:00:00'); // 목요일
  test('창 = 오늘 포함 최근 7 학습일(학습일 경계 04:00)', () => {
    const cards = ids(6);
    const logs = [
      ...cards.slice(0, 5).map((id) => L(id, 1, K('2026-12-04T04:00:00'))), // 6 학습일 전 시작 → 포함
      L(cards[5], 1, K('2026-12-04T03:59:00')), // 7 학습일 전 → 제외
    ];
    expect(pickBossCards({ now, logs, userCards: cards.map((id) => U(id, 3)) })).toEqual(cards.slice(0, 5));
  });
  test('오답 횟수는 학습 기록만, 진단·쉬운 카드·new 제외', () => {
    const c = ids(8);
    const logs = [
      L(c[0], 1, K('2026-12-09T10:00:00')), L(c[0], 1, K('2026-12-09T11:00:00')), // 학습 오답 2
      L(c[1], 1, K('2026-12-09T10:00:00')), L(c[1], 1, K('2026-12-09T11:00:00'), 'boss'), L(c[1], 1, K('2026-12-09T12:00:00'), 'boss'), // 학습 1 (보스 오답은 세지 않음)
      L(c[2], 3, K('2026-12-09T10:00:00')), // 오답 없음, 상자 2 → 포함(오답 0)
      L(c[3], 3, K('2026-12-09T10:00:00')), // 오답 없음, 상자 3 → 제외
      L(c[4], 1, K('2026-12-09T10:00:00'), 'diagnosis'), // 진단만 → 제외
      L(c[5], 1, K('2026-12-09T10:00:00')), // easy_pool → 제외
      L(c[6], 1, K('2026-12-09T10:00:00')), L(c[7], 3, K('2026-12-09T10:00:00')),
    ];
    const userCards = [U(c[0], 4), U(c[1], 4), U(c[2], 2), U(c[3], 3), U(c[4], 1), U(c[5], 1, 'easy_pool'), U(c[6], 3), U(c[7], 1)];
    expect(pickBossCards({ now, logs, userCards })).toEqual([c[0], c[6], c[1], c[7], c[2]]); // 오답 수 → 낮은 상자 → id
  });
  test('단어당 1장: 학습 오답이 가장 많은 카드, 같으면 뜻 카드', () => {
    const w = (word: string, kind: string) => `en:w:${word}:${kind}`;
    const logs = [
      L(w('a', 'meaning_recall'), 1, K('2026-12-09T10:00:00')),
      L(w('a', 'example_cloze'), 1, K('2026-12-09T10:00:00')), L(w('a', 'example_cloze'), 1, K('2026-12-09T11:00:00')), // a: 빈칸 카드 오답 2
      L(w('b', 'example_cloze'), 1, K('2026-12-09T10:00:00')), L(w('b', 'meaning_recall'), 1, K('2026-12-09T10:00:00')), // b: 같음 → 뜻 카드
      ...['c', 'd', 'e'].map((x) => L(w(x, 'nuance_choice'), 1, K('2026-12-09T10:00:00'))),
    ];
    const userCards = logs.map((l) => U(l.card_id, 1));
    const out = pickBossCards({ now, logs, userCards });
    expect(out).toEqual([w('a', 'example_cloze'), w('b', 'meaning_recall'), w('c', 'nuance_choice'), w('d', 'nuance_choice'), w('e', 'nuance_choice')]);
  });
  test(`묶음이 ${BOSS_MIN}장 미만이면 보스 없음, 상한 BOSS_CAP`, () => {
    const four = ids(4).map((id) => L(id, 1, K('2026-12-09T10:00:00')));
    expect(pickBossCards({ now, logs: four, userCards: four.map((l) => U(l.card_id, 1)) })).toEqual([]);
    const many = ids(30).map((id) => L(id, 1, K('2026-12-09T10:00:00')));
    expect(pickBossCards({ now, logs: many, userCards: many.map((l) => U(l.card_id, 1)) })).toHaveLength(BOSS_CAP);
  });
});

describe('openWeeklyBattle: 주 경계를 넘기는 고정 시계', () => {
  const sunday = K('2026-12-13T22:00:00'); // 2026-W50 일요일 밤
  const mondayEarly = K('2026-12-14T03:59:00'); // 아직 W50
  const monday = K('2026-12-14T04:00:00'); // W51
  const c = ids(7);
  const logs5 = c.slice(0, 5).map((id) => L(id, 1, K('2026-12-12T10:00:00')));
  const users = c.map((id) => U(id, 1));

  test('일요일·월 03:59 는 같은 전투, 월 04:00 에 새 전투, 옛 전투는 그대로', () => {
    const store = new FakeStore();
    const first = openWeeklyBattle(store, { logs: logs5, userCards: users }, sunday)!;
    expect(first.created).toBe(true);
    expect(first.battle.week_id).toBe('2026-W50');
    const old = { ...first.battle };
    const again = openWeeklyBattle(store, { logs: logs5, userCards: users, weekBossLogCount: 1 }, mondayEarly)!;
    expect(again.created).toBe(false);
    expect(again.battle).toEqual(old);
    const next = openWeeklyBattle(store, { logs: logs5, userCards: users }, monday)!;
    expect(next.created).toBe(true);
    expect(next.battle.week_id).toBe('2026-W51');
    expect(store.rows.get('2026-W50')).toEqual(old);
  });
  test('그 주 보스전 기록이 0건이면 열 때마다 다시 고르고, 1건이라도 있으면 그대로', () => {
    const store = new FakeStore();
    openWeeklyBattle(store, { logs: logs5, userCards: users }, sunday);
    const more = [...logs5, ...c.slice(5).map((id) => L(id, 1, K('2026-12-13T10:00:00')))];
    const re = openWeeklyBattle(store, { logs: more, userCards: users, weekBossLogCount: 0 }, sunday)!;
    expect(JSON.parse(re.battle.card_ids_json)).toHaveLength(7);
    expect(store.rows.get('2026-W50')!.hp).toBe(7);
    const before = { ...store.rows.get('2026-W50')! };
    const more2 = [...more, L(ids(1, 20)[0], 1, K('2026-12-13T11:00:00'))];
    const kept = openWeeklyBattle(store, { logs: more2, userCards: [...users, U(ids(1, 20)[0], 1)], weekBossLogCount: 1 }, sunday)!;
    expect(kept.battle).toEqual(before);
  });
  test(`후보가 ${BOSS_MIN}장 미만이면 행을 만들지 않는다 / 다시 고른 후보가 모자라면 기존 묶음 유지`, () => {
    const store = new FakeStore();
    expect(openWeeklyBattle(store, { logs: logs5.slice(0, 4), userCards: users }, sunday)).toBeNull();
    expect(store.rows.size).toBe(0);
    openWeeklyBattle(store, { logs: logs5, userCards: users }, sunday);
    const before = { ...store.rows.get('2026-W50')! };
    expect(openWeeklyBattle(store, { logs: [], userCards: [], weekBossLogCount: 0 }, sunday)!.battle).toEqual(before);
  });
});

/** 판 r 의 답: correct 장 맞히고 나머지 틀림. 카드 순서대로 1분 간격. */
function round(cards: readonly string[], correct: number, at: string) {
  const t0 = K(at).getTime();
  return cards.map((card_id, i) => ({ card_id, rating: (i < correct ? 3 : 1) as 1 | 3, reviewed_at: new Date(t0 + i * 60_000).toISOString() }));
}

describe('§4.1 승패', () => {
  const ten = ids(10);
  const mon = dayK('2026-12-07T20:00:00');
  test('10장 중 5장 → 버팀 + 틀린 5단어 + 다시 도전 안내', () => {
    const st = bossState(ten, round(ten, 5, '2026-12-07T20:00:00'), mon);
    expect(st.won).toBe(false);
    expect(st.rounds).toHaveLength(1);
    expect(st.rounds[0]).toMatchObject({ no: 1, answered: 10, correct: 5, finished: true, won: false, day: mon });
    expect(st.rounds[0].wrong).toEqual(ten.slice(5));
    expect(st.retry).toBe('tomorrow');
    expect(bossBattleCopy(st)).toEqual({ hp: 0, result: 'tried', completed_at: K('2026-12-07T20:09:00').toISOString() });
  });
  test('10장 중 6장 → 물리침, 다시 도전 없음', () => {
    const st = bossState(ten, round(ten, 6, '2026-12-07T20:00:00'), mon);
    expect(st.won).toBe(true);
    expect(st.retry).toBeNull();
    expect(bossBattleCopy(st).result).toBe('win');
  });
  test('5장 묶음은 3장부터 승리', () => {
    const five = ids(5);
    expect(bossState(five, round(five, 2, '2026-12-07T20:00:00'), mon).won).toBe(false);
    expect(bossState(five, round(five, 3, '2026-12-07T20:00:00'), mon).won).toBe(true);
    expect(bossResult(3, 5)).toBe('win');
    expect(bossResult(5, 10)).toBe('tried');
  });
});

describe('§4.2 다시 도전 시각표(한국 시각)', () => {
  const ten = ids(10);
  test('월 20:00 패 → 화 03:59 불가 → 화 04:00 가능 → 화 패 → 화 23:00 불가 → 수 승 → 그 주 내내 없음', () => {
    const r1 = round(ten, 5, '2026-12-07T20:00:00');
    expect(bossState(ten, r1, dayK('2026-12-08T03:59:00')).retry).toBe('tomorrow');
    expect(bossState(ten, r1, dayK('2026-12-08T04:00:00')).retry).toBe('can');
    // 버튼만 누르고 0장: 기록이 없으므로 상태 그대로(기회 유지)
    expect(bossState(ten, r1, dayK('2026-12-08T05:00:00')).retry).toBe('can');
    const r2 = [...r1, ...round(ten, 4, '2026-12-08T10:00:00')];
    const st2 = bossState(ten, r2, dayK('2026-12-08T23:00:00'));
    expect(st2.rounds.map((r) => [r.no, r.correct, r.finished])).toEqual([[1, 5, true], [2, 4, true]]);
    expect(st2.retry).toBe('tomorrow');
    expect(st2.rounds[1].wrong).toEqual(ten.slice(4));
    const r3 = [...r2, ...round(ten, 6, '2026-12-09T09:00:00')];
    for (const at of ['2026-12-09T10:00:00', '2026-12-11T12:00:00', '2026-12-13T23:00:00']) {
      const st = bossState(ten, r3, dayK(at));
      expect(st.won).toBe(true);
      expect(st.retry).toBeNull();
    }
    const copy = bossBattleCopy(bossState(ten, r3, dayK('2026-12-09T10:00:00')));
    expect(copy).toEqual({ hp: 0, result: 'win', completed_at: K('2026-12-09T09:09:00').toISOString() });
  });
  test('일요일 패 → 다음 주 문구(월 03:00 도 같은 학습일)', () => {
    const r1 = round(ten, 5, '2026-12-13T20:00:00');
    expect(bossState(ten, r1, dayK('2026-12-13T21:00:00')).retry).toBe('next_week');
    expect(bossState(ten, r1, dayK('2026-12-14T03:00:00')).retry).toBe('next_week');
    // 토요일에 졌으면 일요일엔 다시 도전 가능
    const sat = round(ten, 5, '2026-12-12T20:00:00');
    expect(bossState(ten, sat, dayK('2026-12-13T10:00:00')).retry).toBe('can');
  });
  test('중간에 떠난 판은 이어서: 3장 푼 판 → 7장 남음, 판 번호 그대로, 날짜는 첫 답의 학습일', () => {
    const part = round(ten.slice(0, 3), 2, '2026-12-07T20:00:00');
    const st = bossState(ten, part, dayK('2026-12-09T10:00:00'));
    expect(st.rounds).toHaveLength(1);
    expect(st.rounds[0]).toMatchObject({ no: 1, answered: 3, finished: false, day: dayK('2026-12-07T20:00:00') });
    expect(st.remaining).toEqual(ten.slice(3));
    expect(st.retry).toBeNull();
    expect(bossBattleCopy(st)).toEqual({ hp: 7, result: null, completed_at: null });
    // 2판 중간: 지금 판 = 카드별 기록 수의 최댓값
    const mid = [...round(ten, 5, '2026-12-07T20:00:00'), ...round(ten.slice(0, 4), 4, '2026-12-08T10:00:00')];
    const st2 = bossState(ten, mid, dayK('2026-12-08T11:00:00'));
    expect(st2.rounds.at(-1)).toMatchObject({ no: 2, answered: 4, finished: false });
    expect(st2.remaining).toEqual(ten.slice(4));
    expect(bossBattleCopy(st2, 'tried')).toEqual({ hp: 6, result: 'tried', completed_at: K('2026-12-07T20:09:00').toISOString() });
  });
  test('이긴 결과는 고정: 사본의 이전 결과가 win 이면 내리지 않는다, 묶음 밖 카드 기록은 무시', () => {
    expect(bossBattleCopy(bossState(ten, [], 0), 'win').result).toBe('win');
    const st = bossState(ten, [...round(ten, 6, '2026-12-07T20:00:00'), ...round(['en:w:other:meaning_recall'], 0, '2026-12-07T21:00:00')], 0);
    expect(st.rounds).toHaveLength(1);
    expect(bossBattleCopy(bossState(ten, [], 0))).toEqual({ hp: 10, result: null, completed_at: null });
  });
});

describe('bossChoices (B-1) 단위', () => {
  const W = (noteId: string, pos: string, meanings: string[], synonyms: string[] = [], deckId = 'd1'): BossChoiceWord =>
    ({ noteId, deckId, word: noteId, pos, meanings, synonyms });
  const card = W('aspect', '명', ['측면', '양상'], ['aspect', 'side', 'feature']);
  const pool = [
    card,
    W('side', '명', ['옆', '쪽']), // 유의어 → 제외
    W('facet', '명', ['(보석의) 측면', '국면']), // 조각 '측면' 겹침 → 제외
    W('apple', '명', ['사과']), W('river', '명', ['강']), W('law', '명', ['법']), W('tree', '명', ['나무']),
    W('run', '동', ['달리다']), W('big', '형', ['큰']),
    W('far', '명', ['멀리'], [], 'd2'), // 다른 묶음
  ];
  test('정답 1개 + 같은 품사 오답 3개, 겹침·유의어 제외, 서로 다름', () => {
    const r = bossChoices(card, pool, { week: '2026-W50', round: 1 });
    expect(r.choices).toHaveLength(4);
    expect(new Set(r.choices).size).toBe(4);
    expect(r.choices[r.correctIndex]).toBe('측면, 양상');
    expect(r.choices.filter((c) => c === r.correct)).toHaveLength(1);
    const wrong = r.choices.filter((_, i) => i !== r.correctIndex);
    expect(wrong.every((m) => ['사과', '강', '법', '나무'].includes(m))).toBe(true);
  });
  test('같은 (주·판·카드)면 같은 결과, 판이 바뀌면 정답 자리가 바뀐다', () => {
    const a = bossChoices(card, pool, { week: '2026-W50', round: 1 });
    expect(bossChoices(card, [...pool], { week: '2026-W50', round: 1 })).toEqual(a);
    const b = bossChoices(card, pool, { week: '2026-W50', round: 2 });
    expect(b.correctIndex).not.toBe(a.correctIndex);
  });
  test('같은 품사가 3개 안 되면 품사 무관하게 같은 묶음에서 채운다', () => {
    const small = [card, W('apple', '명', ['사과']), W('run', '동', ['달리다']), W('big', '형', ['큰']), W('far', '명', ['멀리'], [], 'd2')];
    const r = bossChoices(card, small, { week: 'w', round: 1 });
    expect(r.choices.filter((_, i) => i !== r.correctIndex).sort()).toEqual(['달리다', '사과', '큰'].sort());
  });
  test('뜻 조각: 쉼표로 나누고 괄호를 뗀다', () => {
    expect([...meaningPieces(['(보석의) 측면', '매체, 수단'])]).toEqual(['측면', '매체', '수단']);
  });
});
