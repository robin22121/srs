// 주간 보스전(보스전 개편): 이번 주 묶음(engine/boss.ts)을 단어 → 뜻 4지로 푼다. 답 1번에 HP 1 감소, 연습·힌트·되돌리기 없음.
// 답은 bossSave.saveBossAnswer(source=boss, layer=choice)로 기록 — 복습 간격은 바꾸지 않고 틀린 카드만 다음 학습일로 당긴다(B-5).
// 판 상태·다시 도전은 그 주 보스전 기록에서 계산한다(B-3). 6할 이상이면 승리 + 색종이, 미만이면 틀린 단어와 다시 도전 안내.
import { Link } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contentRepo } from '../../db/content';
import { installE2eDebug } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo } from '../../db/user';
import {
  bossChoices, bossMeaning, bossWeekIdAt, noteOfCardId, openWeeklyBattle, type BossChoiceWord, type BossState,
} from '../../engine';
import { Speak } from '../../subjects/english/CardFaces';
import type { WordFields } from '../../subjects/english/templates';
import { colors, fonts, radii } from '../../theme';
import { uuidV4 } from '../study/session';
import { LoadError } from '../LoadError';
import { useLoadFailure } from '../../db/autoRetry';
import { loadBossState, saveBossAnswer, syncBattleCopy, weekBossLogs } from './bossSave';

interface Fight { dbs: AppDbs; weekId: string; cardIds: string[]; words: Map<string, BossChoiceWord>; pool: BossChoiceWord[] }
interface Play { round: number; queue: string[] }
type Phase =
  | { kind: 'play'; play: Play }
  | { kind: 'end'; state: BossState; justWon: boolean }
  | { kind: 'week_changed' };

function loadFight(dbs: AppDbs, now: Date): { fight: Fight; state: BossState } | null {
  const ur = userRepo(dbs.user);
  const weekId = bossWeekIdAt(now);
  const opened = openWeeklyBattle(
    { getBattle: ur.getBossBattle, insertBattle: ur.insertBossBattle, updateBattleCards: ur.updateBossBattleCards },
    { logs: ur.listAllReviewLog(), userCards: ur.listUserCards(), weekBossLogCount: weekBossLogs(dbs.user, weekId).length },
    now,
  );
  if (!opened) return null;
  const cardIds = JSON.parse(opened.battle.card_ids_json) as string[];
  const state = loadBossState(dbs.user, weekId, cardIds, now);
  if (state.rounds.length > 0) syncBattleCopy(dbs.user, weekId, state);
  const pool = contentRepo(dbs.content).listNotesBySubject('en').map((n): BossChoiceWord => {
    const f = JSON.parse(n.fields_json) as WordFields;
    return { noteId: n.id, deckId: n.deck_id, word: f.word, pos: f.pos, meanings: f.meanings, synonyms: f.nuance?.synonyms ?? [] };
  });
  return { fight: { dbs, weekId, cardIds, words: new Map(pool.map((w) => [w.noteId, w])), pool }, state };
}

/** 판 상태 → 처음 보여 줄 단계: 판이 없으면 1판, 안 끝난 판은 이어서, 끝났으면 끝 화면. */
function phaseOf(fight: Fight, st: BossState): Phase {
  const last = st.rounds.at(-1);
  if (!last) return { kind: 'play', play: { round: 1, queue: fight.cardIds } };
  if (!last.finished) return { kind: 'play', play: { round: last.no, queue: st.remaining } };
  return { kind: 'end', state: st, justWon: false };
}

const CONFETTI_COLORS = ['#E8745A', '#F4DC92', '#72D6AC', '#95A2E0', '#F7C6A3', '#3FB98A'];
const PIECES = Array.from({ length: 28 }, (_, i) => ({
  x: (i * 37) % 100, fall: 380 + ((i * 53) % 260), spin: ((i * 71) % 360) - 180, delay: (i % 7) * 0.04, color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
}));

