/**
 * 학습일: 앱 전체가 '오늘'을 정하는 유일한 기준(7차 M-1).
 * 한국 시각(UTC+9 고정) 새벽 4시에 하루가 바뀐다. 기기 시간대 API(getHours·getDate·Intl)는 쓰지 않는다
 * → 기기 시간대가 달라도 같은 시각은 같은 학습일이고, 기록 재생 결과도 같다.
 */

/** 학습일 시간대: UTC+9(한국) 고정, 분 단위. */
export const STUDY_TZ_OFFSET_MIN = 540;
/** 학습일이 바뀌는 시각(그 시간대 기준 시). */
export const STUDY_DAY_START_HOUR = 4;

const DAY_MS = 86_400_000;
const SHIFT_MS = STUDY_TZ_OFFSET_MIN * 60_000 - STUDY_DAY_START_HOUR * 3_600_000;

/** 실제 시각(UTC ms)이 몇 번째 학습일인지(정수). */
export function studyDay(ms: number): number {
  return Math.floor((ms + SHIFT_MS) / DAY_MS);
}

/** 그 학습일이 시작하는 실제 시각(UTC ms). */
export function studyDayStartMs(day: number): number {
  return day * DAY_MS - SHIFT_MS;
}

export function studyDayOfIso(iso: string): number {
  return studyDay(Date.parse(iso));
}

/** 오늘 학습일이 시작한 시각의 ISO (하루 새 카드 한도·오늘 기록 조회의 기준). */
export function startOfStudyDayIso(now: Date): string {
  return new Date(studyDayStartMs(studyDay(now.getTime()))).toISOString();
}

/** 복습 날짜의 학습일이 오늘 학습일 이하이면 오늘 볼 카드(7차 M-4). */
export function isDueOn(dueIso: string, nowMs: number): boolean {
  return studyDayOfIso(dueIso) <= studyDay(nowMs);
}
