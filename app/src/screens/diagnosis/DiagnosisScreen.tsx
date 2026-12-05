// 진단 화면: 수준 선택 → 적응형 10문항(4지선다 + 모르겠어요) → 결과 요약 → 학습 시작.
// 끝나면 diagnosis 행 + source=diagnosis review_log + easy_pool user_card 를 한 트랜잭션으로 저장한다.
import { Link } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contentRepo, type Note } from '../../db/content';
import { installE2eDebug } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo, type ReviewLog } from '../../db/user';
import {
  classifyNotes, DIAG_ITEM_COUNT, DIAG_LEVELS, estimateTheta, nextItem, type DiagLevel, type DiagPoolItem,
} from '../../engine';
import type { WordFields } from '../../subjects/english/templates';
import { colors, fonts, radii } from '../../theme';
import { LoadError } from '../LoadError';
import { toDbUserCard, uuidV4 } from '../study/session';
import {
  meaningCardId, notesToPool, planDiagnosisWrites, toResponses, type DiagChoices, type DiagItemRecord,
} from './plan';

interface PoolItem extends DiagPoolItem { word: string; choices: DiagChoices }
interface Loaded { dbs: AppDbs; pool: PoolItem[]; notes: Note[] }
interface Result { theta: number; targets: number; easy: number; later: number }

/** θ̂ 에 사전 평균이 가장 가까운 수준 이름. */
const levelName = (theta: number) =>
  DIAG_LEVELS.reduce((a, b) => (Math.abs(b.prior - theta) < Math.abs(a.prior - theta) ? b : a)).name;

