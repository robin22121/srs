import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../src/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { installE2eDebug, isE2e } from '../src/db/debug';
import { getAppDbs } from '../src/db/open';
import { userRepo } from '../src/db/user';
import { DIAGNOSIS_ENABLED, isFirstRun, levelsWithWords } from '../src/home/firstRun';
import { buildTodayPlan, getNewPerDay, START_LEVEL_KEY } from '../src/home/today';
import { LoadError } from '../src/screens/LoadError';
import { useLoadFailure } from '../src/db/autoRetry';
import { streakDays, todayCounts, type TodayCounts } from '../src/home/stats';
import { colors, fonts, radii } from '../src/theme';

interface HomeData { counts: TodayCounts; streak: number; hasDiagnosis: boolean; firstRun: boolean; oneLevel: boolean; newPerDay: number }

function QuickButton({ href, label, sub, testID }: { href: Href; label: string; sub?: string; testID: string }) {
  const router = useRouter();
  return (
    <Pressable testID={testID} accessibilityRole="link" onPress={() => router.push(href)} style={s.quick}>
      <Text style={s.quickLabel}>{label}</Text>
      {sub ? <Text style={s.quickSub}>{sub}</Text> : null}
      <Ionicons name="chevron-forward" size={22} color={colors.mute} style={s.chev} />
    </Pressable>
  );
}

