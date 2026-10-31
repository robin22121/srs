// 생성 파일 — tools/audio/gen-map.ts 가 만든다. 손으로 고치지 않는다.
export type AudioKind = 'word' | 'ex1' | 'ex2';
export const audioMap: Record<string, Partial<Record<AudioKind, number>>> = {};
