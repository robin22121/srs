// 장소 렌더러 계약. 지금은 2.5D(IsoPalace). W6 에서 3D 가 통과하면 같은 props 로 3D 구현이 대체한다.
import type { ComponentType } from 'react';
import type { Box } from './stage';

export interface PalaceItem {
  noteId: string;
  word: string;
  box: Box;
  /** 오늘 복습할 차례가 된 카드가 있음 */
  due: boolean;
}

export interface PalaceRendererProps {
  /** 한 구역(덱)의 아이템들, note 순서대로(자리 = 순번). */
  items: readonly PalaceItem[];
  selectedId: string | null;
  onPick: (noteId: string) => void;
  /** 쓸 수 있는 가로 폭(px) */
  width: number;
}

export type PalaceRenderer = ComponentType<PalaceRendererProps>;
