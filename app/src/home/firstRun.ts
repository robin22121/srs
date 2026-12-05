import { DIAG_LEVELS } from '../engine';

// 첫 실행 판정: 진단 기록·학습 기록·고른 수준이 모두 없을 때만 참.
export function isFirstRun(s: { hasDiagnosis: boolean; logCount: number; startLevel: string | undefined }): boolean {
  return !s.hasDiagnosis && s.logCount === 0 && !s.startLevel;
}

/** 단어가 한 장이라도 있는 수준(진단 수준 고르기·홈 첫 실행 문구가 같이 쓴다). */
export function levelsWithWords(deckIds: Iterable<string>) {
  const have = new Set(deckIds);
  return DIAG_LEVELS.filter((l) => have.has(l.deckId));
}
