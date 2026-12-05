import {
  BLANK, buildClozeChoices, buildExampleCloze, buildNuanceChoice, clozeBlank, defaultHookId, hashSeed, isCorrectChoice,
  seededShuffle, type WordFields,
} from './templates';

const fields = (over: Partial<WordFields> = {}): WordFields => ({
  word: 'accomplish',
  pos: '동',
  meanings: ['성취하다', '해내다'],
  hint1: 'compl = 채우다',
  hint2: '끝까지 꽉 채워 ___',
  examples: [
    { en: 'We accomplished our goal before the deadline.', ko: '우리는 마감 전에 목표를 성취했다.' },
    { en: 'You can accomplish a lot in one hour.', ko: '너는 한 시간 안에 많은 일을 해낼 수 있다.' },
  ],
  collocations: ['accomplish a goal'],
  nuance: { synonyms: ['accomplish', 'achieve', 'complete'], text: '…' },
  derived: [],
  scene: null,
  hints: [],
  antonyms: [],
  ...over,
});

describe('clozeBlank', () => {
  test('활용형(-ed)을 비우고 원문 조각을 돌려준다', () => {
    expect(clozeBlank('We accomplished our goal.', 'accomplish')).toEqual({
      text: `We ${BLANK} our goal.`, answers: ['accomplished'],
    });
  });
  test('문장 첫머리 대문자도 비운다', () => {
    expect(clozeBlank('Explore the cave. They explored it.', 'explore')).toEqual({
      text: `${BLANK} the cave. They ${BLANK} it.`, answers: ['Explore', 'explored'],
    });
  });
  test('-y → -ies, 자음 겹침 -ed', () => {
    expect(clozeBlank('She carries a bag.', 'carry').answers).toEqual(['carries']);
    expect(clozeBlank('He stopped there.', 'stop').answers).toEqual(['stopped']);
  });
  test('다른 단어 속 부분 일치는 비우지 않는다', () => {
    expect(clozeBlank('The category is new.', 'cat')).toEqual({ text: 'The category is new.', answers: [] });
  });
  test('여러 단어 표제어는 구 전체, 마지막 단어만 활용', () => {
    expect(clozeBlank('She looked after the kids.', 'look after')).toEqual({
      text: 'She looked after the kids.', answers: [],
    });
    expect(clozeBlank('Never give up. He gave up.', 'give up')).toEqual({
      text: `Never ${BLANK}. He gave up.`, answers: ['give up'],
    });
  });
  test('곡선 아포스트로피·구두점 보존', () => {
    expect(clozeBlank('It’s a jeans day, jeans!', 'jeans').text).toBe(`It’s a ${BLANK} day, ${BLANK}!`);
  });
});

describe('buildExampleCloze', () => {
  test('첫 예문을 쓰고 한국어 뜻을 붙인다', () => {
    expect(buildExampleCloze(fields())).toEqual({
      text: `We ${BLANK} our goal before the deadline.`,
      ko: '우리는 마감 전에 목표를 성취했다.',
      answers: ['accomplished'],
    });
  });
});

describe('buildNuanceChoice', () => {
  test('둘째 예문을 비우고 유의어 보기(표제어 포함)를 만든다', () => {
    const c = buildNuanceChoice(fields(), 'en:w:accomplish:nuance_choice')!;
    expect(c.text).toBe(`You can ${BLANK} a lot in one hour.`);
    expect([...c.choices].sort()).toEqual(['accomplish', 'achieve', 'complete']);
    expect(c.correct).toBe('accomplish');
    expect(isCorrectChoice(c, 'Accomplish ')).toBe(true);
    expect(isCorrectChoice(c, 'achieve')).toBe(false);
  });
  test('같은 시드면 같은 순서', () => {
    const a = buildNuanceChoice(fields(), 's1')!.choices;
    expect(buildNuanceChoice(fields(), 's1')!.choices).toEqual(a);
  });
  test('유의어에 표제어가 없거나 중복이면 보정', () => {
    const c = buildNuanceChoice(fields({ nuance: { synonyms: ['achieve', 'Achieve', 'complete'], text: '' } }), 'x')!;
    expect([...c.choices].sort()).toEqual(['accomplish', 'achieve', 'complete']);
  });
  test('nuance 없으면 null, 예문 하나면 그것을 쓴다', () => {
    expect(buildNuanceChoice(fields({ nuance: null }), 'x')).toBeNull();
    const one = fields({ examples: [{ en: 'They accomplish it.', ko: '그들은 해낸다.' }] });
    expect(buildNuanceChoice(one, 'x')!.text).toBe(`They ${BLANK} it.`);
  });
});

