// 데이터 열기 실패 화면: 쉬운 문장 + 다시 시도 버튼 + 작은 글씨 원문.
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/Text';
import { colors, fonts, radii } from '../theme';

export function LoadError({ message, onRetry, title = '앱 데이터를 여는 데 실패했어요' }: { message: string; onRetry: () => void; title?: string }) {
  return (
    <View testID="load-error" style={s.box}>
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
      <Pressable testID="load-retry" accessibilityRole="button" onPress={onRetry} style={s.btn}>
        <Text style={s.btnText}>다시 시도</Text>
      </Pressable>
      <Text style={s.raw}>{message}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: { padding: 24, gap: 12, alignItems: 'flex-start' },
  title: { fontSize: fonts.body, fontWeight: '800', color: colors.warmInk },
  btn: {
    height: 48, paddingHorizontal: 20, borderRadius: radii.button, alignItems: 'center', justifyContent: 'center',
    borderBottomWidth: 3, backgroundColor: colors.btnTop, borderColor: colors.btnEdge,
  },
  btnText: { fontSize: 15, fontWeight: '800', color: colors.btnInk },
  raw: { fontSize: 12, color: colors.mute },
});
