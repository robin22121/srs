import { bossProgress, bossResult, BOSS_CAP, isoWeekId, isoWeekStart, openWeeklyBattle, pickBossCards, type BossBattleRow } from './boss';

const L = (card_id: string, rating: 1 | 2 | 3 | 4, reviewed_at: Date, source: 'study' | 'boss' | 'diagnosis' = 'study') =>
  ({ card_id, rating, source, reviewed_at: reviewed_at.toISOString() });
const U = (card_id: string, box: number, state: 'review' | 'easy_pool' | 'new' = 'review') => ({ card_id, box, state });

class FakeStore {
  rows = new Map<string, BossBattleRow>();
  getBattle = (w: string) => this.rows.get(w);
  insertBattle = (r: BossBattleRow) => { if (this.rows.has(r.week_id)) throw new Error('dup'); this.rows.set(r.week_id, r); };
  updateBattleCards = (w: string, json: string, hp: number) => { this.rows.set(w, { ...this.rows.get(w)!, card_ids_json: json, hp }); };
}

describe('isoWeekId / isoWeekStart', () => {
  test('일요일 → 월요일에 주가 바뀐다 (ISO)', () => {
    expect(isoWeekId(new Date(2026, 9, 25, 23, 59))).toBe('2026-W43'); // 일
    expect(isoWeekId(new Date(2026, 9, 26, 0, 0))).toBe('2026-W44'); // 월
    expect(isoWeekId(new Date(2026, 9, 19, 12))).toBe('2026-W43'); // 월
  });
  test('연말·연초 경계(ISO 주 연도)', () => {
    expect(isoWeekId(new Date(2026, 11, 31))).toBe('2026-W53'); // 2026 은 53주
    expect(isoWeekId(new Date(2027, 0, 3))).toBe('2026-W53');
    expect(isoWeekId(new Date(2027, 0, 4))).toBe('2027-W01');
    expect(isoWeekId(new Date(2025, 11, 29))).toBe('2026-W01'); // 2025-12-29(월)는 2026년 1주
  });
  test('isoWeekStart 는 isoWeekId 의 역', () => {
    for (const d of [new Date(2026, 9, 21), new Date(2027, 0, 1), new Date(2025, 11, 30), new Date(2026, 2, 8)]) {
      const w = isoWeekId(d);
      const start = isoWeekStart(w);
      expect(start.getDay()).toBe(1);
      expect(isoWeekId(start)).toBe(w);
      expect(start.getTime()).toBeLessThanOrEqual(d.getTime());
      expect(d.getTime() - start.getTime()).toBeLessThan(7 * 86_400_000 + 3_600_000);
    }
  });
});

describe('pickBossCards', () => {
  const now = new Date(2026, 9, 25, 20, 0);
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  test('Again 이 있었거나 상자 ≤2 인 카드만, 7일 밖·진단·easy_pool·new 제외', () => {
    const ids = pickBossCards({
      now,
      logs: [
        L('a', 1, ago(2)), L('a', 3, ago(1)), // Again 있음, 지금 상자 4 → 포함
        L('b', 3, ago(2)), // 상자 2 → 포함
        L('c', 3, ago(2)), // 상자 3, Again 없음 → 제외
        L('d', 1, ago(8)), // 7일 밖 → 제외
        L('e', 1, ago(1), 'diagnosis'), // 진단 → 제외
        L('f', 1, ago(1)), // easy_pool → 제외
        L('g', 1, ago(1)), // new → 제외
        L('h', 1, ago(0.5), 'boss'), // 보스 로그도 센다 → 포함
      ],
      userCards: [U('a', 4), U('b', 2), U('c', 3), U('d', 1), U('e', 1), U('f', 1, 'easy_pool'), U('g', 1, 'new'), U('h', 1)],
    });
    expect(ids).toEqual(['h', 'a', 'b']); // Again 수 → 낮은 상자 → id
  });
  test('상한 BOSS_CAP', () => {
    const logs = Array.from({ length: 30 }, (_, i) => L(`c${String(i).padStart(2, '0')}`, 1, ago(1)));
    const userCards = logs.map((l) => U(l.card_id, 1));
    expect(pickBossCards({ now, logs, userCards })).toHaveLength(BOSS_CAP);
    expect(pickBossCards({ now, logs, userCards, cap: 5 })).toHaveLength(5);
  });
});

