// 진단 화면: 수준 선택 → 적응형 10문항(4지선다 + 모르겠어요) → 결과 요약 → 학습 시작.
// 끝나면 diagnosis 행 + source=diagnosis review_log + easy_pool user_card 를 한 트랜잭션으로 저장한다.
import { Link, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, withFont } from '../../ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contentRepo, type Note } from '../../db/content';
import { installE2eDebug } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo, type ReviewLog } from '../../db/user';
import {
  classifyNotes, DIAG_ITEM_COUNT, DIAG_LEVELS, estimateTheta, nextItem, type DiagLevel, type DiagPoolItem,
} from '../../engine';
import { levelsWithWords } from '../../home/firstRun';
import { getNewPerDay, START_LEVEL_KEY } from '../../home/today';
import type { WordFields } from '../../subjects/english/templates';
import { colors, fonts, radii } from '../../theme';
import { LoadError } from '../LoadError';
import { useLoadFailure } from '../../db/autoRetry';
import { toDbUserCard, uuidV4 } from '../study/session';
import {
  DIAG_PROGRESS_KEY, meaningCardId, notesToPool, parseDiagProgress, planDiagnosisWrites, serializeDiagProgress, toResponses,
  type DiagChoices, type DiagItemRecord, type DiagProgress,
} from './plan';

interface PoolItem extends DiagPoolItem { word: string; choices: DiagChoices }
interface Loaded { dbs: AppDbs; pool: PoolItem[]; notes: Note[]; saved: DiagProgress | null }
interface Result { theta: number; targets: number; easy: number; later: number }

/** θ̂ 에 사전 평균이 가장 가까운 수준 이름. */
const levelName = (theta: number) =>
  DIAG_LEVELS.reduce((a, b) => (Math.abs(b.prior - theta) < Math.abs(a.prior - theta) ? b : a)).name;

