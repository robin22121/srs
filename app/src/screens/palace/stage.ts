// 장소 아이템 성장 단계: note 의 뜻(meaning_recall) 카드 상자에서 계산한다(저장 안 함, §2.3).
// easy_pool(진단에서 이미 아는 단어)은 상자 4로 표시한다(W5 결정). user_card 가 없으면 씨앗(1).
import type { UserCard } from '../../db/user';

export type Box = 1 | 2 | 3 | 4;
export const STAGE_KEYS = ['seed', 'sprout', 'sapling', 'tree'] as const;
export const STAGE_KO = ['씨앗', '새싹', '어린나무', '큰 나무'] as const;

export function displayBox(u: Pick<UserCard, 'state' | 'box'> | undefined): Box {
  if (!u) return 1;
  if (u.state === 'easy_pool') return 4;
  return Math.min(4, Math.max(1, Math.round(u.box))) as Box;
}

export const noteBox = (noteId: string, byCard: ReadonlyMap<string, UserCard>): Box =>
  displayBox(byCard.get(`${noteId}:meaning_recall`));

export const stageLabel = (box: Box) => STAGE_KO[box - 1];