describe('openWeeklyBattle: 주 경계를 넘기는 고정 시계', () => {
  const sunday = new Date(2026, 9, 25, 22, 0); // 2026-W43 일요일 밤
  const monday = new Date(2026, 9, 26, 8, 0); // 2026-W44 월요일 아침
  const logs = [L('a', 1, new Date(2026, 9, 24, 10)), L('b', 3, new Date(2026, 9, 24, 11))];
  const userCards = [U('a', 1), U('b', 2)];

  test('일요일에 만든 전투는 월요일에 새 전투를 만들고 옛 전투는 그대로 남는다', () => {
    const store = new FakeStore();
    const first = openWeeklyBattle(store, { logs, userCards }, sunday)!;
    expect(first.created).toBe(true);
    expect(first.battle.week_id).toBe('2026-W43');
    expect(JSON.parse(first.battle.card_ids_json)).toEqual(['a', 'b']);
    expect(first.battle.hp).toBe(2);
    const old = { ...first.battle };

    // 같은 주에 다시 열면 같은 전투(한 장이라도 풀었으면 후보가 바뀌어도 다시 뽑지 않는다)
    const again = openWeeklyBattle(store, { logs: [...logs, L('z', 1, sunday)], userCards: [...userCards, U('z', 1)], weekBossLogCount: 1 }, new Date(2026, 9, 25, 23, 59))!;
    expect(again.created).toBe(false);
    expect(again.battle).toEqual(old);

    // 월요일: 새 주 → 새 전투
    const next = openWeeklyBattle(store, { logs: [...logs, L('z', 1, new Date(2026, 9, 25, 23))], userCards: [...userCards, U('z', 1)] }, monday)!;
    expect(next.created).toBe(true);
    expect(next.battle.week_id).toBe('2026-W44');
    expect(JSON.parse(next.battle.card_ids_json)).toEqual(['a', 'z', 'b']);
    expect([...store.rows.keys()]).toEqual(['2026-W43', '2026-W44']);
    expect(store.rows.get('2026-W43')).toEqual(old); // 옛 전투 불변
  });
  test('아직 한 장도 풀지 않았으면 열 때마다 묶음을 다시 고른다(주 초 1장 → 기록이 늘면 커진다)', () => {
    const store = new FakeStore();
    const first = openWeeklyBattle(store, { logs: [logs[0]], userCards: [userCards[0]] }, sunday)!;
    expect(JSON.parse(first.battle.card_ids_json)).toEqual(['a']);
    expect(first.battle.hp).toBe(1);
    const second = openWeeklyBattle(store, { logs, userCards, weekBossLogCount: 0 }, new Date(2026, 9, 25, 23))!;
    expect(second.created).toBe(false);
    expect(JSON.parse(second.battle.card_ids_json)).toEqual(['a', 'b']);
    expect(second.battle.hp).toBe(2);
    expect(store.rows.get('2026-W43')).toEqual(second.battle);
  });
  test('한 장이라도 풀었거나 결과가 있거나 hp가 줄었으면 그대로 둔다', () => {
    const store = new FakeStore();
    openWeeklyBattle(store, { logs: [logs[0]], userCards: [userCards[0]] }, sunday);
    const before = { ...store.rows.get('2026-W43')! };
    const played = openWeeklyBattle(store, { logs, userCards, weekBossLogCount: 1 }, sunday)!;
    expect(played.battle).toEqual(before);
    store.rows.set('2026-W43', { ...before, result: 'tried' });
    expect(openWeeklyBattle(store, { logs, userCards, weekBossLogCount: 0 }, sunday)!.battle.card_ids_json).toBe(before.card_ids_json);
    store.rows.set('2026-W43', { ...before, hp: 0 });
    expect(openWeeklyBattle(store, { logs, userCards, weekBossLogCount: 0 }, sunday)!.battle.card_ids_json).toBe(before.card_ids_json);
  });
  test('다시 고른 후보가 0이면 기존 행을 그대로 둔다', () => {
    const store = new FakeStore();
    openWeeklyBattle(store, { logs: [logs[0]], userCards: [userCards[0]] }, sunday);
    const before = { ...store.rows.get('2026-W43')! };
    expect(openWeeklyBattle(store, { logs: [], userCards: [], weekBossLogCount: 0 }, sunday)!.battle).toEqual(before);
  });
  test('후보가 없으면 행을 만들지 않는다', () => {
    const store = new FakeStore();
    expect(openWeeklyBattle(store, { logs: [], userCards: [] }, monday)).toBeNull();
    expect(store.rows.size).toBe(0);
  });
});

describe('bossProgress / bossResult', () => {
  test('시도한 카드는 남은 목록에서 빠지고 첫 시도 평가로 센다', () => {
    const p = bossProgress(['a', 'b', 'c'], [
      { card_id: 'a', rating: 1, reviewed_at: '2026-10-26T01:00:00Z' },
      { card_id: 'a', rating: 3, reviewed_at: '2026-10-26T02:00:00Z' }, // 첫 시도가 Again 이므로 안 센다
      { card_id: 'b', rating: 2, reviewed_at: '2026-10-26T03:00:00Z' },
    ]);
    expect(p).toEqual({ remaining: ['c'], knewFirst: 1 });
  });
  test('60% 이상이면 win', () => {
    expect(bossResult(3, 5)).toBe('win');
    expect(bossResult(2, 5)).toBe('tried');
  });
});
