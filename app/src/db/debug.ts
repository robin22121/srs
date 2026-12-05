// 테스트 전용 디버그 훅(웹, 주소에 ?e2e=1 일 때만): Playwright 가 user.db 를 읽고 시드한다.
import { Platform } from 'react-native';
import { exportBackup, wipeUserData } from '../backup/backup';
import { contentRepo } from './content';
import type { Driver } from './driver';
import { userRepo, type UserCard } from './user';

/** e2e 전용(?e2e=1): window.__srsFieldsPatch[noteId] 로 카드 칸을 덮어쓴다(예: roots 모양 확인). 그 밖에는 {}. */
export function e2eFieldsPatch(noteId: string): Record<string, unknown> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return {};
  if (!/[?&]e2e=1(&|$)/.test(window.location.search)) return {};
  return (window as unknown as { __srsFieldsPatch?: Record<string, Record<string, unknown>> }).__srsFieldsPatch?.[noteId] ?? {};
}

/** 웹에서 주소에 ?e2e=1 이 있는가(테스트 전용 동작을 끄거나 켤 때). */
export function isE2e(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  return /[?&]e2e=1(&|$)/.test(window.location.search);
}

export function installE2eDebug(user: Driver, content?: Driver) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if (!/[?&]e2e=1(&|$)/.test(window.location.search)) return;
  const repo = userRepo(user);
  const cr = content ? contentRepo(content) : null;
  const base = (card_id: string): UserCard => ({
    card_id, state: 'review', chosen_hook_id: null, stability: 1, difficulty: 5, due: new Date().toISOString(),
    reps: 1, lapses: 0, last_review: new Date(Date.now() - 86_400_000).toISOString(), box: 1, updated_at: new Date().toISOString(),
  });
  (window as unknown as { __srsDebug: unknown }).__srsDebug = {
    reviewLog: () => repo.listAllReviewLog(),
    userCards: () => repo.listUserCards(),
    diagnoses: () => repo.listDiagnoses(),
    bossBattles: () => repo.listBossBattles(),
    /** 백업 해시(sha256)와 행 수 — 내보내기→삭제→가져오기 비교용. */
    backupInfo: () => { const f = exportBackup(user, null); return { sha256: f.sha256, cards: f.data.user_card.length, logs: f.data.review_log.length }; },
    wipeUser: () => wipeUserData(user),
    /** user_card 한 행을 만들거나 고친다(상자·상태 시드). 화면은 다시 열어야 반영된다. */
    seedUserCard: (card_id: string, patch: Partial<UserCard>) =>
      repo.upsertUserCard({ ...base(card_id), ...(repo.getUserCard(card_id) ?? {}), ...patch }),
    /** 앞에서 from 번째부터 n개 meaning_recall 카드를 '어제 몰랐던 카드'로 시드(user_card review 상자1 + Again 로그 1건). */
    seedWeak: (n: number, from = 0) => {
      const ids = (cr?.listCardsBySubject('en') ?? []).filter((c) => c.template === 'meaning_recall').slice(from, from + n).map((c) => c.id);
      ids.forEach((id, i) => {
        repo.upsertUserCard(base(id));
        repo.appendReviewLog({
          id: `seed-${id}`, card_id: id, hook_id: null, layer: 'meaning', rating: 1, hints_used: 0, response_ms: 1000,
          elapsed_days: 0, source: 'study', reviewed_at: new Date(Date.now() - 86_400_000 + i).toISOString(),
        });
      });
      return ids;
    },
  };
}
