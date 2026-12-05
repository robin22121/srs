import { buildReport, type ReportLog } from './report';

// 손으로 만든 로그. 기법 t1(hook h1,h2), t2(hook h3). 카드 c1→note n1(apple), c2→n2(pear), c3→n3(plum).
// elapsed_days ≥ 1 만 유지율에 들어간다(0.5, null, diagnosis 는 제외).
const L = (card_id: string, hook_id: string | null, rating: number, elapsed_days: number | null, source = 'study'): ReportLog =>
  ({ card_id, hook_id, rating, elapsed_days, source });
const log: ReportLog[] = [
  L('c1', 'h1', 3, 1), L('c1', 'h1', 1, 2), L('c1', 'h1', 1, 3), L('c1', 'h1', 1, 5), L('c1', 'h1', 4, 0.5), // c1: 몰랐다 3, 성숙 4건 중 Good 1
  L('c2', 'h2', 4, 2), L('c2', 'h2', 3, 4), L('c2', 'h2', 2, 6), // c2: 성숙 3건 중 Good 2
  L('c3', 'h3', 3, 1), L('c3', 'h3', 3, 2), L('c3', 'h3', 3, 3), L('c3', 'h3', 3, 4), // c3: 성숙 4건 모두 Good
  L('c3', 'h3', 1, null), L('c3', null, 1, 2, 'diagnosis'), // 제외: elapsed null(유지율만), 진단(전부)
];
const report = buildReport({
  log,
  hookTech: new Map([['h1', 't1'], ['h2', 't1'], ['h3', 't2']]),
  cardNote: new Map([['c1', 'n1'], ['c2', 'n2'], ['c3', 'n3']]),
  noteWord: new Map([['n1', 'apple'], ['n2', 'pear'], ['n3', 'plum']]),
});

test('손계산 1) 기법별 유지율: t1 = (1+2)/(4+3) = 3/7, t2 = 4/4', () => {
  const t1 = report.byTechnique.find((r) => r.key === 't1')!;
  const t2 = report.byTechnique.find((r) => r.key === 't2')!;
  expect([t1.good, t1.reviews]).toEqual([3, 7]);
  expect(t1.retention).toBeCloseTo(3 / 7, 10); // 0.4286
  expect([t2.good, t2.reviews, t2.retention]).toEqual([4, 4, 1]);
  expect(report.byTechnique.map((r) => r.key)).toEqual(['t1', 't2']); // 낮은 유지율 먼저
});

test('손계산 2) 고리별 유지율: h1 = 1/4, h2 = 2/3, h3 = 4/4', () => {
  const m = Object.fromEntries(report.byHook.map((r) => [r.key, `${r.good}/${r.reviews}`]));
  expect(m).toEqual({ h1: '1/4', h2: '2/3', h3: '4/4' });
});

test('손계산 3) 저성과 카드: apple 만(몰랐다 3회·전체 5건·유지율 1/4), CSV 한 줄', () => {
  expect(report.lowCards).toHaveLength(1);
  const c = report.lowCards[0];
  expect([c.note_id, c.word, c.hook_id, c.technique, c.again_count, c.reviews, c.retention]).toEqual(['n1', 'apple', 'h1', 't1', 3, 5, 0.25]);
  expect(report.csv).toBe('note_id,word,chosen_hook_id,technique,again_count,reviews,retention\nn1,apple,h1,t1,3,5,0.250\n');
});

test('옵션: 유지율 기준 0.7 이면 pear(2/3)도 저성과', () => {
  const r = buildReport({ log, hookTech: new Map([['h2', 't1']]), cardNote: new Map([['c2', 'n2']]) }, { retentionBelow: 0.7 });
  expect(r.lowCards.map((c) => c.note_id)).toEqual(['n2']);
});

test('B-11: 보스전 기록(source=boss)은 유지율·저성과 카드 어디에도 들어가지 않는다', () => {
  const withBoss = [...log, L('c3', 'h3', 1, 2, 'boss'), L('c3', 'h3', 1, 3, 'boss'), L('c3', 'h3', 1, 4, 'boss'), L('c2', null, 1, 5, 'boss')];
  const r = buildReport({
    log: withBoss,
    hookTech: new Map([['h1', 't1'], ['h2', 't1'], ['h3', 't2']]),
    cardNote: new Map([['c1', 'n1'], ['c2', 'n2'], ['c3', 'n3']]),
    noteWord: new Map([['n1', 'apple'], ['n2', 'pear'], ['n3', 'plum']]),
  });
  expect(r.byTechnique).toEqual(report.byTechnique);
  expect(r.byHook).toEqual(report.byHook);
  expect(r.lowCards).toEqual(report.lowCards);
  expect(r.csv).toBe(report.csv);
});
