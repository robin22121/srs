import { fireEvent, render, screen } from '@testing-library/react-native';
import { BackFace, FrontFace, IntroFace, type CardModel } from './CardFaces';
import { buildClozeChoices, buildExampleCloze, buildNuanceChoice, clueLabel, type WordFields } from './templates';

const mockPlay = jest.fn((_src: number) => true);
// accomplish 는 단어·예문1 음성만, 그 밖 노트는 음성 없음.
jest.mock('../../audio/player', () => ({
  audioFor: (noteId: string, kind: string) =>
    noteId === 'en:w:accomplish' ? ({ word: 101, ex1: 102 } as Record<string, number>)[kind] : undefined,
  play: (src: number) => mockPlay(src),
}));

// 아이콘 글꼴은 jest 에서 불러올 수 없어 자리표시만 그린다(testID `icon-이름`).
jest.mock('@expo/vector-icons', () => {
  const { createElement } = require('react');
  const { View } = require('react-native');
  return { Ionicons: ({ name, ...p }: { name: string; testID?: string }) => createElement(View, { ...p, testID: p.testID ?? `icon-${name}` }) };
});

const f: WordFields = {
  word: 'accomplish', pos: '동', meanings: ['성취하다', '해내다'], hint1: 'compl = 채우다', hint2: '끝까지 꽉 채워 ___',
  examples: [
    { en: 'We accomplished our goal before the deadline.', ko: '우리는 마감 전에 목표를 성취했다.' },
    { en: 'You can accomplish a lot in one hour.', ko: '너는 한 시간 안에 많은 일을 해낼 수 있다.' },
  ],
  collocations: [], nuance: { synonyms: ['accomplish', 'achieve', 'complete'], text: 'accomplish 해냄 · achieve 이룸' }, derived: [],
  scene: '작업대 위에서 사람들이 마지막 조각을 끼워 퍼즐을 완성하는 장면',
  hints: [
    { kind: 'blank', text: '끝까지 꽉 채워 ___' },
    { kind: 'synonyms', text: 'achieve, complete' },
    { kind: 'antonyms', text: 'fail' },
  ],
  antonyms: [],
};
const hooks = [
  { id: 'en:w:accomplish#h1', note_id: 'en:w:accomplish', technique_id: 'root_affix', text: '고리1', etymology: 'fact', status: 'active', sort: 0, techniqueName: '어근' },
  { id: 'en:w:accomplish#h2', note_id: 'en:w:accomplish', technique_id: 'visualization', text: '고리2', etymology: 'none', status: 'active', sort: 1, techniqueName: '시각화' },
];
const H1 = 'en:w:accomplish#h1';
const H2 = 'en:w:accomplish#h2';
const model = (template: CardModel['template']): CardModel => ({
  cardId: `en:w:accomplish:${template}`, noteId: 'en:w:accomplish', template, layer: 'meaning', fields: f, hooks, freqStar: 2,
  cloze: template === 'example_cloze' ? buildExampleCloze(f) : null,
  clozeChoices: template === 'example_cloze'
    ? buildClozeChoices(f, [{ word: 'borrow', pos: '동' }, { word: 'invite', pos: '동' }, { word: 'garden', pos: '명' }, { word: 'sunset', pos: '명' }], 'seed')
    : null,
  nuance: template === 'nuance_choice' ? buildNuanceChoice(f, 'seed') : null,
});

