import { boxFromStability, EASY_MAX_RESPONSE_MS, mapRating, Rating, unlockedLayers } from './rules';

describe('mapRating', () => {
  it('몰랐다 → Again (힌트·시간 무관)', () => {
    expect(mapRating({ knew: false, hintsUsed: 0, responseMs: 500, firstSeen: false })).toBe(Rating.Again);
    expect(mapRating({ knew: false, hintsUsed: 2, responseMs: 9000, firstSeen: false })).toBe(Rating.Again);
  });
  it('힌트2·힌트1 후 알았다 → Hard (빨라도)', () => {
    expect(mapRating({ knew: true, hintsUsed: 2, responseMs: 500, firstSeen: false })).toBe(Rating.Hard);
    expect(mapRating({ knew: true, hintsUsed: 1, responseMs: 500, firstSeen: false })).toBe(Rating.Hard);
  });
  it('힌트 없이 → Good, 3초 미만이면 Easy (경계 포함)', () => {
    expect(mapRating({ knew: true, hintsUsed: 0, responseMs: EASY_MAX_RESPONSE_MS, firstSeen: false })).toBe(Rating.Good);
    expect(mapRating({ knew: true, hintsUsed: 0, responseMs: EASY_MAX_RESPONSE_MS - 1, firstSeen: false })).toBe(Rating.Easy);
    expect(mapRating({ knew: true, hintsUsed: 0, responseMs: 8000, firstSeen: false })).toBe(Rating.Good);
  });
  it('처음 보는 카드는 힌트 없이 3초 안에 알아도 Good (두 번째 만남부터 Easy 가능)', () => {
    expect(mapRating({ knew: true, hintsUsed: 0, responseMs: 500, firstSeen: true })).toBe(Rating.Good);
    expect(mapRating({ knew: true, hintsUsed: 0, responseMs: 500, firstSeen: false })).toBe(Rating.Easy);
    expect(mapRating({ knew: true, hintsUsed: 1, responseMs: 500, firstSeen: true })).toBe(Rating.Hard);
    expect(mapRating({ knew: false, hintsUsed: 0, responseMs: 500, firstSeen: true })).toBe(Rating.Again);
  });
});

describe('boxFromStability', () => {
  it.each([
    [0, 1], [2.99, 1], [3, 2], [9.99, 2], [10, 3], [29.99, 3], [30, 4], [400, 4],
  ])('S=%p → 상자 %p', (s, b) => expect(boxFromStability(s)).toBe(b));
});

describe('unlockedLayers', () => {
  it('상자 1: 뜻만', () => expect(unlockedLayers(1, true)).toEqual(['meaning']));
  it('상자 2: 뜻·예문', () => expect(unlockedLayers(2, true)).toEqual(['meaning', 'example']));
  it('상자 3 이상: 뉘앙스까지 (nuance 있는 note만)', () => {
    expect(unlockedLayers(3, true)).toEqual(['meaning', 'example', 'nuance']);
    expect(unlockedLayers(4, false)).toEqual(['meaning', 'example']);
  });
});
