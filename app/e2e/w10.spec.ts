import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// W10 완료 확인: 홈(오늘 할 양·연속 학습일)·설정(하루 새 카드)·백업 왕복·태블릿 캡처.

type Dbg = {
  reviewLog: () => unknown[];
  userCards: () => unknown[];
  seedWeak: (n: number) => string[];
  backupInfo: () => { sha256: string; cards: number; logs: number };
  wipeUser: () => void;
};
const dbg = <T,>(page: Page, fn: (d: Dbg) => T) =>
  page.evaluate(`(${fn.toString()})(window.__srsDebug)`) as Promise<T>;
// 번들 해시는 재빌드마다 바뀌므로 manifest 에서 읽는다.
const bundleVersion = (JSON.parse(readFileSync(join(__dirname, '../assets/content/manifest.json'), 'utf8')) as { bundle_version: string }).bundle_version;

test('홈: 오늘 할 양·연속 학습일, 설정의 하루 새 카드가 홈에 반영', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2e=1');
  await expect(page.getByRole('heading', { name: '오늘 할 양' })).toBeVisible();
  await expect(page.getByTestId('home-hero')).toContainText('오늘 20장만', { timeout: 30_000 });
  await expect(page.getByTestId('home-breakdown')).toHaveText('복습 0장 · 새 카드 20장');
  await expect(page.getByTestId('home-streak')).toContainText('오늘 시작해 봐요');
  for (const id of ['home-start', 'home-place', 'home-boss', 'home-settings']) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await expect(page.getByTestId('home-diagnosis')).toHaveCount(0);

  // 어제 몰랐던 카드 5장 시드 → 복습 5장 + 연속 1일(어제부터 센다)
  await dbg(page, (d) => d.seedWeak(5));
  await page.reload();
  await expect(page.getByTestId('home-breakdown')).toHaveText('복습 5장 · 새 카드 20장', { timeout: 30_000 });
  await expect(page.getByTestId('home-streak')).toContainText('1일째');

  // 설정: 20 → 10장
  await page.getByTestId('home-settings').click();
  await expect(page.getByTestId('perday-value')).toHaveText('20장', { timeout: 30_000 });
  await page.getByTestId('perday-minus').click();
  await page.getByTestId('perday-minus').click();
  await expect(page.getByTestId('perday-value')).toHaveText('10장');
  await expect(page.getByTestId('version-info')).toContainText(bundleVersion);
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('home-breakdown')).toHaveText('복습 5장 · 새 카드 10장', { timeout: 30_000 });
});

test('백업: 내보내기 → 사용자 데이터 삭제 → 가져오기 후 행 수·해시 동일', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/study?e2e=1');
  await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
  for (let i = 0; i < 4; i++) {
    await page.getByTestId(i % 2 ? 'rate-know' : 'rate-dunno').click();
    await expect(page.getByTestId('study-progress')).toHaveText(new RegExp(`^${i + 2} / `));
    await expect.poll(() => dbg(page, (d) => d.reviewLog().length)).toBe(i); // 방금 평가는 다음 평가·화면 떠남 때 저장
  }

  await page.goto('/settings?e2e=1');
  await expect(page.getByTestId('backup-export')).toBeVisible({ timeout: 30_000 });
  const before = await dbg(page, (d) => d.backupInfo());
  expect(before.logs).toBe(4);
  expect(before.cards).toBe(4);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('backup-export').click()]);
  const path = test.info().outputPath('backup.json');
  await download.saveAs(path);
  const file = JSON.parse(readFileSync(path, 'utf8'));
  expect(file.schema_version).toBe(1);
  expect(file.sha256).toBe(before.sha256);
  expect(file.data.user_card).toHaveLength(before.cards);
  expect(file.data.review_log).toHaveLength(before.logs);
  await expect(page.getByTestId('backup-msg')).toContainText('내보냈어요');

  await dbg(page, (d) => d.wipeUser());
  expect(await dbg(page, (d) => d.backupInfo())).toMatchObject({ cards: 0, logs: 0 });

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('backup-import').click()]);
  await chooser.setFiles(path);
  await expect(page.getByTestId('import-confirm')).toContainText('카드 4장 · 학습 기록 4건');
  await page.getByTestId('import-apply').click();
  await expect(page.getByTestId('backup-msg')).toContainText('가져왔어요');

  const after = await dbg(page, (d) => d.backupInfo());
  expect(after).toEqual(before);

  // 망가진 파일은 거부하고 데이터를 그대로 둔다
  const bad = { ...file, data: { ...file.data, review_log: file.data.review_log.slice(1) } };
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('backup-import').click()]);
  await chooser2.setFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await expect(page.getByTestId('backup-msg')).toContainText('손상');
  expect(await dbg(page, (d) => d.backupInfo())).toEqual(before);
});

for (const [name, w, h] of [['landscape', 1024, 768], ['portrait', 768, 1024]] as const) {
  test(`태블릿 ${name} ${w}x${h}: 홈·학습·장소 캡처`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/?e2e=1');
    await expect(page.getByTestId('home-hero')).toContainText('장만', { timeout: 30_000 });
    await dbg(page, (d) => d.seedWeak(6));
    await page.reload();
    await expect(page.getByTestId('home-breakdown')).toContainText('복습 6장', { timeout: 30_000 });
    await page.screenshot({ path: `test-results/tablet-${name}-home.png` });

    await page.goto('/study?e2e=1');
    await expect(page.getByTestId('study-card')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('hint-btn').click();
    await page.screenshot({ path: `test-results/tablet-${name}-study.png` });

    await page.goto('/place?e2e=1');
    await expect(page.getByTestId('palace-board')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: `test-results/tablet-${name}-place.png` });
  });
}