/** 이긴 순간 색종이(짧게). '동작 줄이기' 설정이면 그리지 않는다. */
function Confetti() {
  const [show, setShow] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!alive || reduce) return;
      setShow(true);
      Animated.timing(anim, { toValue: 1, duration: 1800, useNativeDriver: Platform.OS !== 'web' }).start(() => { if (alive) setShow(false); });
    }).catch(() => {});
    return () => { alive = false; };
  }, [anim]);
  if (!show) return null;
  return (
    <View testID="boss-confetti" pointerEvents="none" style={StyleSheet.absoluteFill}>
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

export function BossScreen() {
  const insets = useSafeAreaInsets();
  const pad = { paddingBottom: 24 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right };
  const [fight, setFight] = useState<Fight | null>(null);
  const [none, setNone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [idx, setIdx] = useState(0);
  const [hp, setHp] = useState(0);
  const [answered, setAnswered] = useState<{ picked: number; correct: boolean } | null>(null);
  const [hit, setHit] = useState(false);
  const lastState = useRef<BossState | null>(null);
  const lock = useRef(false);
  const shownAt = useRef(0);

  useEffect(() => {
    let alive = true;
    setFight(null); setNone(false); setPhase(null);
    (async () => {
      const dbs = await getAppDbs();
      installE2eDebug(dbs.user, dbs.content);
      const loaded = loadFight(dbs, new Date());
      if (!alive) return;
      if (!loaded) { setNone(true); return; }
      const ph = phaseOf(loaded.fight, loaded.state);
      lastState.current = loaded.state;
      setFight(loaded.fight);
      setPhase(ph);
      setIdx(0); setAnswered(null); lock.current = false;
      setHp(ph.kind === 'play' ? ph.play.queue.length : 0);
    })().catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; };
  }, [retry]);

  const play = phase?.kind === 'play' ? phase.play : null;
  const cardId = play?.queue[idx];
  const word = cardId && fight ? fight.words.get(noteOfCardId(cardId)) : undefined;
  const choices = useMemo(
    () => (fight && play && word ? bossChoices(word, fight.pool, { week: fight.weekId, round: play.round }) : null),
    [fight, play, word],
  );
  useEffect(() => { shownAt.current = Date.now(); }, [cardId, play]);

  const answer = useCallback((i: number) => {
    if (!fight || !play || !cardId || !choices || lock.current) return;
    lock.current = true;
    const correct = i === choices.correctIndex;
    let res: ReturnType<typeof saveBossAnswer>;
    try {
      res = saveBossAnswer(fight.dbs.user, {
        weekId: fight.weekId, cardIds: fight.cardIds, cardId, correct, responseMs: Math.max(0, Date.now() - shownAt.current),
      }, { now: () => new Date(), uuid: () => uuidV4() });
    } catch (e) { setError(String(e)); return; }
    if (!res.saved) { setPhase({ kind: 'week_changed' }); return; }
    lastState.current = res.state;
    setAnswered({ picked: i, correct });
    setHp((h) => h - 1);
    setHit(true); setTimeout(() => setHit(false), 350);
  }, [fight, play, cardId, choices]);

  const next = useCallback(() => {
    if (!play || !answered) return;
    if (idx + 1 < play.queue.length) {
      setIdx(idx + 1); setAnswered(null); lock.current = false;
      return;
    }
    const st = lastState.current!;
    setPhase({ kind: 'end', state: st, justWon: !!st.rounds.at(-1)?.won });
  }, [play, answered, idx]);

  const startRetry = useCallback(() => {
    if (!fight || phase?.kind !== 'end') return;
    const last = phase.state.rounds.at(-1)!;
    setPhase({ kind: 'play', play: { round: last.no + 1, queue: fight.cardIds } });
    setIdx(0); setAnswered(null); lock.current = false; setHp(fight.cardIds.length);
  }, [fight, phase]);

  if (error) return <View style={[s.root, pad]}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (none) {
    return (
      <View style={[s.root, pad, s.center]} testID="boss-none">
        <Text style={s.doneTitle}>이번 주 보스가 아직 없어요</Text>
        <Text style={s.doneSub}>이번 주에 학습한 카드가 쌓이면 나타나요</Text>
        <Link href="/" style={s.homeBtn}>홈으로</Link>
      </View>
    );
  }
  if (!fight || !phase) return <View style={[s.root, pad, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  if (phase.kind === 'week_changed') {
    return (
      <View style={[s.root, pad, s.center]} testID="boss-week-changed">
        <Text accessibilityRole="header" style={s.doneTitle}>주가 바뀌었어요</Text>
        <Text style={s.doneSub}>지난주 보스전은 여기서 마감해요</Text>
        <Pressable testID="boss-reopen" accessibilityRole="button" onPress={() => setRetry((n) => n + 1)} style={s.retryBtn}>
          <Text style={s.retryText}>이번 주 보스 보기</Text>
        </Pressable>
        <Link href="/place" style={s.homeBtn}>기억의 장소로</Link>
      </View>
    );
  }

  const total = fight.cardIds.length;
  const pct = total ? Math.max(0, hp) / total : 0;
  const done = phase.kind === 'end';
  const header = (
    <View style={s.bossRow}>
      <View testID="boss-monster" style={[s.monster, hit && s.monsterHit, done && s.monsterDown]}>
        <View style={s.eyes}><View style={s.eye} /><View style={s.eye} /></View>
        <View style={s.mouth} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={s.week}>이번 주 보스</Text>
        <View style={s.hpTrack}><View testID="boss-hp-fill" style={[s.hpFill, { width: `${pct * 100}%` }]} /></View>
        <Text testID="boss-hp" style={s.hpText}>HP {Math.max(0, hp)} / {total}</Text>
        {play ? <Text testID="boss-pos" style={s.week}>{total - play.queue.length + Math.min(idx + 1, play.queue.length)} / {total}</Text> : null}
      </View>
    </View>
  );

  if (phase.kind === 'end') {
    const st = phase.state;
    const shown = st.rounds.find((r) => r.won) ?? st.rounds.at(-1)!;
    return (
      <View style={[s.root, pad]} testID={st.won ? 'boss-won' : 'boss-lost'}>
        {header}
        <ScrollView contentContainerStyle={[s.center, s.endBody]}>
          <Text accessibilityRole="header" testID="boss-end-title" style={s.doneTitle}>{st.won ? '보스를 물리쳤어요' : '보스가 버텼어요'}</Text>
          <Text testID="boss-score" style={s.doneSub}>맞힌 카드 {shown.correct} / {total}</Text>
          {!st.won ? (
            <View testID="boss-wrong-list" style={s.wrongBox}>
              <Text style={s.wrongHead}>틀린 단어</Text>
              {shown.wrong.map((id) => {
                const w = fight.words.get(noteOfCardId(id));
                return (
                  <Text key={id} testID="boss-wrong-item" style={s.wrongItem}>
                    <Text style={s.wrongWord}>{w?.word ?? id}</Text>  {w ? bossMeaning(w) : ''}
                  </Text>
                );
              })}
            </View>
          ) : null}
          {!st.won && st.retry === 'can' ? (
            <Pressable testID="boss-retry" accessibilityRole="button" onPress={startRetry} style={s.retryBtn}>
              <Text style={s.retryText}>다시 도전</Text>
            </Pressable>
          ) : null}
          {!st.won && st.retry !== 'can' ? (
            <Text testID="boss-retry-msg" style={s.retryMsg}>
              {st.retry === 'next_week' ? '다음 주 보스를 기다려요' : '내일 다시 도전할 수 있어요'}
            </Text>
          ) : null}
          <Link href="/place" style={s.homeBtn}>기억의 장소로</Link>
        </ScrollView>
        {st.won && phase.justWon ? <Confetti /> : null}
      </View>
    );
  }

  const last = idx + 1 >= phase.play.queue.length;
  return (
    <View style={[s.root, pad]}>
      {header}
      <View style={s.question}>
        {word ? (
          <View style={s.wordRow}>
            <Text testID="boss-word" style={s.word}>{word.word}</Text>
            <Speak noteId={word.noteId} kind="word" label="단어 듣기" />
          </View>
        ) : null}
        <Text style={s.prompt}>알맞은 뜻을 고르세요</Text>
        <View style={s.choices}>
          {choices?.choices.map((c, i) => {
            const isRight = !!answered && i === choices.correctIndex;
            const isWrongPick = !!answered && i === answered.picked && !answered.correct;
            return (
              <Pressable key={`${idx}-${i}`} testID={`boss-choice-${i}`} accessibilityRole="button" disabled={!!answered}
                accessibilityState={{ disabled: !!answered, selected: !!answered && i === answered.picked }}
                onPress={() => answer(i)} style={[s.choice, isRight && s.choiceRight, isWrongPick && s.choiceWrong]}>
                {isRight ? <Text testID="boss-correct-mark" style={s.mark}>✓</Text> : null}
                {isWrongPick ? <Text style={[s.mark, { color: colors.warmInk }]}>✕</Text> : null}
                <Text style={s.choiceText}>{c}</Text>
              </Pressable>
            );
          })}
        </View>
        {answered ? (
          <Text testID="boss-feedback" style={[s.feedback, { color: answered.correct ? colors.accentInk : colors.warmInk }]}>
            {answered.correct ? '맞았어요!' : `틀렸어요. 정답은 '${choices?.correct ?? ''}'`}
          </Text>
        ) : null}
      </View>
      <Pressable testID="boss-next" accessibilityRole="button" disabled={!answered} onPress={next}
        style={[s.nextBtn, !answered && s.disabled]}>
        <Text style={s.nextText}>{last ? '결과 보기' : '다음'}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 14 },
  endBody: { flexGrow: 1, paddingVertical: 20 },
  bossRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  monster: {
    width: 64, height: 56, borderRadius: 30, backgroundColor: '#7BC99A', borderBottomWidth: 5, borderColor: '#4FA97A',
    alignItems: 'center', justifyContent: 'center', gap: 5,
  },
  monsterHit: { backgroundColor: '#F3CFAE', transform: [{ rotate: '-8deg' }] },
  monsterDown: { opacity: 0.45, transform: [{ rotate: '12deg' }] },
  eyes: { flexDirection: 'row', gap: 14 },
  eye: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.ink },
  mouth: { width: 16, height: 6, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: colors.ink },
  week: { fontSize: 13, fontWeight: '800', color: colors.mute },
  hpTrack: { height: 14, borderRadius: radii.pill, backgroundColor: colors.surf2, overflow: 'hidden' },
  hpFill: { height: '100%', borderRadius: radii.pill, backgroundColor: '#E8745A' },
  hpText: { fontSize: 14, fontWeight: '800', color: colors.ink },
  question: { flex: 1, marginTop: 24, gap: 12 },
  wordRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  word: { fontSize: 34, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  prompt: { fontSize: fonts.sub, fontWeight: '700', color: colors.mute, textAlign: 'center', marginBottom: 6 },
  choices: { gap: 10 },
  choice: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingVertical: 12, paddingHorizontal: 16,
    borderRadius: radii.button, backgroundColor: colors.surf, borderWidth: 2, borderColor: colors.line,
  },
  choiceRight: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  choiceWrong: { backgroundColor: colors.warmSoft, borderColor: colors.warmEdge },
  choiceText: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink },
  mark: { fontSize: 16, fontWeight: '800', color: colors.accentInk },
  feedback: { fontSize: 15, fontWeight: '800', textAlign: 'center', marginTop: 4 },
  nextBtn: {
    height: 58, borderRadius: radii.button, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 4,
    backgroundColor: colors.btnTop, borderColor: colors.btnEdge,
  },
  nextText: { fontSize: 17, fontWeight: '800', color: colors.btnInk },
  disabled: { opacity: 0.4 },
  doneTitle: { fontSize: fonts.title, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  doneSub: { fontSize: fonts.body, color: colors.mute },
  wrongBox: { alignSelf: 'stretch', backgroundColor: colors.surf, borderRadius: 16, padding: 14, gap: 6 },
  wrongHead: { fontSize: 13, fontWeight: '800', color: colors.mute },
  wrongItem: { fontSize: 15, color: colors.ink },
  wrongWord: { fontWeight: '800' },
  retryBtn: { backgroundColor: colors.accent, borderRadius: radii.button, paddingVertical: 14, paddingHorizontal: 32 },
  retryText: { fontSize: 17, fontWeight: '800', color: colors.btnInk },
  retryMsg: { fontSize: 15, fontWeight: '700', color: colors.warmInk },
  homeBtn: {
    backgroundColor: colors.surf, color: colors.accentInk, fontSize: 17, fontWeight: '800',
    paddingVertical: 14, paddingHorizontal: 28, borderRadius: radii.button, overflow: 'hidden',
  },
  piece: { position: 'absolute', top: 0, width: 8, height: 12, borderRadius: 2 },
});
