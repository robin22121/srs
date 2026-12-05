// 복습 알림: 기기 안에서 예약하는 알림(expo-notifications) 하루 한 번. 원격 푸시는 쓰지 않는다.
// 예약은 반복 1개(고정 identifier)뿐이라 시각을 바꾸면 지우고 다시 건다. 내용에 장수는 넣지 않는다(예약 시점에 알 수 없다).
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/** setting 키: '1' 이면 켬(기본 꺼짐). */
export const REMINDER_ON_KEY = 'reminder_on';
/** setting 키: 하루 중 몇 분째(0~1439). 기본 오후 9시. */
export const REMINDER_TIME_KEY = 'reminder_minutes';
export const DEFAULT_REMINDER_MINUTES = 21 * 60;
export const REMINDER_STEP = 30;

const REMINDER_ID = 'daily-review-reminder';
const CHANNEL_ID = 'review-reminder';

/** 분 → 0~1439 안으로(자정을 넘으면 돌아온다). */
export const wrapMinutes = (m: number): number => ((Math.round(m) % 1440) + 1440) % 1440;

/** 저장된 값 → 분. 없거나 이상하면 기본값. */
export function parseReminderMinutes(v: string | null | undefined): number {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? wrapMinutes(n) : DEFAULT_REMINDER_MINUTES;
}

/** 분 → "오후 9:00". */
export function formatReminderTime(minutes: number): string {
  const m = wrapMinutes(minutes);
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${mm}`;
}

/** 이미 있는 예약을 지우고 매일 그 시각에 한 번 울리게 건다. */
export async function scheduleReminder(minutes: number): Promise<void> {
  const m = wrapMinutes(minutes);
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID);
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: '복습 알림', importance: Notifications.AndroidImportance.DEFAULT });
  }
  await Notifications.scheduleNotificationAsync({
    identifier: REMINDER_ID,
    content: { title: '암기 궁전', body: '오늘 복습할 카드가 기다려요' },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: Math.floor(m / 60), minute: m % 60,
      ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
    },
  });
}

/** 예약을 지운다. */
export async function cancelReminder(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID);
}

/** 켜기: 권한을 확인·요청하고 허락되면 예약. 거부되면 예약하지 않고 'denied'. */
export async function enableReminder(minutes: number): Promise<'on' | 'denied'> {
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return 'denied';
  await scheduleReminder(minutes);
  return 'on';
}