export function DiagnosisScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pad = { paddingBottom: insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right };
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);
  const [level, setLevel] = useState<DiagLevel | null>(null);
  const [picked, setPicked] = useState<DiagLevel | null>(null);
  const [saved, setSaved] = useState<DiagProgress | null>(null);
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
      const progress = parseDiagProgress(userRepo(dbs.user).getSetting(DIAG_PROGRESS_KEY), DIAG_LEVELS.map((l) => l.deckId), DIAG_ITEM_COUNT);
      if (alive) { setLoaded({ dbs, pool, notes, saved: progress }); setSaved(progress); }
    })().catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; };
  }, [retry]);

  // 단어가 있는 수준만 보인다. 하나뿐이면 고르기를 건너뛰고 그 수준으로 시작한다.
  const levels = loaded ? levelsWithWords(loaded.notes.map((n) => n.deck_id)) : [];
  const onlyLevel = levels.length === 1 ? levels[0]! : null;
  const autoPicked = onlyLevel && !saved ? onlyLevel : null;
  const shownPick = picked ?? autoPicked;
  // 자동으로 고른 수준은 화면을 여는 것만으로 저장하지 않고, 시작·건너뛰기를 누를 때 저장한다.
  const saveAutoPick = () => {
    if (loaded && autoPicked && !picked) userRepo(loaded.dbs.user).setSetting(START_LEVEL_KEY, autoPicked.deckId);
  };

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

  const choose = (lv: DiagLevel) => {
    if (!loaded) return;
    userRepo(loaded.dbs.user).setSetting(START_LEVEL_KEY, lv.deckId);
    setPicked(lv);
  };

  const restart = () => {
    if (!loaded) return;
    loaded.dbs.user.run('DELETE FROM setting WHERE key = ?', [DIAG_PROGRESS_KEY]);
    setSaved(null);
  };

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
      db.run('DELETE FROM setting WHERE key = ?', [DIAG_PROGRESS_KEY]);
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
    } else {
      userRepo(loaded.dbs.user).setSetting(DIAG_PROGRESS_KEY, serializeDiagProgress(level.deckId, done));
    }
  }, [loaded, level, current, items, ask, finish]);

  const resume = () => {
    if (!loaded || !saved) return;
    const lv = DIAG_LEVELS.find((l) => l.deckId === saved.deckId)!;
    const { theta } = estimateTheta(lv.prior, toResponses(saved.items));
    setLevel(lv);
    setItems(saved.items);
    if (!ask(loaded.pool, saved.items, theta)) finish(lv, saved.items, theta);
  };

  if (error) return <View style={[s.root, pad]}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (!loaded) return <View style={[s.root, pad, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  if (result) {
    const perDay = getNewPerDay(userRepo(loaded.dbs.user));
    const startN = Math.min(result.targets, perDay);
    return (
      <View style={[s.root, pad, s.center]} testID="diag-result">
        <Text accessibilityRole="header" style={s.title}>진단 결과</Text>
        <Text style={s.sub}>추정 수준</Text>
        <Text testID="diag-level" style={s.big}>{levelName(result.theta)}</Text>
        <View style={s.statRow}>
          <Stat id="diag-targets" label="지금부터 배울 단어" value={result.targets} />
          <Stat id="diag-easy" label="이미 아는 단어" value={result.easy} />
          <Stat id="diag-later" label="나중에 배울 단어" value={result.later} />
        </View>
        <Text style={[s.mute, s.centerText]}>이미 아는 단어는 가끔만 확인해요. 모르겠다고 하면 다시 배울 단어로 돌아와요.</Text>
        {startN > 0 ? <Text style={s.mute}>오늘은 이 중 {startN}장부터 시작해요</Text> : null}
        <Link href="/study" replace testID="diag-start-study" style={withFont(s.primaryBtn)}>학습 시작</Link>
      </View>
    );
  }

  if (!level && saved) {
    return (
      <View style={[s.root, pad, s.center]}>
        <Text accessibilityRole="header" style={s.title}>풀던 진단이 있어요 ({saved.items.length}/{DIAG_ITEM_COUNT})</Text>
        <Pressable testID="diag-resume" accessibilityRole="button" onPress={resume} style={[s.option, s.wide]}>
          <Text style={s.optionText}>이어서 하기</Text>
        </Pressable>
        <Pressable testID="diag-restart" accessibilityRole="button" onPress={restart} style={[s.option, s.wide]}>
          <Text style={s.optionText}>처음부터</Text>
        </Pressable>
      </View>
    );
  }

  if (!level && shownPick) {
    // 수준이 하나뿐이면 '바로 시작'이 위, 둘 이상에서 고른 뒤에는 진단이 위
    const go = (
      <Pressable testID="diag-go" accessibilityRole="button" onPress={() => { saveAutoPick(); start(shownPick); }} style={[s.option, s.wide]}>
        <Text style={s.optionText}>{onlyLevel ? '10문제 풀고 시작 (1분쯤)' : '10문제로 내 자리 찾기 (1분쯤)'}</Text>
      </Pressable>
    );
    const skip = (
      <Pressable testID="diag-skip" accessibilityRole="button" onPress={() => { saveAutoPick(); router.replace('/study'); }} style={[s.option, s.wide]}>
        <Text style={s.optionText}>{onlyLevel ? '바로 시작' : '건너뛰고 바로 시작'}</Text>
      </Pressable>
    );
    return (
      <View style={[s.root, pad, s.center]}>
        <Text accessibilityRole="header" style={s.title}>{onlyLevel ? '어떻게 시작할까요?' : `${shownPick.name}에서 시작해요`}</Text>
        {onlyLevel ? <>{skip}{go}</> : <>{go}{skip}</>}
      </View>
    );
  }

  if (!level) {
    return (
      <ScrollView style={[s.root, pad]} contentContainerStyle={s.list}>
        <Text accessibilityRole="header" style={s.title}>수준을 골라 주세요</Text>
        <Text style={s.mute}>고른 수준 근처에서 {DIAG_ITEM_COUNT}문제를 내요. 모르면 '모르겠어요'를 눌러 주세요.</Text>
        {levels.map((lv) => (
          <Pressable key={lv.deckId} testID={`diag-level-${lv.deckId}`} accessibilityRole="button"
            onPress={() => choose(lv)} style={s.option}>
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
      <Text style={[s.mute, s.statLabel]}>{label}</Text>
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
  wide: { alignSelf: 'stretch' },
  centerText: { textAlign: 'center' },
  statLabel: { fontSize: 13, textAlign: 'center' },
  statRow: { flexDirection: 'row', gap: 8, marginVertical: 8, alignSelf: 'stretch' },
  stat: { flex: 1, backgroundColor: colors.surf, borderRadius: radii.button, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center' },
  statValue: { fontSize: fonts.title, fontWeight: '800', color: colors.ink },
  primaryBtn: {
    backgroundColor: colors.btnTop, color: colors.btnInk, fontSize: 17, fontWeight: '800',
    paddingVertical: 14, paddingHorizontal: 28, borderRadius: radii.button, overflow: 'hidden',
  },
});