test('example_cloze 앞면은 표제어를 숨긴다', async () => {
  await render(<FrontFace m={model('example_cloze')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.queryByText(/accomplished/)).toBeNull();
  expect(screen.getByText('우리는 마감 전에 목표를 성취했다.')).toBeTruthy();
});

test('앞면: scene 과 실마리(hint1)는 힌트 없이도 보인다, scene 이 null 이면 박스 생략', async () => {
  const { rerender } = await render(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.getByTestId('card-scene')).toBeTruthy();
  expect(screen.getByText(/퍼즐을 완성하는 장면/)).toBeTruthy();
  expect(screen.getByTestId('hint1')).toBeTruthy();
  expect(screen.queryByTestId('hint2')).toBeNull();
  const noScene = { ...model('meaning_recall'), fields: { ...f, scene: null } };
  await rerender(<FrontFace m={noScene} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.queryByTestId('card-scene')).toBeNull();
});

test('힌트 사다리: 열린 개수만큼 hints[] 가 순서대로 보인다', async () => {
  const { rerender } = await render(<FrontFace m={model('meaning_recall')} hints={1} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.getByTestId('hint2')).toBeTruthy();
  expect(screen.getByText('빈칸')).toBeTruthy();
  expect(screen.queryByTestId('hint3')).toBeNull();
  await rerender(<FrontFace m={model('meaning_recall')} hints={3} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.getByTestId('hint3')).toBeTruthy();
  expect(screen.getByTestId('hint4')).toBeTruthy();
  expect(screen.getByText('유의어')).toBeTruthy();
  expect(screen.getByText('반의어')).toBeTruthy();
  expect(screen.getByText('achieve, complete')).toBeTruthy();
});

test('빈칸·유의어 카드 앞면에는 실마리(hint1)가 없고, 힌트 사다리는 그대로', async () => {
  const { rerender } = await render(<FrontFace m={model('example_cloze')} hints={1} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.queryByTestId('hint1')).toBeNull();
  await rerender(<FrontFace m={model('nuance_choice')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.queryByTestId('hint1')).toBeNull();
  await rerender(<FrontFace m={model('example_cloze')} hints={1} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.getByTestId('hint2')).toBeTruthy();
  expect(screen.queryByTestId('hint3')).toBeNull();
  expect(screen.queryByTestId('card-scene')).toBeNull();
});

test('clueLabel: root_affix 고리가 있으면 어원, 없으면 실마리', () => {
  expect(clueLabel([{ technique_id: 'visualization' }, { technique_id: 'root_affix' }])).toBe('어원');
  expect(clueLabel([{ technique_id: 'visualization' }, { technique_id: 'keyword_sound' }])).toBe('실마리');
  expect(clueLabel([])).toBe('실마리');
});

test('A 결함 방지: 앞면 렌더에 meanings 가 들어 있지 않다', async () => {
  await render(<FrontFace m={model('meaning_recall')} hints={3} picked={null} onPick={() => {}} hookId={H1} />);
  const dump = JSON.stringify(screen.toJSON());
  for (const mean of f.meanings) expect(dump).not.toContain(mean);
});

test('nuance_choice: 보기 3개, 고르면 onPick', async () => {
  const onPick = jest.fn();
  await render(<FrontFace m={model('nuance_choice')} hints={0} picked={null} onPick={onPick} hookId={H1} />);
  const opts = screen.getAllByTestId('choice-option');
  expect(opts).toHaveLength(3);
  await fireEvent.press(screen.getByText('achieve'));
  expect(onPick).toHaveBeenCalledWith('achieve');
});

test('뒷면: 오답 표시와 고리 고르기', async () => {
  const onHook = jest.fn();
  await render(<BackFace m={model('nuance_choice')} picked="achieve" hookId="en:w:accomplish#h1" onHook={onHook} />);
  expect(screen.getByText('아쉬워요 — 정답은 accomplish')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('hook-more'));
  await fireEvent.press(screen.getByText('고리2'));
  expect(onHook).toHaveBeenCalledWith('en:w:accomplish#h2');
});

const roots = [{ root: 'part', gloss: '부분', words: [{ word: 'partial', meaning: '부분적인' }, { word: 'particle', meaning: '입자' }] }];

test('뒷면: roots 가 있으면 어근 고리 아래에 같은 어근 칩을 보여 준다', async () => {
  const m = { ...model('meaning_recall'), fields: { ...f, roots } };
  await render(<BackFace m={m} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.getByTestId('roots-block')).toBeTruthy();
  expect(screen.getByText('part(부분)')).toBeTruthy();
  expect(screen.getByText('partial')).toBeTruthy();
});

test('뒷면: nuance 는 템플릿과 무관하게 항상, antonyms 는 있을 때만', async () => {
  const { rerender } = await render(<BackFace m={model('meaning_recall')} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.getByTestId('nuance-box')).toBeTruthy();
  expect(screen.queryByTestId('antonyms-block')).toBeNull();
  const m = { ...model('meaning_recall'), fields: { ...f, nuance: null, antonyms: ['fail', 'quit'] } };
  await rerender(<BackFace m={m} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.queryByTestId('nuance-box')).toBeNull();
  expect(screen.getByTestId('antonyms-block')).toBeTruthy();
  expect(screen.getByText('반의어 · fail, quit')).toBeTruthy();
  expect(screen.getByText('너는 한 시간 안에 많은 일을 해낼 수 있다.')).toBeTruthy();
});

test('뒷면: roots 가 없으면 아무것도 그리지 않는다', async () => {
  await render(<BackFace m={model('meaning_recall')} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.queryByTestId('roots-block')).toBeNull();
});

test('스피커 버튼: 음성 있는 클립만 보이고 누르면 재생', async () => {
  await render(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  await fireEvent.press(screen.getByTestId('speak-word'));
  expect(mockPlay).toHaveBeenCalledWith(101);
  const { rerender } = await render(<BackFace m={model('meaning_recall')} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.getByTestId('speak-ex1')).toBeTruthy();
  expect(screen.queryByTestId('speak-ex2')).toBeNull();
  await fireEvent.press(screen.getByTestId('speak-ex1'));
  expect(mockPlay).toHaveBeenLastCalledWith(102);
  const silent = { ...model('meaning_recall'), noteId: 'en:w:silent' };
  await rerender(<BackFace m={silent} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.queryByTestId('speak-ex1')).toBeNull();
  await render(<FrontFace m={silent} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.queryByTestId('speak-word')).toBeNull();
});

test('스피커 버튼은 글자 기호 대신 아이콘으로 그려진다', async () => {
  await render(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.getByTestId('speak-word')).toBeTruthy();
  expect(screen.getByTestId('icon-volume-medium')).toBeTruthy();
  expect(screen.queryByText('▶︎')).toBeNull();
  expect(screen.getByLabelText('단어 듣기')).toBeTruthy();
});

test('발음기호: 뒷면 단어 옆 /…/ 과 소개 면 단어 아래, 없으면 안 그린다', async () => {
  const withIpa = { ...model('meaning_recall'), fields: { ...f, ipa: 'əkɑmplɪʃ' } };
  const { rerender } = await render(<BackFace m={withIpa} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.getByTestId('card-ipa').props.children).toBe('/əkɑmplɪʃ/');
  await rerender(<BackFace m={model('meaning_recall')} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.queryByTestId('card-ipa')).toBeNull();
  await rerender(<IntroFace m={withIpa} hookId={null} />);
  expect(screen.getByTestId('intro-ipa').props.children).toBe('/əkɑmplɪʃ/');
});

test('스피커 버튼: 빈칸 카드 앞면에는 단어 버튼이 없다(정답이 들림)', async () => {
  await render(<FrontFace m={model('example_cloze')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.queryByTestId('speak-word')).toBeNull();
});

test('뒷면 ★ 수는 freqStar 와 같고 0 이면 표시가 없고 앞면에는 없다', async () => {
  const back = (m: CardModel) => <BackFace m={m} picked={null} hookId={null} onHook={() => {}} />;
  const { rerender } = await render(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.queryByTestId('card-stars')).toBeNull();
  await rerender(back(model('meaning_recall')));
  expect(screen.getByTestId('card-stars').props.children).toBe('수능 ★★');
  expect(screen.getByLabelText('수능 빈출도 별 2개')).toBeTruthy();
  await rerender(back({ ...model('meaning_recall'), freqStar: 3 }));
  expect(screen.getByTestId('card-stars').props.children).toBe('수능 ★★★');
  await rerender(back({ ...model('meaning_recall'), freqStar: 0 }));
  expect(screen.queryByTestId('card-stars')).toBeNull();
});

test("뒷면: etymology 가 'mnemonic' 인 고리에만 '연상용' 꼬리표", async () => {
  const mixed = [
    { ...hooks[0], etymology: 'mnemonic' },
    { ...hooks[1], etymology: 'fact' },
    { ...hooks[1], id: 'en:w:accomplish#h3', etymology: 'none' },
  ];
  await render(<BackFace m={{ ...model('meaning_recall'), hooks: mixed }} picked={null} hookId={null} onHook={() => {}} />);
  await fireEvent.press(screen.getByTestId('hook-more'));
  expect(screen.getAllByTestId('hook-option')).toHaveLength(3);
  expect(screen.getAllByTestId('hook-mnemonic')).toHaveLength(1);
  expect(screen.getByText('연상용')).toBeTruthy();
});

test('뒷면 순서: 고리 블록이 예문·유의어보다 먼저, 처음엔 고른 고리 하나만', async () => {
  await render(<BackFace m={model('meaning_recall')} picked={null} hookId={H2} onHook={() => {}} />);
  expect(screen.getAllByTestId('hook-option')).toHaveLength(1);
  expect(screen.getByText('다른 고리 보기 (1)')).toBeTruthy();
  const dump = JSON.stringify(screen.toJSON());
  const at = (t: string) => dump.indexOf(t);
  expect(at('암기 고리')).toBeGreaterThan(at('성취하다, 해내다'));
  expect(at('고리2')).toBeLessThan(at('마감 전에'));
  expect(at('고리1')).toBe(-1);
  expect(at('마감 전에')).toBeLessThan(at('유의어 ·'));
});

test('뒷면: 펼치면 나머지가 원래 순서로, 다른 고리를 골라도 자리 순서는 그대로', async () => {
  const { rerender } = await render(<BackFace m={model('meaning_recall')} picked={null} hookId={H2} onHook={() => {}} />);
  await fireEvent.press(screen.getByTestId('hook-more'));
  expect(screen.getByText('다른 고리 접기')).toBeTruthy();
  const order = () => {
    const dump = JSON.stringify(screen.toJSON());
    return dump.indexOf('고리2') < dump.indexOf('고리1');
  };
  expect(order()).toBe(true);
  await rerender(<BackFace m={model('meaning_recall')} picked={null} hookId={H1} onHook={() => {}} />);
  expect(order()).toBe(true);
  expect(screen.getByText('어근 · 내 고리')).toBeTruthy();
});

test('앞면: 실마리(hint1)는 고른 고리가 첫 번째 고리일 때만 보인다', async () => {
  const { rerender } = await render(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.getByTestId('hint1')).toBeTruthy();
  await rerender(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H2} />);
  expect(screen.queryByTestId('hint1')).toBeNull();
  expect(screen.getByTestId('card-word')).toBeTruthy();
});

test('뒷면: 펼쳐서 둘째 고리를 고르고 접으면 둘째 고리가 보인다', async () => {
  const { rerender } = await render(<BackFace m={model('meaning_recall')} picked={null} hookId={H1} onHook={() => {}} />);
  await fireEvent.press(screen.getByTestId('hook-more'));
  await rerender(<BackFace m={model('meaning_recall')} picked={null} hookId={H2} onHook={() => {}} />);
  await fireEvent.press(screen.getByTestId('hook-more'));
  expect(screen.getAllByTestId('hook-option')).toHaveLength(1);
  expect(screen.getByText('시각화 · 내 고리')).toBeTruthy();
  expect(screen.getByText('다른 고리 보기 (1)')).toBeTruthy();
});

test('복습 면: 장면·실마리는 덮여 있고 누르면 펼쳐진다, 보스전(reviewFace 끔)은 처음부터 보인다', async () => {
  const onCover = jest.fn();
  const { rerender } = await render(
    <FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} reviewFace covers={{ scene: false, hint1: false }} onCover={onCover} />);
  expect(screen.queryByTestId('card-scene')).toBeNull();
  expect(screen.queryByTestId('hint1')).toBeNull();
  await fireEvent.press(screen.getByTestId('cover-scene'));
  expect(onCover).toHaveBeenCalledWith('scene');
  await fireEvent.press(screen.getByTestId('cover-hint1'));
  expect(onCover).toHaveBeenCalledWith('hint1');
  await rerender(
    <FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} reviewFace covers={{ scene: true, hint1: true }} onCover={onCover} />);
  expect(screen.getByTestId('card-scene')).toBeTruthy();
  expect(screen.getByTestId('hint1')).toBeTruthy();
  expect(screen.queryByTestId('cover-scene')).toBeNull();
  await rerender(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} hookId={H1} />);
  expect(screen.getByTestId('card-scene')).toBeTruthy();
  expect(screen.getByTestId('hint1')).toBeTruthy();
  expect(screen.queryByTestId('cover-scene')).toBeNull();
});

