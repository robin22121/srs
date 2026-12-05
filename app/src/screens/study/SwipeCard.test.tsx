import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SwipeCard } from './SwipeCard';

// 애니메이션·제스처 네이티브 모듈은 Jest 에서 못 읽으므로 최소 대역으로 바꾼다(면 숨김만 본다).
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const v = (x: unknown) => ({ value: x });
  return {
    __esModule: true,
    default: { View },
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: () => 0,
    useAnimatedStyle: () => ({}),
    useSharedValue: v,
    withSpring: (x: unknown) => x,
    withTiming: (x: unknown) => x,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const chain: Record<string, unknown> = new Proxy({}, { get: () => () => chain });
  return { Gesture: { Pan: () => chain }, GestureDetector: ({ children }: { children: unknown }) => children };
});

const card = (flipped: boolean) => (
  <SwipeCard flipped={flipped} canKnow onRate={() => {}} onSwipeUp={() => {}}
    front={<Text>앞면글</Text>} back={<Text>뒷면글</Text>} />
);

test('앞면 상태에서는 뒷면이, 뒤집힌 뒤에는 앞면이 화면 읽기에서 숨겨진다', async () => {
  const { rerender } = await render(card(false));
  // 숨겨진 면은 기본 조회에서 빠진다(accessibilityElementsHidden)
  expect(screen.queryByText('앞면글')).toBeTruthy();
  expect(screen.queryByText('뒷면글')).toBeNull();
  expect(screen.getByText('뒷면글', { includeHiddenElements: true })).toBeTruthy();
  await rerender(card(true));
  expect(screen.queryByText('뒷면글')).toBeTruthy();
  expect(screen.queryByText('앞면글')).toBeNull();
});
