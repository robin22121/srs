import { clampNewCards } from './index';

describe('clampNewCards', () => {
  it('남은 카드 수를 넘지 않는다', () => expect(clampNewCards(20, 7)).toBe(7));
  it('음수·NaN은 0', () => {
    expect(clampNewCards(-3, 10)).toBe(0);
    expect(clampNewCards(NaN, 10)).toBe(0);
  });
  it('소수는 내림', () => expect(clampNewCards(4.9, 10)).toBe(4));
});