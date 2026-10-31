// 음성 재생(expo-audio 래퍼): 플레이어 1개를 이 모듈이 소유하고, 재생할 때마다 소스를 바꿔 끼운다.
// 실패(웹 자동재생 거부 등)는 조용히 삼킨다 — 화면은 스피커 버튼으로 폴백.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { audioMap, type AudioKind } from '../content/audioMap';

/** setting 키: '1' 이면 뒤집힐 때 예문 1 자동 재생(기본 꺼짐). */
export const AUTO_SPEAK_EXAMPLE_KEY = 'auto_speak_example';

let player: AudioPlayer | null = null;
let modeSet = false;

/** 앱 시작 시 한 번: iOS 무음 스위치에서도 재생. */
export function initAudio(): void {
  if (modeSet) return;
  modeSet = true;
  setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
}

/** 노트의 클립(require 번호). 없으면 undefined → 버튼 숨김·자동 재생 건너뜀. */
export function audioFor(noteId: string, kind: AudioKind): number | undefined {
  return audioMap[noteId]?.[kind];
}

/** 이전 재생을 멈추고 source 를 재생. 동기 예외면 false.
 *  웹의 play() 거부(NotAllowedError)는 expo-audio 가 안에서 삼키므로 여기까지 오지 않는다. */
export function play(source: number): boolean {
  try {
    if (!player) {
      player = createAudioPlayer(source);
    } else {
      player.pause();
      player.replace(source);
    }
    player.play();
    return true;
  } catch {
    return false;
  }
}

/** 화면을 떠날 때 재생 중인 클립을 멈춘다. */
export function stop(): void {
  try { player?.pause(); } catch { /* 무시 */ }
}

/** 카드가 바뀔 때 단어 클립을 noteId 당 1회만 자동 재생(리렌더로 두 번 재생되지 않게 마지막 noteId 를 기억). */
export function makeAutoSpeaker(playFn: (source: number) => boolean = play) {
  let lastWord: string | null = null;
  let lastExample: string | null = null;
  const once = (noteId: string, kind: AudioKind, last: string | null): string => {
    if (noteId === last) return last;
    const src = audioFor(noteId, kind);
    if (src !== undefined) playFn(src);
    return noteId;
  };
  return {
    word(noteId: string) { lastWord = once(noteId, 'word', lastWord); },
    example(noteId: string) { lastExample = once(noteId, 'ex1', lastExample); },
  };
}