test('복습 면: 고른 고리가 첫 고리가 아니면 실마리 칸이 없고, 거른 장면(null)이면 장면 칸이 없다', async () => {
  const m = { ...model('meaning_recall'), fields: { ...f, scene: null } };
  await render(<FrontFace m={m} hints={0} picked={null} onPick={() => {}} hookId={H2} reviewFace covers={{ scene: false, hint1: false }} />);
  expect(screen.queryByTestId('cover-scene')).toBeNull();
  expect(screen.queryByTestId('cover-hint1')).toBeNull();
});

test('빈칸 카드 앞면은 복습 면 옵션과 무관하게 그대로', async () => {
  await render(<FrontFace m={model('example_cloze')} hints={0} picked={null} onPick={() => {}} hookId={H1} reviewFace covers={{ scene: false, hint1: false }} />);
  expect(screen.queryByTestId('cover-scene')).toBeNull();
  expect(screen.getByText('우리는 마감 전에 목표를 성취했다.')).toBeTruthy();
});

test('소개 면: 원본 장면·단어·뜻·기본 고리·실마리, 원본이 없으면 걸러진 값, 빈 실마리는 생략', async () => {
  const m = { ...model('meaning_recall'), fields: { ...f, intro_scene: '원본 장면 문장', intro_hint1: '' } };
  const { rerender } = await render(<IntroFace m={m} hookId={H1} />);
  expect(screen.getByText('원본 장면 문장')).toBeTruthy();
  expect(screen.getByTestId('card-word')).toBeTruthy();
  expect(screen.getByTestId('intro-meaning')).toHaveTextContent('성취하다, 해내다');
  expect(screen.getByTestId('intro-hook')).toBeTruthy();
  expect(screen.getByText(/compl = 채우다/)).toBeTruthy(); // intro_hint1 이 빈 글이면 걸러진 hint1
  await rerender(<IntroFace m={{ ...m, fields: { ...f, scene: null, hint1: '' } }} hookId={H1} />);
  expect(screen.queryByTestId('intro-scene')).toBeNull();
  expect(screen.queryByText(/ · /)).toBeNull();
});

