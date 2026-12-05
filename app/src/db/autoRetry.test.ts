import { shouldAutoRetry } from './autoRetry';

describe('shouldAutoRetry', () => {
  it('Sync operation timeout 이고 아직 재시도 안 했으면 true', () => {
    expect(shouldAutoRetry('Error: Sync operation timeout', false)).toBe(true);
  });
  it('이미 한 번 재시도했으면 false', () => {
    expect(shouldAutoRetry('Error: Sync operation timeout', true)).toBe(false);
  });
  it('다른 오류는 false', () => {
    expect(shouldAutoRetry('no such table: card', false)).toBe(false);
  });
});
