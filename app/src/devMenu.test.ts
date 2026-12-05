import { devMenuEnabled } from './devMenu';

const g = globalThis as unknown as { __DEV__: boolean };
const saved = { dev: g.__DEV__, env: process.env.EXPO_PUBLIC_DEV_MENU };
afterEach(() => {
  g.__DEV__ = saved.dev;
  if (saved.env === undefined) delete process.env.EXPO_PUBLIC_DEV_MENU;
  else process.env.EXPO_PUBLIC_DEV_MENU = saved.env;
});

test('개발 실행(__DEV__)이면 열린다', () => {
  g.__DEV__ = true;
  delete process.env.EXPO_PUBLIC_DEV_MENU;
  expect(devMenuEnabled()).toBe(true);
});

test('__DEV__ 가 꺼져도 EXPO_PUBLIC_DEV_MENU=1 이면 열린다', () => {
  g.__DEV__ = false;
  process.env.EXPO_PUBLIC_DEV_MENU = '1';
  expect(devMenuEnabled()).toBe(true);
});

test('둘 다 없으면 닫힌다', () => {
  g.__DEV__ = false;
  delete process.env.EXPO_PUBLIC_DEV_MENU;
  expect(devMenuEnabled()).toBe(false);
});