export function DiagnosisScreen() {
  const insets = useSafeAreaInsets();
  const pad = { paddingBottom: insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right };
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [level, setLevel] = useState<DiagLevel | null>(null);
  const [items, setItems] = useState<DiagItemRecord[]>([]);
  const [current, setCurrent] = useState<PoolItem | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const shownAt = useRef(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      const dbs = await getAppDbs();
      installE2eDebug(dbs.user);
      const cr = contentRepo(dbs.content);
      const notes = cr.listNotesBySubject('en');
      const byId = new Map(notes.map((n) => [n.id, n]));
      const pool: PoolItem[] = [];
      for (const d of cr.listDiagItems()) {
        const n = byId.get(d.note_id);
        if (!n) continue;
        pool.push({
          noteId: n.id, b: n.difficulty_b, word: (JSON.parse(n.fields_json) as WordFields).word,
          choices: JSON.parse(d.choices_json) as DiagChoices,
        });
      }
      if (alive) setLoaded({ dbs, pool, notes });
    })().catch((e: unknown) => alive && setError(String(e instanceof Error ? e.message : e)));
    return () => { alive = false; };
  }, [retry]);

  const ask = useCallback((pool: PoolItem[], done: DiagItemRecord[], theta: number) => {
    const it = nextItem(pool, new Set(done.map((d) => d.noteId)), theta, Math.random);
    setCurrent(it);
    shownAt.current = Date.now();
    return it;
  }, []);

  const start = useCallback((lv: DiagLevel) => {
    if (!loaded) return;
    setLevel(lv);
    setItems([]);
    ask(loaded.pool, [], lv.prior);
  }, [loaded, ask]);

  const finish = useCallback((lv: DiagLevel, done: DiagItemRecord[], theta: number) => {
    if (!loaded) return;
    const finishedAt = new Date();
    const cls = classifyNotes(notesToPool(loaded.notes), theta, toResponses(done));
    const db = loaded.dbs.user;
    const ur = userRepo(db);
    const userCards = new Map(ur.listUserCards().map((u) => [u.card_id, u]));
    const { logs, upserts } = planDiagnosisWrites({
      items: done, easyNoteIds: cls.easy, userCards, finishedAt, uuid: () => uuidV4(),
    });
    db.exec('BEGIN');
    try {
      ur.insertDiagnosis({
        id: uuidV4(), taken_at: finishedAt.toISOString(), level_chosen: lv.deckId, theta, items_json: JSON.stringify(done),
      });
      for (const l of logs) ur.appendReviewLog(l as ReviewLog);
      for (const u of upserts) ur.upsertUserCard(toDbUserCard(u, finishedAt.toISOString()));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      setError(String(e));
      return;
    }
    // 이미 학습 중이던 easy 단어는 easy_pool 로 안 보냈으므로 '쉬운 카드' 수는 실제로 풀에 들어간 수
    const easyIn = new Set(upserts.filter((u) => u.state === 'easy_pool').map((u) => u.card_id));
    setResult({
      theta, targets: cls.targets.length, later: cls.later.length,
      easy: cls.easy.filter((id) => easyIn.has(meaningCardId(id))).length,
    });
  }, [loaded]);

  const answer = useCallback((picked: number | null) => {
    if (!loaded || !level || !current) return;
    const correct = picked !== null && picked === current.choices.answer_index;
    const responses = [...toResponses(items), { noteId: current.noteId, b: current.b, correct }];
    const { theta } = estimateTheta(level.prior, responses);
    const done = [...items, {
      noteId: current.noteId, b: current.b, picked, correct,
      responseMs: Math.max(0, Date.now() - shownAt.current), answeredAt: new Date().toISOString(), theta,
    }];
    setItems(done);
    if (done.length >= DIAG_ITEM_COUNT || !ask(loaded.pool, done, theta)) {
      setCurrent(null);
      finish(level, done, theta);
    }
  }, [loaded, level, current, items, ask, finish]);

  if (error) return <View style={[s.root, pad]}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (!loaded) return <View style={[s.root, pad, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  if (result) {
    return (
      <View style={[s.root, pad, s.center]} testID="diag-result">
        <Text accessibilityRole="header" style={s.title}>진단 결과</Text>
        <Text style={s.sub}>추정 수준</Text>
        <Text testID="diag-level" style={s.big}>{levelName(result.theta)}</Text>
        <View style={s.statRow}>
          <Stat id="diag-targets" label="학습 대상" value={result.targets} />
          <Stat id="diag-easy" label="쉬운 카드" value={result.easy} />
          <Stat id="diag-later" label="나중에" value={result.later} />
        </View>
        <Link href="/study" testID="diag-start-study" style={s.primaryBtn}>학습 시작</Link>
      </View>
    );
  }

  if (!level) {
    return (
      <ScrollView style={[s.root, pad]} contentContainerStyle={s.list}>
        <Text accessibilityRole="header" style={s.title}>수준을 골라 주세요</Text>
        <Text style={s.mute}>고른 수준 근처에서 {DIAG_ITEM_COUNT}문제를 내요. 모르면 '모르겠어요'를 눌러 주세요.</Text>
        {DIAG_LEVELS.map((lv) => (
          <Pressable key={lv.deckId} testID={`diag-level-${lv.deckId}`} accessibilityRole="button"
            onPress={() => start(lv)} style={s.option}>
            <Text style={s.optionText}>{lv.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
    );
  }

  if (!current) return <View style={[s.root, pad, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  return (
    <ScrollView style={[s.root, pad]} contentContainerStyle={s.list}>
      <Text testID="diag-progress" style={s.mute}>{items.length + 1} / {DIAG_ITEM_COUNT}</Text>
      <Text testID="diag-word" style={s.word}>{current.word}</Text>
      <Text style={s.sub}>뜻을 고르세요</Text>
      {current.choices.choices.map((c, i) => (
        <Pressable key={`${current.noteId}-${i}`} testID="diag-choice" accessibilityRole="button"
          onPress={() => answer(i)} style={s.option}>
          <Text style={s.optionText}>{c}</Text>
        </Pressable>
      ))}
      <Pressable testID="diag-dunno" accessibilityRole="button" onPress={() => answer(null)} style={[s.option, s.warm]}>
        <Text style={[s.optionText, { color: colors.warmInk }]}>모르겠어요</Text>
      </Pressable>
    </ScrollView>
  );
}

function Stat({ id, label, value }: { id: string; label: string; value: number }) {
  return (
    <View style={s.stat}>
      <Text testID={id} style={s.statValue}>{value}</Text>
      <Text style={s.mute}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 12 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  list: { gap: 12, paddingBottom: 32 },
  title: { fontSize: fonts.title, fontWeight: '800', color: colors.ink },
  sub: { fontSize: fonts.body, color: colors.mute, fontWeight: '700' },
  mute: { fontSize: fonts.sub, color: colors.mute },
  big: { fontSize: fonts.heroTitle, fontWeight: '800', color: colors.accentInk },
  word: { fontSize: 40, fontWeight: '800', color: colors.ink, textAlign: 'center', marginVertical: 16 },
  option: {
    backgroundColor: colors.surf, borderRadius: radii.button, paddingVertical: 16, paddingHorizontal: 20,
    borderBottomWidth: 3, borderColor: colors.edge,
  },
  warm: { backgroundColor: colors.warmSoft, borderColor: colors.warmEdge },
  optionText: { fontSize: 17, fontWeight: '700', color: colors.ink },
  statRow: { flexDirection: 'row', gap: 12, marginVertical: 8 },
  stat: { backgroundColor: colors.surf, borderRadius: radii.button, padding: 14, alignItems: 'center', minWidth: 96 },
  statValue: { fontSize: fonts.title, fontWeight: '800', color: colors.ink },
  primaryBtn: {
    backgroundColor: colors.btnTop, color: colors.btnInk, fontSize: 17, fontWeight: '800',
    paddingVertical: 14, paddingHorizontal: 28, borderRadius: radii.button, overflow: 'hidden',
  },
});
