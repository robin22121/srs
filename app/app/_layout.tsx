import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initAudio } from '../src/audio/player';
import { initHaptics } from '../src/feedback/haptics';
import { colors, FONT_EXTRABOLD, FONT_REGULAR, FONT_SEMIBOLD } from '../src/theme';

// 글꼴(Pretendard 3종)을 다 불러올 때까지 스플래시를 유지한다.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [FONT_REGULAR]: require('../assets/fonts/Pretendard-Regular.otf'),
    [FONT_SEMIBOLD]: require('../assets/fonts/Pretendard-SemiBold.otf'),
    [FONT_EXTRABOLD]: require('../assets/fonts/Pretendard-ExtraBold.otf'),
  });
  useEffect(() => { initAudio(); initHaptics(); }, []);
  const fontsReady = fontsLoaded || !!fontError; // 불러오기에 실패해도 기본 글꼴로 계속 간다
  useEffect(() => { if (fontsReady) SplashScreen.hideAsync().catch(() => {}); }, [fontsReady]);
  if (!fontsReady) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: FONT_SEMIBOLD },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, title: '오늘 할 양' }} />
        <Stack.Screen name="study" options={{ title: '학습' }} />
        <Stack.Screen name="place" options={{ title: '궁전 정원' }} />
        <Stack.Screen name="boss" options={{ title: '주간 보스전' }} />
        <Stack.Screen name="diagnosis" options={{ title: '진단' }} />
        <Stack.Screen name="settings" options={{ title: '설정' }} />
        <Stack.Screen name="dev" options={{ title: '개발자 메뉴' }} />
      </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
