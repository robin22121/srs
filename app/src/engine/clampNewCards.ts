/** 오늘 새로 배울 카드 수를 0 이상 정수이면서 남은 카드 수를 넘지 않게 맞춘다. */
export function clampNewCards(requested: number, remaining: number): number {
  const n = Math.floor(requested);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, Math.max(0, remaining));
}