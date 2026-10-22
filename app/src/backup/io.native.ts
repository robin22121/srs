// 백업 파일 입출력(기기): 캐시 폴더에 쓰고 OS 공유 시트로 보낸다. 가져오기는 문서 선택기.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export const backupFileName = (now: Date = new Date()) => `srs-backup-${now.toISOString().slice(0, 10)}.json`;

export async function saveBackup(text: string, name: string, mime = 'application/json'): Promise<'shared'> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  if (!(await Sharing.isAvailableAsync())) throw new Error('이 기기에서는 공유 시트를 쓸 수 없어요');
  await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: '암기 궁전 백업 저장' });
  return 'shared';
}

export async function copyBackup(_text: string): Promise<void> {
  throw new Error('기기에서는 공유 시트를 써 주세요');
}

export const canCopy = false;

export async function pickBackupText(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
  if (r.canceled || !r.assets[0]) return null;
  return new File(r.assets[0].uri).text();
}
