import { DIAG_LEVELS } from '../engine';
import { devMenuEnabled } from '../devMenu';

/** 진단 입구(홈·설정·첫 실행 카드)를 보일지. 수준이 셋 이상 되면 다시 켠다(진단 접기 T-1). */
export const DIAGNOSIS_ENABLED = false;

/** 진단 주소(/diagnosis)를 열지. 개발자 메뉴가 켜진 빌드(e2e 포함)에서는 입구가 접혀도 열린다. */
export const diagnosisVisible = (enabled: boolean = DIAGNOSIS_ENABLED, devMenu: boolean = devMenuEnabled()) => enabled || devMenu;

// 첫 실행 판정: 진단 기록·학습 기록·고른 수준이 모두 없을 때만 참.
export function isFirstRun(s: { hasDiagnosis: boolean; logCount: number; startLevel: string | undefined }): boolean {
  return !s.hasDiagnosis && s.logCount === 0 && !s.startLevel;
}

/** 단어가 한 장이라도 있는 수준(진단 수준 고르기·홈 첫 실행 문구가 같이 쓴다). */
export function levelsWithWords(deckIds: Iterable<string>) {
  const have = new Set(deckIds);
  return DIAG_LEVELS.filter((l) => have.has(l.deckId));
}
