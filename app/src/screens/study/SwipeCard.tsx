// 학습 카드 한 장: 끌기(오른쪽=알았다, 왼쪽=몰랐다, 위=힌트) + 3D 뒤집기(Reanimated rotateY, GL 없음).
// 부모가 카드마다 key 를 바꿔 다시 마운트한다(공유 값 초기화). 버튼 평가는 ref.fly() 로 같은 애니메이션을 쓴다.
import { useEffect, useImperativeHandle, useMemo, useRef, type ReactNode, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import { Text } from '../../ui/Text';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { colors, radii } from '../../theme';

export const SWIPE_RATE_PX = 90;
const SWIPE_HINT_PX = 50;
const FLY_MS = 260;

export interface SwipeCardHandle { fly: (knew: boolean) => void }

interface Props {
  ref?: Ref<SwipeCardHandle>;
  flipped: boolean;
  /** false 면 오른쪽(알았다) 평가 불가(유의어 고르기 오답). */
  canKnow: boolean;
  /** at = 평가 동작 시작 시각(날아가는 애니메이션 전). */
  onRate: (knew: boolean, at: number) => void;
  onSwipeUp: () => void;
  front: ReactNode;
  back: ReactNode;
  foot?: ReactNode;
}

/** 가려진 면은 화면 읽기(iOS·Android·웹)에서도 숨긴다. */
const hide = (on: boolean) => on
  ? { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }
  : {};

export function SwipeCard({ ref, flipped, canKnow, onRate, onSwipeUp, front, back, foot }: Props) {
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const rot = useSharedValue(0);
  const flying = useRef(false);

  useEffect(() => {
    rot.value = withTiming(flipped ? 180 : 0, { duration: 480 });
  }, [flipped, rot]);

  const fly = (knew: boolean) => {
    if (flying.current) return;
    flying.current = true;
    tx.value = withTiming(knew ? 520 : -520, { duration: FLY_MS });
    ty.value = withTiming(60, { duration: FLY_MS });
    const at = Date.now();
    setTimeout(() => onRate(knew, at), FLY_MS);
  };
  useImperativeHandle(ref, () => ({ fly }));

  const pan = useMemo(() => {
    const g = Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-10, 10])
      .onUpdate((e) => {
        if (flying.current) return;
        tx.value = !canKnow && e.translationX > 0 ? e.translationX * 0.25 : e.translationX;
        ty.value = flipped ? 0 : Math.min(0, e.translationY) * 0.4;
      })
      .onEnd((e) => {
        if (flying.current) return;
        if (e.translationX > SWIPE_RATE_PX && canKnow) return fly(true);
        if (e.translationX < -SWIPE_RATE_PX) return fly(false);
        if (!flipped && e.translationY < -SWIPE_HINT_PX && Math.abs(e.translationX) < 70) onSwipeUp();
        tx.value = withSpring(0, { damping: 14, stiffness: 180 });
        ty.value = withSpring(0, { damping: 14, stiffness: 180 });
      });
    // 앞면: 위로 밀기(힌트)도 받는다. 뒷면: 세로는 스크롤에 양보.
    return flipped ? g.failOffsetY([-12, 12]) : g.activeOffsetY([-12, 12]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipped, canKnow, onRate, onSwipeUp]);

  const outer = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { rotateZ: `${tx.value * 0.04}deg` },
    ],
  }));
  const frontStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 1100 }, { rotateY: `${rot.value}deg` }],
    opacity: rot.value < 90 ? 1 : 0,
  }));
  const backStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 1100 }, { rotateY: `${rot.value - 180}deg` }],
    opacity: rot.value >= 90 ? 1 : 0,
  }));
  const yes = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [0, SWIPE_RATE_PX], [0, 1], Extrapolation.CLAMP),
  }));
  const no = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [-SWIPE_RATE_PX, 0], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View testID="study-card" style={[st.wrap, outer]}>
        <Animated.View style={[st.face, frontStyle]} pointerEvents={flipped ? 'none' : 'auto'} {...hide(flipped)}>
          {front}
          {foot}
        </Animated.View>
        <Animated.View style={[st.face, backStyle]} pointerEvents={flipped ? 'auto' : 'none'} {...hide(!flipped)}>
          {back}
        </Animated.View>
        <Animated.View pointerEvents="none" style={[st.stamp, st.stampYes, yes]}>
          <Text style={[st.stampText, { color: colors.accentInk }]}>알아요</Text>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[st.stamp, st.stampNo, no]}>
          <Text style={[st.stampText, { color: colors.warmInk }]}>모르겠어요</Text>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1 },
  face: {
    ...StyleSheet.absoluteFill,
    backfaceVisibility: 'hidden',
    borderRadius: radii.card,
    backgroundColor: colors.cardA,
    padding: 22,
    borderBottomWidth: 8,
    borderColor: colors.edge,
    boxShadow: '0 26px 44px rgba(80,64,40,.13)',
  },
  stamp: {
    position: 'absolute', top: 26, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 12, borderWidth: 3,
    backgroundColor: 'rgba(255,255,255,.85)',
  },
  stampYes: { left: 22, borderColor: colors.accent, transform: [{ rotateZ: '-12deg' }] },
  stampNo: { right: 22, borderColor: colors.warmEdge, transform: [{ rotateZ: '12deg' }] },
  stampText: { fontSize: 20, fontWeight: '800' },
});
