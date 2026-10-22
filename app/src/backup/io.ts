// 백업 파일 입출력(웹). 기기(네이티브)는 io.native.ts 가 같은 이름으로 덮어쓴다.
export const backupFileName = (now: Date = new Date()) => `srs-backup-${now.toISOString().slice(0, 10)}.json`;

/** 파일로 내려받기(브라우저 다운로드). */
export async function saveBackup(text: string, name: string, mime = 'application/json'): Promise<'downloaded'> {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

/** 클립보드로 복사(다운로드가 막힌 환경의 대안). */
export async function copyBackup(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

export const canCopy = true;

/** 파일 선택 → 본문 문자열. 취소하면 null. */
export function pickBackupText(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      f.text().then(resolve, reject);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
