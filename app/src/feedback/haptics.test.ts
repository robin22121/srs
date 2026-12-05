const mockNotify = jest.fn((_t: unknown) => Promise.resolve());

jest.mock('expo-haptics', () => ({
  notificationAsync: (t: unknown) => mockNotify(t),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
}));
jest.mock('../db/open', () => ({ getAppDbs: jest.fn() }));
jest.mock('../db/user', () => ({ userRepo: jest.fn() }));

import { hapticAnswer, hapticCelebrate, hapticRate, hapticsOn, setHapticsEnabled } from './haptics';

beforeEach(() => { jest.clearAllMocks(); setHapticsEnabled(true); });

test('설정 값: 0 이면 끔, 없거나 1 이면 켬(기본 켜짐)', () => {
  expect(hapticsOn(undefined)).toBe(true);
  expect(hapticsOn(null)).toBe(true);
  expect(hapticsOn('1')).toBe(true);
  expect(hapticsOn('0')).toBe(false);
});

test('켜져 있으면: 알아요 = 성공, 모르겠어요·틀림 = 경고, 색종이 = 성공', () => {
  hapticRate(true);
  hapticRate(false);
  hapticAnswer(true);
  hapticAnswer(false);
  hapticCelebrate();
  expect(mockNotify.mock.calls.map((c) => c[0])).toEqual(['success', 'warning', 'success', 'warning', 'success']);
});

test('꺼져 있으면 아무것도 부르지 않는다', () => {
  setHapticsEnabled(false);
  hapticRate(true);
  hapticAnswer(false);
  hapticCelebrate();
  expect(mockNotify).not.toHaveBeenCalled();
});

test('진동 호출이 실패해도 오류가 밖으로 나오지 않는다', () => {
  mockNotify.mockImplementationOnce(() => Promise.reject(new Error('no vibrator')));
  expect(() => hapticRate(true)).not.toThrow();
  mockNotify.mockImplementationOnce(() => { throw new Error('sync'); });
  expect(() => hapticRate(false)).not.toThrow();
});
