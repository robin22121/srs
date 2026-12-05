import type { Card } from '../db/content';
import type { UserCard as DbUserCard } from '../db/user';
import { applyReview, buildSession, newUserCard, Rating, type UserCard } from '../engine';
import { eligibleCards, toDbUserCard } from '../screens/study/session';
import { FEATURED_CARD_IDS, nextStudyDayCount, pullFeatured } from './today';

const kst = (s: string) => new Date(`${s}+09:00`);
const card = (n: number): Card => ({ id: `en:w:${n}:meaning_recall`, note_id: `en:w:${n}`, template: 'meaning_recall', layer: 'meaning', unlock_box: 1 });
const ordered = Array.from({ length: 30 }, (_, i) => card(i));
const rated = (id: string, rating: 1 | 2 | 3 | 4, at: Date): UserCard =>
  applyReview(newUserCard(id), { card_id: id, hook_id: null, layer: 'meaning', rating, hints_used: 0, response_ms: 3000, source: 'study' }, { now: () => at, uuid: () => 'u' }).state;
// 이미 배우는 카드: 전날 첫 평가(F-11로 다음 학습일) → 오늘 '알았다' → 며칠 뒤
const known = (id: string, at: Date): UserCard =>
  applyReview(rated(id, Rating.Good, new Date(at.getTime() - 86_400_000)), { card_id: id, hook_id: null, layer: 'meaning', rating: Rating.Good, hints_used: 0, response_ms: 3000, source: 'study' }, { now: () => at, uuid: () => 'u' }).state;
const db = (c: UserCard): DbUserCard => toDbUserCard(c, c.updated_at ?? '2026-12-07T00:00:00Z');

describe('nextStudyDayCount (완료 화면 내일 N장쯤)', () => {
  const now = kst('2026-12-07T22:00:00');

  it('내일 할 양 = 내일 복습할 카드 + 새 카드 한도(오늘 도입 수와 무관)', () => {
    // 오늘 처음 본 카드 '몰랐다' 2장(→ 내일), 이미 배우는 카드 '알았다' 1장(→ 며칠 뒤)
    const users = [rated(ordered[0].id, Rating.Again, now), rated(ordered[1].id, Rating.Again, now), known(ordered[2].id, now)].map(db);
    expect(nextStudyDayCount(ordered, users, 5, now)).toBe(2 + 5);
    expect(nextStudyDayCount(ordered, users, 0, now)).toBe(2);
    // 남은 새 카드가 한도보다 적으면 남은 만큼
    expect(nextStudyDayCount(ordered.slice(0, 4), users, 5, now)).toBe(2 + 1);
  });

  it('쥐고 있는(아직 저장 안 된) 평가 한 건을 반영한다', () => {
    const users = [known(ordered[0].id, now)].map(db);
    const before = nextStudyDayCount(ordered, users, 0, now);
    expect(before).toBe(0);
    // 저장 안 된 '몰랐다' → 내일 복습 1장
    const held = rated(ordered[1].id, Rating.Again, now);
    expect(nextStudyDayCount(ordered, users, 0, now, held)).toBe(1);
    // 이미 저장된 카드의 상태를 덮어쓴다('알았다' → '몰랐다'로 다시 평가해 쥔 경우)
    const reheld = applyReview(users[0] as UserCard, { card_id: ordered[0].id, hook_id: null, layer: 'meaning', rating: Rating.Again, hints_used: 0, response_ms: 3000, source: 'study' }, { now: () => now, uuid: () => 'u' }).state;
    expect(nextStudyDayCount(ordered, users, 0, now, reheld)).toBe(1);
  });

  it('= 시계를 다음 학습일로 돌려 만든 세션 장수(같은 조립)', () => {
    const users = [rated(ordered[0].id, Rating.Again, now), rated(ordered[1].id, Rating.Hard, kst('2026-12-06T21:00:00'))].map(db);
    const n = nextStudyDayCount(ordered, users, 3, now);
    for (const t of ['2026-12-08T05:00:00', '2026-12-08T08:00:00', '2026-12-08T22:00:00', '2026-12-09T03:30:00']) {
      expect(buildSession({ cards: eligibleCards(ordered, users), now: kst(t), newPerDay: 3, newIntroducedToday: 0 })).toHaveLength(n);
    }
  });

  it('새벽 1시에 끝내도 내일 = 같은 날 아침 04시 이후 학습일', () => {
    const late = kst('2026-12-08T01:00:00'); // 학습일은 12-07
    const users = [rated(ordered[0].id, Rating.Again, kst('2026-12-07T22:00:00'))].map(db);
    // 12-07 22:00의 '몰랐다' → 12-08 학습일에 복습 = 새벽 1시 기준 '내일'
    expect(nextStudyDayCount(ordered, users, 0, late)).toBe(1);
  });
});

describe('pullFeatured (F-5 대표 카드 era·glance·harvest)', () => {
  const word = (w: string): Card => ({ id: `en:w:${w}:meaning_recall`, note_id: `en:w:${w}`, template: 'meaning_recall', layer: 'meaning', unlock_box: 1 });
  const bundle = ['able', 'bake', 'harvest', 'cope', 'era', 'dull', 'glance', 'eager'].map(word);
  const now = kst('2026-12-07T22:00:00');
  const session = (users: DbUserCard[], newPerDay = 20) => {
    const { cards, featured } = pullFeatured(eligibleCards(bundle, users), FEATURED_CARD_IDS);
    const ids = buildSession({ cards, now, newPerDay, newIntroducedToday: 0 });
    return { ids: ids.map((id) => id.split(':')[2]), featured: featured.map((id) => id.split(':')[2]) };
  };

  it('기록 0인 사용자: 첫 3장이 대표 카드(정해진 순서), 나머지는 원래 순서', () => {
    expect(session([])).toEqual({
      ids: ['era', 'glance', 'harvest', 'able', 'bake', 'cope', 'dull', 'eager'], featured: ['era', 'glance', 'harvest'],
    });
  });

  it('하루 새 카드 한도 안에서만(한도 2 → 대표 2장)', () => {
    expect(session([], 2).ids).toEqual(['era', 'glance']);
  });

  it('1장 확인 뒤 나갔다 와도 남은 2장이 새 카드 맨 앞', () => {
    const users = [db(rated('en:w:era:meaning_recall', Rating.Good, kst('2026-12-07T21:00:00')))];
    expect(session(users).ids.slice(0, 2)).toEqual(['glance', 'harvest']);
    expect(session(users).featured).toEqual(['glance', 'harvest']);
  });

  it('대표 3장을 다 본 사용자에게는 고정 없음', () => {
    const users = ['era', 'glance', 'harvest'].map((w) => db(rated(`en:w:${w}:meaning_recall`, Rating.Good, kst('2026-12-07T21:00:00'))));
    const { cards, featured } = pullFeatured(eligibleCards(bundle, users), FEATURED_CARD_IDS);
    expect(featured).toEqual([]);
    expect(cards.map((c) => c.card_id)).toEqual(eligibleCards(bundle, users).map((c) => c.card_id));
  });

  it('번들에 없는 단어는 건너뛴다', () => {
    const small = ['able', 'glance', 'bake'].map(word);
    const { cards, featured } = pullFeatured(eligibleCards(small, []), FEATURED_CARD_IDS);
    expect(featured).toEqual(['en:w:glance:meaning_recall']);
    expect(cards).toHaveLength(3);
    expect(cards[0].card_id).toBe('en:w:glance:meaning_recall');
  });
});
