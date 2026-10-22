import { streakDays, todayCounts } from './stats';
import { newUserCard, type UserCard } from '../engine';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();

describe('streakDays', () => {
  const now = new Date(2026, 9, 22, 9);
  it('기록이 없으면 0', () => expect(streakDays([], now)).toBe(0));
  it('오늘부터 이어진 날 수(월 경계 포함)', () => {
    expect(streakDays([at(2026, 10, 22), at(2026, 10, 21), at(2026, 10, 20, 1), at(2026, 10, 20, 23)], now)).toBe(3);
    expect(streakDays([at(2026, 10, 1), at(2026, 9, 30), at(2026, 9, 29)], new Date(2026, 9, 1, 8))).toBe(3);
  });
  it('오늘 아직 안 했으면 어제부터 센다', () => expect(streakDays([at(2026, 10, 21), at(2026, 10, 20)], now)).toBe(2));
  it('하루 비면 끊긴다', () => {
    expect(streakDays([at(2026, 10, 22), at(2026, 10, 20)], now)).toBe(1);
    expect(streakDays([at(2026, 10, 19)], now)).toBe(0);
  });
});

describe('todayCounts', () => {
  const mk = (id: string, state: UserCard['state']): UserCard => ({ ...newUserCard(id), state });
  it('복습·새 카드·easy_pool 로 나눈다', () => {
    const cards = [mk('a', 'review'), mk('b', 'new'), mk('c', 'new'), mk('d', 'easy_pool'), mk('e', 'learning')];
    expect(todayCounts(['a', 'b', 'c', 'd', 'e'], cards)).toEqual({ due: 2, fresh: 2, pool: 1, total: 5 });
  });
});
