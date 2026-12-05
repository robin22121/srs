import { streakDays, todayCounts } from './stats';
import { newUserCard, type UserCard } from '../engine';

// 한국 시각 표기(기기 시간대와 무관). 학습일은 새벽 4시에 바뀐다.
const p2 = (n: number) => String(n).padStart(2, '0');
const at = (y: number, m: number, d: number, h = 12, min = 0) =>
  new Date(`${y}-${p2(m)}-${p2(d)}T${p2(h)}:${p2(min)}:00+09:00`).toISOString();

describe('streakDays', () => {
  const now = new Date(at(2026, 10, 22, 9));
  it('기록이 없으면 0', () => expect(streakDays([], now)).toBe(0));
  it('오늘부터 이어진 날 수(월 경계 포함)', () => {
    expect(streakDays([at(2026, 10, 22), at(2026, 10, 21), at(2026, 10, 20, 5), at(2026, 10, 20, 23)], now)).toBe(3);
    expect(streakDays([at(2026, 10, 1), at(2026, 9, 30), at(2026, 9, 29)], new Date(at(2026, 10, 1, 8)))).toBe(3);
  });
  it('학습일 경계는 새벽 4시: 03:50과 04:10은 다른 날, 새벽 1시는 전날 저녁과 같은 날', () => {
    expect(streakDays([at(2026, 10, 22, 3, 50), at(2026, 10, 22, 4, 10)], new Date(at(2026, 10, 22, 4, 10)))).toBe(2);
    expect(streakDays([at(2026, 10, 21, 22)], new Date(at(2026, 10, 22, 1)))).toBe(1); // 어제 저녁 기록 = 오늘
    expect(streakDays([at(2026, 10, 21, 22), at(2026, 10, 22, 1)], new Date(at(2026, 10, 22, 1)))).toBe(1);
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