export default function Home() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // 정적 웹 내보내기의 첫 HTML 은 창 크기를 몰라 좁은 배치로 굳으므로, 마운트 뒤에 폭을 반영한다.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const wide = mounted && width >= 768;
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);

  // 학습·진단 뒤 돌아오면 숫자를 다시 센다
  useFocusEffect(useCallback(() => {
    let alive = true;
    (async () => {
      const dbs = await getAppDbs();
      installE2eDebug(dbs.user, dbs.content);
      const now = new Date();
      const plan = buildTodayPlan(dbs, now);
      const logs = dbs.user.all<{ reviewed_at: string }>('SELECT reviewed_at FROM review_log').map((r) => r.reviewed_at);
      // e2e(?e2e=1)에서는 첫 실행 화면을 띄우지 않는다(스와이프 코치와 같은 방식).
      const firstRun = !isE2e() && isFirstRun({
        hasDiagnosis: plan.hasDiagnosis, logCount: logs.length, startLevel: userRepo(dbs.user).getSetting(START_LEVEL_KEY),
      });
      const oneLevel = levelsWithWords(dbs.content.all<{ deck_id: string }>("SELECT DISTINCT deck_id FROM note WHERE subject_id = 'en'").map((r) => r.deck_id)).length === 1;
      if (alive) setData({ counts: todayCounts(plan.ids, plan.cards), streak: streakDays(logs, now), hasDiagnosis: plan.hasDiagnosis, firstRun, oneLevel, newPerDay: getNewPerDay(userRepo(dbs.user)) });
    })().catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; };
  }, [retry]));

  const c = data?.counts;
  const left = c?.total ?? 0;

  const hero = (
    <View style={[s.hero, wide && s.heroWide]}>
      {!data ? (
        <ActivityIndicator color={colors.accent} style={{ alignSelf: 'flex-start', marginVertical: 18 }} />
      ) : data.firstRun ? (
        <>
          <Text style={s.heroTitle}>{!DIAGNOSIS_ENABLED || data.oneLevel ? '처음이에요?\n바로 시작해 봐요' : '처음이에요?\n내 수준부터 골라요'}</Text>
          <Text style={s.heroSub}>{!DIAGNOSIS_ENABLED || data.oneLevel ? `하루 ${data.newPerDay}장, 카드마다 암기 고리가 붙어 있어요` : '수준을 고르면 딱 맞는 단어부터 시작해요'}</Text>
        </>
      ) : (
        <>
          <Text testID="home-hero" style={s.heroTitle}>{left ? `오늘 ${left}장만\n보면 돼요` : '오늘 할 일 끝!\n내일 또 만나요'}</Text>
          <Text testID="home-breakdown" style={s.heroSub}>
            {left
              ? `복습 ${c!.due}장 · 새 카드 ${c!.fresh}장${c!.pool ? ` · 다시 확인 ${c!.pool}장` : ''}`
              : '정원에 들러 자란 나무를 봐요'}
          </Text>
        </>
      )}
      {data?.firstRun ? (
        <Pressable testID="home-first-run" accessibilityRole="link" onPress={() => router.push(DIAGNOSIS_ENABLED ? '/diagnosis' : '/study')} style={s.cta}>
          <Text style={s.ctaText}>{!DIAGNOSIS_ENABLED || data.oneLevel ? '시작하기' : '수준 고르기'}</Text>
        </Pressable>
      ) : left || !data ? (
        <Pressable testID="home-start" accessibilityRole="link" onPress={() => router.push('/study')} style={s.cta}>
          <Text style={s.ctaText}>학습 시작</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const quick = (
    <View style={[s.quickCol, wide && { flex: 2 }]}>
      {DIAGNOSIS_ENABLED && data && !data.hasDiagnosis && !data.firstRun ? (
        <QuickButton testID="home-diagnosis" href="/diagnosis" label="진단" sub="10문항으로 내 수준 찾기" />
      ) : null}
      <QuickButton testID="home-place" href="/place" label="궁전 정원" sub="자란 나무 둘러보기" />
      {data?.firstRun ? null : <QuickButton testID="home-boss" href="/boss" label="이번 주 보스전" sub="가장 헷갈린 단어" />}
      <QuickButton testID="home-settings" href="/settings" label="설정" sub="하루 새 카드 · 백업" />
    </View>
  );

  return (
    <ScrollView style={s.root} contentContainerStyle={[s.scroll, wide && s.scrollWide, { paddingTop: Math.max(wide ? 64 : 56, insets.top + 16) }]}>
      <View style={s.top}>
        <View>
          <Text accessibilityRole="header" style={s.title}>오늘 할 양</Text>
          <Text style={s.brand}>암기 궁전</Text>
        </View>
        <View style={s.streak} testID="home-streak">
          <View style={s.sun} />
          <Text style={s.streakText}>{data ? (data.streak ? `${data.streak}일째 이어가는 중` : '오늘 시작해 봐요') : ' '}</Text>
        </View>
      </View>
      {error ? <LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /> : null}
      <View style={wide ? s.row : s.stack}>
        <View style={wide ? { flex: 3 } : undefined}>{hero}</View>
        {quick}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingTop: 56, paddingBottom: 40, gap: 18 },
  scrollWide: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingTop: 64, paddingHorizontal: 32 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: fonts.heroTitle, fontWeight: '800', color: colors.ink, letterSpacing: -0.6 },
  brand: { fontSize: fonts.body, color: colors.mute },
  streak: {
    flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 6, paddingLeft: 7, paddingRight: 12,
    borderRadius: radii.pill, backgroundColor: colors.surf, boxShadow: `0 4px 12px ${colors.shadow}`,
  },
  sun: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#F29A4A' },
  streakText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  row: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  stack: { gap: 18 },
  hero: {
    padding: 24, paddingBottom: 22, borderRadius: radii.card, backgroundColor: colors.cardA, gap: 6,
    borderBottomWidth: 6, borderColor: colors.edge, boxShadow: `0 22px 40px ${colors.shadow}`,
  },
  heroWide: { padding: 32, paddingBottom: 28 },
  heroTitle: { fontSize: fonts.heroTitle, fontWeight: '800', color: colors.ink, letterSpacing: -0.6, lineHeight: 39 },
  heroSub: { fontSize: fonts.body, color: colors.mute },
  cta: {
    marginTop: 18, height: 60, borderRadius: radii.button, backgroundColor: colors.btnTop, borderBottomWidth: 5,
    borderColor: colors.btnEdge, alignItems: 'center', justifyContent: 'center',
  },
  ctaText: { fontSize: 19, fontWeight: '800', color: colors.btnInk },
  quickCol: { gap: 12 },
  quick: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surf, borderRadius: radii.button,
    paddingVertical: 16, paddingHorizontal: 20, boxShadow: `0 4px 12px ${colors.shadow}`,
  },
  quickLabel: { fontSize: 17, fontWeight: '800', color: colors.accentInk },
  quickSub: { flex: 1, fontSize: 13, color: colors.mute },
  chev: { marginLeft: 'auto' },
});
