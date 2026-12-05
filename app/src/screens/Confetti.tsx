// 색종이(짧게): 보스전 승리·특별한 연속 학습일에 쓴다. '동작 줄이기' 설정이면 그리지 않는다.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, StyleSheet, View } from 'react-native';
import { hapticCelebrate } from '../feedback/haptics';

const CONFETTI_COLORS = ['#E8745A', '#F4DC92', '#72D6AC', '#95A2E0', '#F7C6A3', '#3FB98A'];
const PIECES = Array.from({ length: 28 }, (_, i) => ({
  x: (i * 37) % 100, fall: 380 + ((i * 53) % 260), spin: ((i * 71) % 360) - 180, delay: (i % 7) * 0.04, color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
}));

export function Confetti({ testID }: { testID: string }) {
  const [show, setShow] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!alive || reduce) return;
      setShow(true);
      hapticCelebrate();
      Animated.timing(anim, { toValue: 1, duration: 1800, useNativeDriver: Platform.OS !== 'web' }).start(() => { if (alive) setShow(false); });
    }).catch(() => {});
    return () => { alive = false; };
  }, [anim]);
  if (!show) return null;
  return (
    <View testID={testID} pointerEvents="none" style={StyleSheet.absoluteFill}>
      {PIECES.map((p, i) => (
        <Animated.View key={i} style={[s.piece, {
          left: `${p.x}%`, backgroundColor: p.color,
          opacity: anim.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] }),
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, p.delay, 1], outputRange: [0, 0, p.fall] }) },
            { rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] }) },
          ],
        }]} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  piece: { position: 'absolute', top: 0, width: 8, height: 12, borderRadius: 2 },
});