describe('seededShuffle / defaultHookId', () => {
  test('셔플은 원소를 보존하고 원본을 바꾸지 않는다', () => {
    const src = [1, 2, 3, 4, 5, 6];
    const out = seededShuffle(src, hashSeed('k'));
    expect([...out].sort()).toEqual(src);
    expect(src).toEqual([1, 2, 3, 4, 5, 6]);
  });
  test('저장된 고리가 active 면 그것, 없으면 소리 → 장면 → 첫 고리', () => {
    const root = { id: 'a#h1', technique_id: 'root_affix' };
    const scene = { id: 'a#h2', technique_id: 'visualization' };
    const sound = { id: 'a#h3', technique_id: 'keyword_sound' };
    expect(defaultHookId([root, scene, sound], 'a#h2')).toBe('a#h2'); // 저장된 선택 우선
    expect(defaultHookId([root, scene, sound], 'a#h9')).toBe('a#h3'); // 소리 있음
    expect(defaultHookId([root, scene], null)).toBe('a#h2'); // 장면만
    expect(defaultHookId([root], null)).toBe('a#h1'); // 어근만
    expect(defaultHookId([], null)).toBeNull();
  });
});

describe('buildClozeChoices', () => {
  const pool = [
    { word: 'accomplish', pos: '동' }, { word: 'achieve', pos: '동' }, { word: 'fail', pos: '동' }, { word: 'partial', pos: '형' },
    { word: 'accompany', pos: '동' }, { word: 'borrow', pos: '동' }, { word: 'invite', pos: '동' }, { word: 'Garden', pos: '명' },
    { word: 'sunset', pos: '명' }, { word: 'borrow', pos: '동' }, { word: 'deliver', pos: '동' },
  ];
  const f = fields({ antonyms: ['fail'], roots: [{ root: 'part', gloss: '부분', words: [{ word: 'partial', meaning: '부분적인' }] }] });

  test('보기 4개 서로 다름, 정답 1개, 표제어 그대로', () => {
    const c = buildClozeChoices(f, pool, 's');
    expect(c).toHaveLength(4);
    expect(new Set(c).size).toBe(4);
    expect(c.filter((x) => x === 'accomplish')).toHaveLength(1);
  });
  test('유의어·반의어·같은 어근·앞 4글자 같은 단어는 빼고, 같은 품사를 먼저 쓴다', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const c = buildClozeChoices(f, pool, seed);
      for (const bad of ['achieve', 'fail', 'partial', 'accompany']) expect(c).not.toContain(bad);
      expect([...c].sort()).toEqual(['accomplish', 'borrow', 'deliver', 'invite']);
    }
  });
  test('같은 품사가 모자라면 다른 품사로 채운다', () => {
    const c = buildClozeChoices(f, [{ word: 'borrow', pos: '동' }, { word: 'garden', pos: '명' }, { word: 'sunset', pos: '명' }], 's');
    expect([...c].sort()).toEqual(['accomplish', 'borrow', 'garden', 'sunset']);
  });
  test('같은 씨앗이면 같은 결과, 씨앗이 다르면 자리가 바뀐다', () => {
    expect(buildClozeChoices(f, pool, 'x')).toEqual(buildClozeChoices(f, [...pool], 'x'));
    const orders = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((s) => buildClozeChoices(f, pool, s).join('|')));
    expect(orders.size).toBeGreaterThan(1);
  });
});
