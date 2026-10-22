// 테스트 전용 디버그 훅(웹, 주소에 ?e2e=1 일 때만): Playwright 가 user.db 를 읽어 검증한다.
import { Platform } from 'react-native';
import type { Driver } from './driver';
import { userRepo } from './user';

export function installE2eDebug(user: Driver) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if (!/[?&]e2e=1(&|$)/.test(window.location.search)) return;
  const repo = userRepo(user);
  (window as unknown as { __srsDebug: unknown }).__srsDebug = {
    reviewLog: () => repo.listAllReviewLog(),
    userCards: () => repo.listUserCards(),
    diagnoses: () => repo.listDiagnoses(),
  };
}
