// 첫 실행 판정: 진단 기록·학습 기록·고른 수준이 모두 없을 때만 참.
export function isFirstRun(s: { hasDiagnosis: boolean; logCount: number; startLevel: string | undefined }): boolean {
  return !s.hasDiagnosis && s.logCount === 0 && !s.startLevel;
}
