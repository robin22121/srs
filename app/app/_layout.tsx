import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { colors } from '../src/theme';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.ink,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, title: '오늘 할 양' }} />
        <Stack.Screen name="study" options={{ title: '학습' }} />
        <Stack.Screen name="place" options={{ title: '기억의 장소' }} />
        <Stack.Screen name="boss" options={{ title: '주간 보스전' }} />
        <Stack.Screen name="diagnosis" options={{ title: '진단' }} />
        <Stack.Screen name="settings" options={{ title: '설정' }} />
        <Stack.Screen name="dev" options={{ title: '개발자 메뉴' }} />
      </Stack>
    </GestureHandlerRootView>
  );
}
