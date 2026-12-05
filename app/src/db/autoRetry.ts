// 웹 expo-sqlite 의 'Sync operation timeout'(작업 스레드 답을 횟수로만 기다림)은 한 번 더 하면 대개 풀린다.
// 화면별로 이 오류에 한해 자동으로 한 번만 다시 불러오고, 두 번째부터는 오류 화면을 띄운다(2026-12-05).
import { useRef } from 'react';

export const AUTO_RETRY_DELAY_MS = 300;

export function shouldAutoRetry(message: string, alreadyRetried: boolean): boolean {
  return !alreadyRetried && message.includes('Sync operation timeout');
}

/** 화면의 불러오기 실패 자리에서 쓴다: `.catch((e) => alive && onLoadFail(e))`. */
export function useLoadFailure(setError: (m: string) => void, setRetry: (f: (n: number) => number) => void) {
  const retried = useRef(false);
  return (e: unknown) => {
    const message = String(e instanceof Error ? e.message : e);
    if (shouldAutoRetry(message, retried.current)) {
      retried.current = true;
      console.warn('[srs] auto-retry: Sync operation timeout'); // e2e 가 실행마다 횟수를 센다(e2e/fixtures.ts)
      setTimeout(() => setRetry((n) => n + 1), AUTO_RETRY_DELAY_MS);
    } else setError(message);
  };
}
