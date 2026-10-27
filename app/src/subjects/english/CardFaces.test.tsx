import { fireEvent, render, screen } from '@testing-library/react-native';
import { BackFace, FrontFace, type CardModel } from './CardFaces';
import { buildExampleCloze, buildNuanceChoice, type WordFields } from './templates';

const f: WordFields = {
  word: 'accomplish', pos: '동', meanings: ['성취하다', '해내다'], hint1: 'compl = 채우다', hint2: '끝까지 꽉 채워 ___',
  examples: [
    { en: 'We accomplished our goal before the deadline.', ko: '우리는 마감 전에 목표를 성취했다.' },
    { en: 'You can accomplish a lot in one hour.', ko: '너는 한 시간 안에 많은 일을 해낼 수 있다.' },
  ],
  collocations: [], nuance: { synonyms: ['accomplish', 'achieve', 'complete'], text: 'accomplish 해냄 · achieve 이룸' }, derived: [],
};
const hooks = [
  { id: 'en:w:accomplish#h1', note_id: 'en:w:accomplish', technique_id: 'root_affix', text: '고리1', etymology: 'fact', status: 'active', techniqueName: '어근' },
  { id: 'en:w:accomplish#h2', note_id: 'en:w:accomplish', technique_id: 'visualization', text: '고리2', etymology: 'none', status: 'active', techniqueName: '시각화' },
];
const model = (template: CardModel['template']): CardModel => ({
  cardId: `en:w:accomplish:${template}`, template, layer: 'meaning', fields: f, hooks,
  cloze: template === 'example_cloze' ? buildExampleCloze(f) : null,
  nuance: template === 'nuance_choice' ? buildNuanceChoice(f, 'seed') : null,
});

test('example_cloze 앞면은 표제어를 숨긴다', async () => {
  await render(<FrontFace m={model('example_cloze')} hints={0} picked={null} onPick={() => {}} />);
  expect(screen.queryByText(/accomplished/)).toBeNull();
  expect(screen.getByText('우리는 마감 전에 목표를 성취했다.')).toBeTruthy();
});

test('힌트 사다리: hints 수만큼 보인다', async () => {
  const { rerender } = await render(<FrontFace m={model('meaning_recall')} hints={0} picked={null} onPick={() => {}} />);
  expect(screen.queryByTestId('hint1')).toBeNull();
  await rerender(<FrontFace m={model('meaning_recall')} hints={2} picked={null} onPick={() => {}} />);
  expect(screen.getByTestId('hint1')).toBeTruthy();
  expect(screen.getByTestId('hint2')).toBeTruthy();
});

test('nuance_choice: 보기 3개, 고르면 onPick', async () => {
  const onPick = jest.fn();
  await render(<FrontFace m={model('nuance_choice')} hints={0} picked={null} onPick={onPick} />);
  const opts = screen.getAllByTestId('choice-option');
  expect(opts).toHaveLength(3);
  await fireEvent.press(screen.getByText('achieve'));
  expect(onPick).toHaveBeenCalledWith('achieve');
});

test('뒷면: 오답 표시와 고리 고르기', async () => {
  const onHook = jest.fn();
  await render(<BackFace m={model('nuance_choice')} picked="achieve" hookId="en:w:accomplish#h1" onHook={onHook} />);
  expect(screen.getByText('아쉬워요 — 정답은 accomplish')).toBeTruthy();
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

test('뒷면: roots 가 없으면 아무것도 그리지 않는다', async () => {
  await render(<BackFace m={model('meaning_recall')} picked={null} hookId={null} onHook={() => {}} />);
  expect(screen.queryByTestId('roots-block')).toBeNull();
});