test('기본 고리가 첫 고리가 아니면 소개 면에 실마리가 없다', async () => {
  const m = { ...model('meaning_recall'), fields: { ...f, intro_hint1: '' } };
  await render(<IntroFace m={m} hookId={H2} />);
  expect(screen.getByTestId('intro-hook')).toHaveTextContent('시각화고리2');
  expect(screen.queryByText(/compl = 채우다/)).toBeNull();
});

test('example_cloze: 보기 4개(표제어 포함), 고르면 onPick, 고른 뒤 정답 초록·틀림 빨강', async () => {
  const onPick = jest.fn();
  const m = model('example_cloze');
  expect(m.clozeChoices).toHaveLength(4);
  const { rerender } = await render(<FrontFace m={m} hints={0} picked={null} onPick={onPick} hookId={H1} />);
  expect(screen.getAllByTestId('choice-option')).toHaveLength(4);
  await fireEvent.press(screen.getByText('borrow'));
  expect(onPick).toHaveBeenCalledWith('borrow');
  await rerender(<FrontFace m={m} hints={0} picked="borrow" onPick={onPick} hookId={H1} />);
  expect(screen.getAllByTestId('choice-option').every((o) => o.props.accessibilityState?.disabled || o.props.disabled)).toBe(true);
});

test('example_cloze 뒷면: 틀린 보기는 "아쉬워요", 맞으면 "맞았어요"', async () => {
  const { rerender } = await render(<BackFace m={model('example_cloze')} picked="borrow" hookId={null} onHook={() => {}} />);
  expect(screen.getByText('아쉬워요 — 정답은 accomplish')).toBeTruthy();
  await rerender(<BackFace m={model('example_cloze')} picked="accomplish" hookId={null} onHook={() => {}} />);
  expect(screen.getByText('맞았어요')).toBeTruthy();
});

test('뒷면 파생어: 접혀 있다가 "더 보기"로 펼침, 비면 줄이 없다', async () => {
  const m = { ...model('meaning_recall'), fields: { ...f, derived: ['accomplishment (명) 성취', 'accomplished (형) 능숙한'] } };
  const { rerender } = await render(<BackFace m={m} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.getByTestId('derived-more')).toBeTruthy();
  expect(screen.queryByTestId('derived-list')).toBeNull();
  await fireEvent.press(screen.getByTestId('derived-more'));
  expect(screen.getByTestId('derived-list')).toBeTruthy();
  expect(screen.getByText('같은 가족 단어')).toBeTruthy();
  expect(screen.getByText('accomplishment (명) 성취')).toBeTruthy();
  await rerender(<BackFace m={model('meaning_recall')} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.queryByTestId('derived-more')).toBeNull();
});
