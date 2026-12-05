import { diagnosisVisible, DIAGNOSIS_ENABLED } from './firstRun';

describe('diagnosisVisible', () => {
  test('진단 접기 상태(상수 false)', () => {
    expect(DIAGNOSIS_ENABLED).toBe(false);
  });
  test('상수·개발자 메뉴 조합', () => {
    expect(diagnosisVisible(false, false)).toBe(false);
    expect(diagnosisVisible(false, true)).toBe(true);
    expect(diagnosisVisible(true, false)).toBe(true);
    expect(diagnosisVisible(true, true)).toBe(true);
  });
});
