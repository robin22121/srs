import { isFirstRun } from './firstRun';

describe('isFirstRun', () => {
  it('기록도 고른 수준도 없을 때만 참', () => {
    expect(isFirstRun({ hasDiagnosis: false, logCount: 0, startLevel: undefined })).toBe(true);
  });
  it('진단·학습 기록·고른 수준 중 하나라도 있으면 거짓', () => {
    expect(isFirstRun({ hasDiagnosis: true, logCount: 0, startLevel: undefined })).toBe(false);
    expect(isFirstRun({ hasDiagnosis: false, logCount: 3, startLevel: undefined })).toBe(false);
    expect(isFirstRun({ hasDiagnosis: false, logCount: 0, startLevel: 'en:s1' })).toBe(false);
  });
});
