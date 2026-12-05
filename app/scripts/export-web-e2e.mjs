// e2e 용 웹 내보내기: 개발자 메뉴(/dev)를 여는 EXPO_PUBLIC_DEV_MENU=1 을 켜서 expo export 를 돌린다(윈도우·맥 공통).
import { spawnSync } from 'node:child_process';

const r = spawnSync('npx expo export -p web', {
  stdio: 'inherit', shell: true, env: { ...process.env, EXPO_PUBLIC_DEV_MENU: '1' },
});
process.exit(r.status ?? 1);
