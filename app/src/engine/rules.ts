/**
 * 복습 엔진 규칙 상수와 순수 함수 (전체구조 §2.3 초기값, W5 모의 학습 뒤 조정).
 * DB·UI를 import하지 않는다.
 */

/** FSRS 평가 값 (ts-fsrs Rating과 같은 숫자). */
export const Rating = { Again: 1, Hard: 2, Good: 3, Easy: 4 } as const;
export type RatingValue = (typeof Rating)[keyof typeof Rating];

/** 힌트 없이 이 시간(ms) 미만에 '알았다'면 Easy. */
export const EASY_MAX_RESPONSE_MS = 3000;
/** 힌트 사다리 최대 단계 (힌트1 → 힌트2 → 정답). */
export const MAX_HINTS = 2;

export interface SwipeAnswer {
  /** 두 번째 스와이프 결과: 알았다(true) / 몰랐다(false). */
  knew: boolean;
  hintsUsed: 0 | 1 | 2;
  responseMs: number;
  /** 처음 보는 카드(상태 new)인가. 처음 보는 카드는 Easy 없이 Good까지만. */
  firstSeen: boolean;
}

/** 몰랐다→Again / 힌트2·힌트1 후 알았다→Hard / 힌트 없이→Good / 힌트 없이 3초 미만→Easy(처음 보는 카드는 Good). */
export function mapRating(a: SwipeAnswer): RatingValue {
  if (!a.knew) return Rating.Again;
  if (a.hintsUsed > 0) return Rating.Hard;
  return !a.firstSeen && a.responseMs < EASY_MAX_RESPONSE_MS ? Rating.Easy : Rating.Good;
}

/** 상자 경계(일): stability <3→1, <10→2, <30→3, ≥30→4. */
export const BOX_THRESHOLDS_DAYS = [3, 10, 30] as const;

export function boxFromStability(stability: number): 1 | 2 | 3 | 4 {
  const [b1, b2, b3] = BOX_THRESHOLDS_DAYS;
  if (stability < b1) return 1;
  if (stability < b2) return 2;
  if (stability < b3) return 3;
  return 4;
}

export type Layer = 'meaning' | 'example' | 'nuance';

/** 층이 열리는 최소 상자. */
export const LAYER_UNLOCK_BOX: Record<Layer, number> = { meaning: 1, example: 2, nuance: 3 };

/** 영어 템플릿 ↔ 층. */
export const LAYER_TEMPLATE: Record<Layer, string> = {
  meaning: 'meaning_recall',
  example: 'example_cloze',
  nuance: 'nuance_choice',
};

/** 상자에서 열린 층 목록. nuance는 nuance 있는 note만. */
export function unlockedLayers(box: number, hasNuance: boolean): Layer[] {
  return (Object.keys(LAYER_UNLOCK_BOX) as Layer[]).filter(
    (l) => box >= LAYER_UNLOCK_BOX[l] && (l !== 'nuance' || hasNuance),
  );
}
