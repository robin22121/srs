import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { installE2eDebug } from '../src/db/debug';
import { getAppDbs } from '../src/db/open';
import { buildTodayPlan } from '../src/home/today';
import { LoadError } from '../src/screens/LoadError';
import { streakDays, todayCounts, type TodayCounts } from '../src/home/stats';
import { colors, fonts, radii } from '../src/theme';

interface HomeData { counts: TodayCounts; streak: number; hasDiagnosis: boolean }

function QuickButton({ href, label, sub, testID }: { href: Href; label: string; sub?: string; testID: string }) {
  const router = useRouter();
  return (
    <Pressable testID={testID} accessibilityRole="link" onPress={() => router.push(href)} style={s.quick}>
      <Text style={s.quickLabel}>{label}</Text>
      {sub ? <Text style={s.quickSub}>{sub}</Text> : null}
      <Text style={s.chev}>›</Text>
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

  // 학습·진단 뒤 돌아오면 숫자를 다시 센다
  useFocusEffect(useCallback(() => {
    let alive = true;
    (async () => {
      const dbs = await getAppDbs();
      installE2eDebug(dbs.user, dbs.content);
      const now = new Date();
      const plan = buildTodayPlan(dbs, now);
      const logs = dbs.user.all<{ reviewed_at: string }>('SELECT reviewed_at FROM review_log').map((r) => r.reviewed_at);
      if (alive) setData({ counts: todayCounts(plan.ids, plan.cards), streak: streakDays(logs, now), hasDiagnosis: plan.hasDiagnosis });
    })().catch((e: unknown) => alive && setError(String(e instanceof Error ? e.message : e)));
    return () => { alive = false; };
  }, [retry]));

  const c = data?.counts;
  const left = c?.total ?? 0;

  const hero = (
    <View style={[s.hero, wide && s.heroWide]}>
      <Text style={s.kicker}>오늘의 복습</Text>
      {!data ? (
        <ActivityIndicator color={colors.accent} style={{ alignSelf: 'flex-start', marginVertical: 18 }} />
      ) : (
        <>
          <Text testID="home-hero" style={s.heroTitle}>{left ? `오늘 ${left}장만\n보면 돼요` : '오늘 할 일 끝!\n내일 또 만나요'}</Text>
          <Text testID="home-breakdown" style={s.heroSub}>
            {left
              ? `복습 ${c!.due}장 · 새 카드 ${c!.fresh}장${c!.pool ? ` · 다시 확인 ${c!.pool}장` : ''}`
              : '숲에 들러 자란 나무를 봐요'}
          </Text>
        </>
      )}
      <Pressable testID="home-start" accessibilityRole="link" onPress={() => router.push(!left && data ? '/place' : '/study')} style={[s.cta, !left && data && s.ctaQuiet]}>
        <Text style={s.ctaText}>{left || !data ? '학습 시작' : '숲 둘러보기'}</Text>
      </Pressable>
    </View>
  );

  const quick = (
    <View style={[s.quickCol, wide && { flex: 2 }]}>
      {data && !data.hasDiagnosis ? (
        <QuickButton testID="home-diagnosis" href="/diagnosis" label="진단" sub="10문항으로 내 수준 찾기" />
      ) : null}
      <QuickButton testID="home-place" href="/place" label="기억의 장소" sub="영어 숲 둘러보기" />
      <QuickButton testID="home-boss" href="/boss" label="이번 주 보스전" sub="가장 헷갈린 단어" />
      <QuickButton testID="home-settings" href="/settings" label="설정" sub="하루 새 카드 · 백업" />
    </View>
  );

  return (
    <ScrollView style={s.root} contentContainerStyle={[s.scroll, wide && s.scrollWide, { paddingTop: (wide ? 64 : 56) + insets.top }]}>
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
  kicker: { fontSize: 14, color: colors.mute, fontWeight: '600' },
  heroTitle: { fontSize: fonts.heroTitle, fontWeight: '800', color: colors.ink, letterSpacing: -0.6, lineHeight: 39 },
  heroSub: { fontSize: fonts.body, color: colors.mute },
  cta: {
    marginTop: 18, height: 60, borderRadius: radii.button, backgroundColor: colors.btnTop, borderBottomWidth: 5,
    borderColor: colors.btnEdge, alignItems: 'center', justifyContent: 'center',
  },
  ctaQuiet: { backgroundColor: colors.chip, borderColor: colors.edge },
  ctaText: { fontSize: 19, fontWeight: '800', color: colors.btnInk },
  quickCol: { gap: 12 },
  quick: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surf, borderRadius: radii.button,
    paddingVertical: 16, paddingHorizontal: 20, boxShadow: `0 4px 12px ${colors.shadow}`,
  },
  quickLabel: { fontSize: 17, fontWeight: '800', color: colors.accentInk },
  quickSub: { flex: 1, fontSize: 13, color: colors.mute },
  chev: { marginLeft: 'auto', fontSize: 22, color: colors.mute },
});
