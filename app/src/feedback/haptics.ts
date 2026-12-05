// 진동(expo-haptics) 부르는 곳은 이 파일 하나. 설정 키 'haptics'('0' 이면 끔, 기본 켜짐)가 꺼져 있으면 부르지 않는다.
// 웹에서는 아무 일도 하지 않고, 실패(진동 없는 기기 등)는 조용히 삼킨다.
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { getAppDbs } from '../db/open';
import { userRepo } from '../db/user';

export const HAPTICS_KEY = 'haptics';

let enabled = true;

/** 설정 값('0' 이면 끔, 없거나 그 밖이면 켬). */
export const hapticsOn = (v: string | null | undefined): boolean => v !== '0';

/** 설정 화면이 스위치를 바꿀 때 그 자리에서 반영. */
export function setHapticsEnabled(on: boolean): void {
  enabled = on;
}

/** 앱 시작 시 한 번: 저장된 설정을 읽어 둔다. */
export function initHaptics(): void {
  if (Platform.OS === 'web') return;
  getAppDbs().then((d) => { enabled = hapticsOn(userRepo(d.user).getSetting(HAPTICS_KEY)); }).catch(() => {});
}

function fire(run: () => Promise<void>): void {
  if (Platform.OS === 'web' || !enabled) return;
  try { run().catch(() => {}); } catch { /* 무시 */ }
}

/** 학습 평가 확정: 알아요 = 가벼운 성공, 모르겠어요 = 가벼운 경고. */
export function hapticRate(knew: boolean): void {
  fire(() => Haptics.notificationAsync(knew ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning));
}

/** 보스전 답: 맞음 = 가벼운 성공, 틀림 = 가벼운 경고. */
export function hapticAnswer(correct: boolean): void {
  hapticRate(correct);
}

/** 완료 화면 색종이 순간. */
export function hapticCelebrate(): void {
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}
