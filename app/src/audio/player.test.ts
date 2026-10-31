const fakePlayer = { play: jest.fn(), pause: jest.fn(), replace: jest.fn() };
const mockCreate = jest.fn((_src: unknown) => fakePlayer);
const mockSetMode = jest.fn((_mode: unknown) => Promise.resolve());

// 팩토리는 import 시점에 돌므로 mock 변수는 호출 시점에만 읽는다.
jest.mock('expo-audio', () => ({
  createAudioPlayer: (src: unknown) => mockCreate(src),
  setAudioModeAsync: (mode: unknown) => mockSetMode(mode),
}));
jest.mock('../content/audioMap', () => ({
  audioMap: { 'en:w:evolve': { word: 11, ex1: 12, ex2: 13 }, 'en:w:half': { ex1: 22 } },
}));

import { audioFor, initAudio, makeAutoSpeaker, play } from './player';

beforeEach(() => jest.clearAllMocks());

test('audioFor: 있으면 require 번호, 없으면 undefined', () => {
  expect(audioFor('en:w:evolve', 'word')).toBe(11);
  expect(audioFor('en:w:half', 'word')).toBeUndefined();
  expect(audioFor('en:w:none', 'ex1')).toBeUndefined();
});

test('play: 플레이어 1개를 만들고, 다음부터는 멈춘 뒤 소스만 바꿔 재생', () => {
  expect(play(11)).toBe(true);
  expect(play(12)).toBe(true);
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(fakePlayer.pause).toHaveBeenCalledTimes(1);
  expect(fakePlayer.replace).toHaveBeenCalledWith(12);
  expect(fakePlayer.play).toHaveBeenCalledTimes(2);
});

test('play: 예외는 삼키고 false', () => {
  fakePlayer.play.mockImplementationOnce(() => { throw new Error('NotAllowedError'); });
  expect(play(11)).toBe(false);
});

test('initAudio: playsInSilentMode 를 한 번만 설정', () => {
  initAudio();
  initAudio();
  expect(mockSetMode).toHaveBeenCalledTimes(1);
  expect(mockSetMode).toHaveBeenCalledWith({ playsInSilentMode: true });
});

test('자동 재생: 음성 없으면 재생 안 함, 같은 noteId 는 1회, 바뀌면 다시', () => {
  const playFn = jest.fn(() => true);
  const sp = makeAutoSpeaker(playFn);
  sp.word('en:w:half');
  expect(playFn).not.toHaveBeenCalled();
  sp.word('en:w:evolve');
  sp.word('en:w:evolve');
  expect(playFn).toHaveBeenCalledTimes(1);
  expect(playFn).toHaveBeenLastCalledWith(11);
  sp.word('en:w:half');
  sp.word('en:w:evolve');
  expect(playFn).toHaveBeenCalledTimes(2);
});

test('자동 재생: 예문은 단어와 따로 noteId 당 1회(ex1)', () => {
  const playFn = jest.fn(() => true);
  const sp = makeAutoSpeaker(playFn);
  sp.word('en:w:evolve');
  sp.example('en:w:evolve');
  sp.example('en:w:evolve');
  expect(playFn.mock.calls).toEqual([[11], [12]]);
});
