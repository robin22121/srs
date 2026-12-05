const mockGetPerm = jest.fn();
const mockRequestPerm = jest.fn();
const mockSchedule = jest.fn((_req: unknown) => Promise.resolve('id'));
const mockCancel = jest.fn((_id: string) => Promise.resolve());
const mockChannel = jest.fn((_id: string, _c: unknown) => Promise.resolve(null));

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: () => mockGetPerm(),
  requestPermissionsAsync: () => mockRequestPerm(),
  scheduleNotificationAsync: (r: unknown) => mockSchedule(r),
  cancelScheduledNotificationAsync: (id: string) => mockCancel(id),
  setNotificationChannelAsync: (id: string, c: unknown) => mockChannel(id, c),
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
}));

import { cancelReminder, DEFAULT_REMINDER_MINUTES, enableReminder, formatReminderTime, parseReminderMinutes, scheduleReminder, wrapMinutes } from './reminder';

beforeEach(() => jest.clearAllMocks());

test('시각 계산: 기본 오후 9시, 30분 단위 돌아가기, 표시', () => {
  expect(DEFAULT_REMINDER_MINUTES).toBe(1260);
  expect(parseReminderMinutes(undefined)).toBe(1260);
  expect(parseReminderMinutes('')).toBe(1260);
  expect(parseReminderMinutes('abc')).toBe(1260);
  expect(parseReminderMinutes('510')).toBe(510);
  expect(wrapMinutes(1440 + 30)).toBe(30);
  expect(wrapMinutes(-30)).toBe(1410);
  expect(formatReminderTime(1260)).toBe('오후 9:00');
  expect(formatReminderTime(0)).toBe('오전 12:00');
  expect(formatReminderTime(750)).toBe('오후 12:30');
  expect(formatReminderTime(570)).toBe('오전 9:30');
});

test('켜기: 권한이 이미 있으면 요청 없이 예약 — 기존 예약을 지우고 매일 그 시각에 한 번, 장수는 내용에 없음', async () => {
  mockGetPerm.mockResolvedValue({ granted: true });
  expect(await enableReminder(1260)).toBe('on');
  expect(mockRequestPerm).not.toHaveBeenCalled();
  expect(mockCancel).toHaveBeenCalledTimes(1);
  expect(mockSchedule).toHaveBeenCalledTimes(1);
  const req = mockSchedule.mock.calls[0][0] as { content: { body: string }; trigger: { type: string; hour: number; minute: number } };
  expect(req.trigger).toMatchObject({ type: 'daily', hour: 21, minute: 0 });
  expect(req.content.body).toBe('오늘 복습할 카드가 기다려요');
  expect(req.content.body).not.toMatch(/\d/);
});

test('켜기: 권한이 없으면 요청하고, 허락되면 예약', async () => {
  mockGetPerm.mockResolvedValue({ granted: false });
  mockRequestPerm.mockResolvedValue({ granted: true });
  expect(await enableReminder(570)).toBe('on');
  expect(mockRequestPerm).toHaveBeenCalledTimes(1);
  expect((mockSchedule.mock.calls[0][0] as { trigger: unknown }).trigger).toMatchObject({ hour: 9, minute: 30 });
});

test('켜기: 권한이 거부되면 예약하지 않고 denied', async () => {
  mockGetPerm.mockResolvedValue({ granted: false });
  mockRequestPerm.mockResolvedValue({ granted: false });
  expect(await enableReminder(1260)).toBe('denied');
  expect(mockSchedule).not.toHaveBeenCalled();
});

test('시각 바꾸기: 지우고 다시 건다(예약은 항상 1개)', async () => {
  await scheduleReminder(1290);
  expect(mockCancel).toHaveBeenCalledTimes(1);
  expect(mockSchedule).toHaveBeenCalledTimes(1);
  expect((mockSchedule.mock.calls[0][0] as { trigger: unknown }).trigger).toMatchObject({ hour: 21, minute: 30 });
});

test('끄기: 예약을 지운다', async () => {
  await cancelReminder();
  expect(mockCancel).toHaveBeenCalledTimes(1);
  expect(mockSchedule).not.toHaveBeenCalled();
});
