// 학습 화면: engine.buildSession 회차 → 카드(앞 → 힌트1 → 힌트2 → 정답) → 스와이프/버튼 평가 → review_log.
// '몰랐다' 카드는 회차 끝에 연습으로 한 번 더(기록 안 함, W5 결정).
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { hapticRate } from '../../feedback/haptics';
import { Text } from '../../ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AUTO_SPEAK_EXAMPLE_KEY, makeAutoSpeaker, stop as stopAudio } from '../../audio/player';
import { contentRepo, type Hook } from '../../db/content';
import { e2eFieldsPatch, installE2eDebug, isE2e } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo, type ReviewLog } from '../../db/user';
import { applyReview, mapRating, startOfStudyDayIso, studyDay, type Layer, type UserCard } from '../../engine';
import { BackFace, FrontFace, IntroFace, type CardModel, type CoverKey, type Covers } from '../../subjects/english/CardFaces';
import {
  buildClozeChoices, buildExampleCloze, buildNuanceChoice, defaultHookId, isClozeCorrect, isCorrectChoice,
  type ClozePoolWord, type Template, type WordFields,
} from '../../subjects/english/templates';
import { boxColors, colors, fonts, radii } from '../../theme';
import { STAGE_KO } from '../palace/stage';
import {
  addRatingStats, afterRating, buildStudyQueue, doneCounts, grownInSession, hintsUsedOf, noteUndone, reratePolicy, responseMs, toDbUserCard,
  undoAfterRating, undoChange, undoRatingStats, uuidV4, writesLog,
  type BoxChange, type StudyItem, type StudyStats,
} from './session';
import { buildTodayPlan, countNextStudyDay } from '../../home/today';
import { STREAK_CELEBRATED_KEY, streakCelebration, streakDays } from '../../home/stats';
import { Confetti } from '../Confetti';
import { LoadError } from '../LoadError';
import { useLoadFailure } from '../../db/autoRetry';
import { SwipeCard, type SwipeCardHandle } from './SwipeCard';

const COACH_SESSIONS = 3;
const GROWN_SHOWN = 5;
const COUNT_UP_MS = 800;

/** 완료 화면의 큰 숫자: 0에서 최종값까지 0.8초 올라간다. 보이는 글자만 올라가고 접근성 라벨은 처음부터 최종값. e2e·'동작 줄이기'면 바로 최종값. */
function DoneCount({ value }: { value: number }) {
  const [n, setN] = useState(isE2e() ? value : 0);
  useEffect(() => {
    if (isE2e()) { setN(value); return; }
    let alive = true;
    let raf = 0;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!alive) return;
      if (reduce) { setN(value); return; }
      const t0 = Date.now();
      const tick = () => {
        const p = Math.min(1, (Date.now() - t0) / COUNT_UP_MS);
        setN(Math.round(value * p));
        if (p < 1 && alive) raf = requestAnimationFrame(tick);
      };
      tick();
    }).catch(() => { if (alive) setN(value); });
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [value]);
  return <Text testID="done-count" accessibilityLabel={`${value}장`} style={s.doneBigNum}>{`${n}장`}</Text>;
}

/** 방금 한 평가: 다음 평가·회차 끝·화면 떠남·앱 뒤로 가기 때 저장하고, 되돌리면 버린다(review_log 는 지울 수 없게 보호돼 있다). */
interface Pending {
  db: AppDbs['user']; state: UserCard; log: ReviewLog; prev: UserCard; cardId: string; idx: number; knew: boolean;
}

interface Loaded { dbs: AppDbs; userCards: Map<string, UserCard>; techniques: Map<string, string>; speakExample: boolean; pool: ClozePoolWord[] }

/** day = 오늘 학습일 번호(빈칸 보기 자리가 날마다 바뀌게 씨앗에 넣는다). */
export function loadModel(dbs: AppDbs, techniques: Map<string, string>, cardId: string, pool: readonly ClozePoolWord[], day: number): CardModel {
  const cr = contentRepo(dbs.content);
  const card = cr.getCard(cardId)!;
  const note = cr.getNote(card.note_id)!;
  const fields = { ...(JSON.parse(note.fields_json) as WordFields), ...e2eFieldsPatch(note.id) };
  const template = card.template as Template;
  const hooks = cr.listActiveHooksByNote(note.id).map((h: Hook) => ({
    ...h, techniqueName: techniques.get(h.technique_id) ?? h.technique_id,
  }));
  return {
    cardId, noteId: note.id, template, layer: card.layer as Layer, fields, hooks, freqStar: note.freq_star,
    cloze: template === 'example_cloze' ? buildExampleCloze(fields) : null,
    clozeChoices: template === 'example_cloze' ? buildClozeChoices(fields, pool, `${cardId}#${day}`) : null,
    nuance: template === 'nuance_choice' ? buildNuanceChoice(fields, cardId) : null,
  };
}

export function StudyScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pad = { paddingBottom: 24 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right };
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);
  const [queue, setQueue] = useState<StudyItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [model, setModel] = useState<CardModel | null>(null);
  const [hints, setHints] = useState(0);
  // 복습 면에서 연 덮인 칸(F-4). 힌트 사다리(hints)와 따로 세고 기록할 때만 합친다.
  const [covers, setCovers] = useState<Covers>({ scene: false, hint1: false });
  const [flipped, setFlipped] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [hookId, setHookId] = useState<string | null>(null);
  const [stats, setStats] = useState<StudyStats>({ logged: 0, knew: 0, again: 0 });
  const [hasPending, setHasPending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const pending = useRef<Pending | null>(null);
  // 되돌린 카드 → 되돌리기 전 평가의 힌트 수. 그 카드가 저장될 때까지 유지(재평가 상한용)
  // 이전 평가 저장이 실패해 멈춘 평가: '다시 시도'가 저장에 성공하면 이어서 처리
  const resumeRate = useRef<(() => void) | null>(null);
  const rateRef = useRef<((knewIn: boolean, ratedAt: number) => void) | null>(null);
  const undone = useRef<Map<string, number>>(new Map());
  // 이번 회차 평가마다의 상자 변화(완료 화면의 '숲에 새로 자란 것'). 되돌리면 마지막 항목을 뺀다.
  const changes = useRef<BoxChange[]>([]);
  const [doneInfo, setDoneInfo] = useState<{ done: number; noHint: number; missed: number; tomorrow: number } | null>(null);
  // 이번 회차가 닿은 특별한 연속 일수(3·7·14·30·50·100). 한 번 정해지면 되돌리기 뒤 다시 끝나도 그대로 둔다.
  const [streakShown, setStreakShown] = useState<number | null>(null);
  const [coach, setCoach] = useState(false);
  // 스와이프 코치 횟수는 화면이 떠 있는 동안 한 번만 올린다(자동 재시도·'다시 시도'로 불러오기가 다시 돌아도)
  const coachCounted = useRef(false);
  const shownAt = useRef(0);
  const revealedAt = useRef<number | null>(null);
  const cardRef = useRef<SwipeCardHandle>(null);
  const speaker = useRef(makeAutoSpeaker());

  // 회차 만들기
  useEffect(() => {
    let alive = true;
    (async () => {
      const dbs = await getAppDbs();
      installE2eDebug(dbs.user);
      // 스와이프 코치: 처음 3회차 진입에만(진입마다 +1). e2e(?e2e=1)에서는 끈다.
      const ur = userRepo(dbs.user);
      if (!coachCounted.current) {
        const shown = Number(ur.getSetting('coach_shown') ?? 0) || 0;
        if (shown < COACH_SESSIONS && !isE2e()) {
          ur.setSetting('coach_shown', String(shown + 1));
          coachCounted.current = true;
          if (alive) setCoach(true);
        }
      }
      const cr = contentRepo(dbs.content);
      const { cards, ids, featured } = buildTodayPlan(dbs, new Date());
      const techniques = new Map(cr.listTechniques().map((t) => [t.id, t.name_ko]));
      if (!alive) return;
      const speakExample = ur.getSetting(AUTO_SPEAK_EXAMPLE_KEY) === '1';
      const pool = cr.listNotesBySubject('en').map((n): ClozePoolWord => {
        const f = JSON.parse(n.fields_json) as WordFields;
        return { word: f.word, pos: f.pos };
      });
      setLoaded({ dbs, userCards: new Map(cards.map((c) => [c.card_id, c])), techniques, speakExample, pool });
      setQueue(buildStudyQueue(ids, cards, new Set(featured)));
    })().catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; stopAudio(); };
  }, [retry]);

  const item = queue[idx];

  // 쥐고 있는 평가를 한 트랜잭션으로 저장. 실패하면 pending 을 유지하고 false.
  // report=true(화면에서 누른 경우)면 오류 화면을 띄우고, 아니면(화면을 떠나거나 앱이 뒤로 갈 때) 콘솔 경고만 남긴다.
  const flush = useCallback((report: boolean): boolean => {
    const p = pending.current;
    if (!p) return true;
    const ur = userRepo(p.db);
    p.db.exec('BEGIN');
    try {
      ur.upsertUserCard(toDbUserCard(p.state, p.log.reviewed_at));
      ur.appendReviewLog(p.log);
      p.db.exec('COMMIT');
    } catch (e) {
      try { p.db.exec('ROLLBACK'); } catch { /* BEGIN 자체가 실패한 경우 */ }
      if (report) setSaveError(String(e));
      else console.warn('방금 평가를 저장하지 못했어요', e);
      return false;
    }
    pending.current = null;
    undone.current.delete(p.cardId);
    setHasPending(false);
    setSaveError(null);
    return true;
  }, []);

  // 학습 화면이 사라질 때·다른 화면이 위에 올라올 때, 앱이 뒤로 갈 때 저장.
  // 웹: AppState 는 visibilitychange 만 전달하므로 탭 닫기·페이지 떠남(pagehide)을 더한다.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st !== 'active') flush(false); });
    const onHide = () => { flush(false); };
    const web = Platform.OS === 'web' && typeof window !== 'undefined';
    if (web) window.addEventListener('pagehide', onHide);
    return () => {
      sub?.remove();
      if (web) window.removeEventListener('pagehide', onHide);
      flush(false);
    };
  }, [flush]);
  useFocusEffect(useCallback(() => () => { flush(false); }, [flush]));

  // 음성 자동 재생(e2e 에서는 끔): 앞면이 뜨면 단어 1회(단어가 보이는 meaning_recall 만 — 빈칸 카드는 정답이 들린다),
  // 설정이 켜져 있으면 뒤집힐 때 예문 1. 실패는 player 가 삼키고 스피커 버튼이 남는다.
  useEffect(() => {
    if (!model || !loaded || isE2e()) return;
    if (!flipped && model.template === 'meaning_recall') speaker.current.word(model.noteId);
    if (flipped && loaded.speakExample) speaker.current.example(model.noteId);
  }, [model, flipped, loaded]);

  // 카드가 바뀔 때 상태 초기화
  useEffect(() => {
    if (!loaded || !item) { setModel(null); return; }
    const m = loadModel(loaded.dbs, loaded.techniques, item.cardId, loaded.pool, studyDay(Date.now()));
    setModel(m);
    setHints(0);
    setCovers({ scene: false, hint1: false });
    setFlipped(false);
    setPicked(null);
    const uc = loaded.userCards.get(item.cardId);
    setHookId(defaultHookId(m.hooks, uc?.chosen_hook_id ?? null));
    shownAt.current = Date.now();
    revealedAt.current = null;
  }, [loaded, item, idx]);

  const reveal = useCallback(() => {
    if (revealedAt.current === null) revealedAt.current = Date.now();
    setFlipped(true);
  }, []);

  const maxHints = model?.fields.hints.length ?? 0;
  const nextHint = useCallback(() => {
    if (hints < maxHints) setHints(hints + 1);
    else reveal();
  }, [hints, maxHints, reveal]);

  const openCover = useCallback((k: CoverKey) => setCovers((c) => ({ ...c, [k]: true })), []);

  const pick = useCallback((c: string) => {
    setPicked(c);
    reveal();
  }, [reveal]);

  const canKnow = !(picked !== null && model && (
    (model.nuance && !isCorrectChoice(model.nuance, picked)) || (model.clozeChoices && !isClozeCorrect(model.fields, picked))
  ));

  const rate = useCallback((knewIn: boolean, ratedAt: number) => {
    if (!loaded || !item || !model) return;
    const knew = knewIn && canKnow;
    setCoach(false);
    if (!flush(true)) { resumeRate.current = () => rateRef.current?.(knewIn, ratedAt); return; }
    hapticRate(knew);
    if (writesLog(item)) {
      const hintsUsed = hintsUsedOf(Number(covers.scene) + Number(covers.hint1), hints);
      const ms = responseMs(shownAt.current, revealedAt.current, ratedAt);
      const prev = loaded.userCards.get(item.cardId)!;
      // 되돌린 카드는 Easy 없이, 힌트 수는 되돌리기 전보다 적지 않게
      const re = reratePolicy(undone.current.get(item.cardId), hintsUsed, prev.state === 'new');
      const { state, log } = applyReview(prev, {
        card_id: item.cardId, hook_id: hookId, layer: model.layer,
        rating: mapRating({ knew, hintsUsed: re.hintsUsed, responseMs: ms, firstSeen: re.firstSeen }), hints_used: re.hintsUsed, response_ms: ms, source: 'study',
      }, { now: () => new Date(ratedAt), uuid: () => uuidV4() });
      pending.current = { db: loaded.dbs.user, state, log: log as ReviewLog, prev, cardId: item.cardId, idx, knew };
      setHasPending(true);
      loaded.userCards.set(item.cardId, state);
      setStats((st) => addRatingStats(st, knew));
      changes.current = [...changes.current, { noteId: model.noteId, word: model.fields.word, boxBefore: prev.box, boxAfter: state.box, wasNew: prev.state === 'new' }];
    }
    setQueue((q) => afterRating(q, idx, knew));
    setIdx((i) => i + 1);
  }, [loaded, item, model, canKnow, hints, covers, hookId, idx, flush]);

  rateRef.current = rate;

  // 소개 면의 '다음'(F-9): 쥐고 있던 직전 평가를 저장하고 다음 항목으로. 기록은 남기지 않는다.
  const introRef = useRef<(() => void) | null>(null);
  const nextIntro = useCallback(() => {
    if (!flush(true)) { resumeRate.current = () => introRef.current?.(); return; }
    setIdx((i) => i + 1);
  }, [flush]);
  introRef.current = nextIntro;

  // 방금 평가 되돌리기: 쥐고 있던 평가를 버리고 카드 상태·대기열·통계·위치를 평가 전으로
  const undo = useCallback(() => {
    const p = pending.current;
    if (!p || !loaded) return;
    pending.current = null;
    undone.current = noteUndone(undone.current, p.cardId, p.log.hints_used);
    setHasPending(false);
    loaded.userCards.set(p.cardId, p.prev);
    setQueue((q) => undoAfterRating(q, p.idx, p.knew));
    setStats((st) => undoRatingStats(st, p.knew));
    changes.current = undoChange(changes.current);
    setIdx(p.idx);
  }, [loaded]);

  // 완료 화면이 뜰 때 한 번: 오늘 전체 학습 기록 + 쥐고 있는 마지막 평가로 '외웠어요/다시 만나요' 수를 세고,
  // 같은 평가를 반영해 다음 학습일에 할 양을 센다
  const finished = !!loaded && queue.length > 0 && !item;
  useEffect(() => {
    if (!finished || !loaded) { setDoneInfo(null); return; }
    const now = new Date();
    const today = userRepo(loaded.dbs.user).listStudyRatingsSince(startOfStudyDayIso(now));
    const p = pending.current;
    const tomorrow = countNextStudyDay(loaded.dbs, now, p?.state ?? null);
    setDoneInfo({ ...doneCounts(today, p ? { card_id: p.cardId, rating: p.log.rating } : null), tomorrow });
    // 특별한 연속 학습일: 이번 회차 평가(아직 저장 전일 수 있다)를 오늘 기록으로 더해 센다. 표식을 남겨 같은 연속에는 한 번만 보인다.
    if (streakShown === null) {
      const ur = userRepo(loaded.dbs.user);
      const logs = ur.listAllReviewLog().map((r) => r.reviewed_at);
      logs.push(now.toISOString());
      const n = streakDays(logs, now);
      const mark = streakCelebration(n, studyDay(now.getTime()), ur.getSetting(STREAK_CELEBRATED_KEY) ?? null);
      if (mark) { ur.setSetting(STREAK_CELEBRATED_KEY, mark); setStreakShown(n); }
    }
  }, [finished, loaded, streakShown]);

  if (saveError) {
    return (
      <View style={[s.root, pad]}>
        <LoadError title="방금 평가를 저장하지 못했어요" message={saveError} onRetry={() => { if (flush(true)) { const r = resumeRate.current; resumeRate.current = null; r?.(); } }} />
      </View>
    );
  }
  if (error) return <View style={[s.root, pad]}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (!loaded) return <View style={[s.root, pad, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  if (!item) {
    // 떠나기 전에 쥐고 있는 평가를 저장하고, 성공하면 이동(실패하면 저장 실패 화면)
    const leave = (go: () => void) => () => { if (flush(true)) go(); };
    if (queue.length === 0) {
      return (
        <View style={[s.root, pad, s.center]} testID="study-done">
          <Text accessibilityRole="header" style={s.doneTitle}>오늘 할 카드가 없어요</Text>
          <Pressable testID="done-home" accessibilityRole="link" onPress={leave(() => router.replace('/'))} style={s.homeBtn}>
            <Text style={s.homeBtnText}>홈으로</Text>
          </Pressable>
        </View>
      );
    }
    const { grown, planted } = grownInSession(changes.current);
    const shown = grown.slice(0, GROWN_SHOWN);
    return (
      <View style={[s.root, pad]} testID="study-done">
        <ScrollView contentContainerStyle={s.doneScroll}>
          <Text accessibilityRole="header" style={s.doneTitle}>오늘 학습 끝!</Text>
          <View style={s.doneBig}>
            <Text style={s.doneBigLabel}>오늘</Text>
            {doneInfo ? <DoneCount value={doneInfo.done} /> : <Text testID="done-count" style={s.doneBigNum}> </Text>}
            <Text style={s.doneBigLabel}>알았어요</Text>
          </View>
          {streakShown ? <Text testID="done-streak" style={s.doneStreak}>연속 {streakShown}일!</Text> : null}
          <Text testID="done-nohint" style={s.doneSub}>{doneInfo ? `그중 힌트 없이 ${doneInfo.noHint}장` : ' '}</Text>
          <Text testID="done-missed" style={s.doneSub}>
            {!doneInfo ? ' ' : doneInfo.missed > 0 ? `${doneInfo.missed}장은 곧 다시 만나요` : '모두 기억하고 있어요'}
          </Text>
          {hasPending ? (
            <Pressable testID="undo-rate" accessibilityRole="button" onPress={undo} style={s.doneUndo}>
              <Text style={s.undoText}>방금 평가 되돌리기</Text>
            </Pressable>
          ) : null}
          <View style={s.doneCard}>
            <Text style={s.doneHead}>정원에 새로 자란 것</Text>
            <View testID="done-grown" style={s.grownList}>
              {shown.map((g) => (
                <View key={g.noteId} style={s.grownRow}>
                  <View style={[s.grownDot, { backgroundColor: boxColors[g.box - 1].tones[0] }]} />
                  <Text style={s.grownWord}>{g.word}</Text>
                  <Text style={s.grownStage}>{STAGE_KO[g.box - 1]}</Text>
                </View>
              ))}
              {planted > 0 ? <Text style={s.grownMore}>새로 심은 씨앗 {planted}개</Text> : null}
              {grown.length > GROWN_SHOWN ? <Text style={s.grownMore}>외 {grown.length - GROWN_SHOWN}개</Text> : null}
              {grown.length === 0 && planted === 0 ? <Text style={s.grownMore}>정원이 조금 더 푸르러졌어요</Text> : null}
            </View>
          </View>
          <Text testID="done-tomorrow" style={s.doneSub}>
            {!doneInfo ? ' ' : doneInfo.tomorrow > 0 ? `내일 ${doneInfo.tomorrow}장쯤 만나요` : '내일은 쉬어도 돼요'}
          </Text>
        </ScrollView>
        <View style={s.doneFoot}>
          <Pressable testID="done-forest" accessibilityRole="link" style={s.cta}
            onPress={leave(() => router.push(grown[0] ? `/place?focus=${encodeURIComponent(grown[0].noteId)}` : '/place'))}>
            <Text style={s.ctaText}>{grown.length > 0 ? '내 나무 보러 가기' : '정원 둘러보기'}</Text>
          </Pressable>
          <Pressable testID="done-home" accessibilityRole="link" onPress={leave(() => router.replace('/'))} style={s.homeBtn}>
            <Text style={s.homeBtnText}>홈으로</Text>
          </Pressable>
        </View>
        {streakShown ? <Confetti testID="done-confetti" /> : null}
      </View>
    );
  }

  const mainTotal = queue.filter((q) => q.kind === 'review' || q.kind === 'check').length;
  const intro = item.kind === 'intro';
  const pos = Math.min(idx + 1, queue.length);
  const hintLabel = hints >= maxHints ? '정답 보기' : hints === 0 ? '힌트 보기' : '힌트 하나 더';

  return (
    <View style={[s.root, pad]}>
      <View style={s.top}>
        <View style={s.progress}><View style={[s.progressFill, { width: `${(idx / queue.length) * 100}%` }]} /></View>
        <Text testID="study-progress" style={s.progressLabel}>{pos} / {queue.length}</Text>
      </View>
      <View style={s.topRow}>
        {/* 되돌리기가 떠 있으면 오른쪽과 겹치지 않게 왼쪽 끝에 붙이고 글자를 줄인다 */}
        <View style={hasPending && !intro ? s.topLeft : undefined}>
          {item.kind === 'practice' ? (
            <Text testID="practice-badge" style={s.practice}>{hasPending ? '연습' : '연습 · 다시 보기(기록 안 함)'}</Text>
          ) : (
            <Text style={s.practiceGhost}>오늘 {mainTotal}장</Text>
          )}
        </View>
        {hasPending && !intro ? (
          <Pressable testID="undo-rate" accessibilityRole="button" onPress={undo} style={s.undoTop}>
            <Text style={s.undoText}>방금 평가 되돌리기</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={s.deck}>
        {model && model.cardId === item.cardId && intro ? <IntroFace m={model} hookId={hookId} /> : null}
        {model && model.cardId === item.cardId && !intro ? (
          <SwipeCard
            key={idx}
            ref={cardRef}
            flipped={flipped}
            canKnow={canKnow}
            onRate={rate}
            onSwipeUp={nextHint}
            front={
              <FrontFace m={model} hints={hints} picked={picked} onPick={pick} hookId={hookId}
                reviewFace={item.kind === 'review' || item.kind === 'check'} covers={covers} onCover={openCover} />
            }
            foot={
              <View style={s.foot}>
                <Pressable testID="hint-btn" accessibilityRole="button" onPress={nextHint} style={s.chipBtn}>
                  <Text style={s.chipText}>{hintLabel}</Text>
                </Pressable>
                {hints < maxHints ? (
                  <Pressable testID="reveal-btn" accessibilityRole="button" onPress={reveal} style={s.ghostBtn}>
                    <Text style={s.ghostText}>바로 정답</Text>
                  </Pressable>
                ) : null}
              </View>
            }
            back={<BackFace m={model} picked={picked} hookId={hookId} onHook={setHookId} />}
          />
        ) : null}
      </View>
      {/* 코치 자리는 코치가 켜져 있을 때만(첫 3회차). 켜져 있는 동안은 자리를 유지해 카드가 출렁이지 않게. */}
      {coach && !intro ? (
        <View style={s.coachSlot} pointerEvents="none">
          {!flipped ? (
            <View testID="swipe-coach" style={s.coach}>
              <Ionicons name="arrow-back" size={14} color="#FFFFFF" />
              <Text style={s.coachText}>밀어서 평가</Text>
              <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
            </View>
          ) : null}
        </View>
      ) : null}
      {intro ? (
        <Pressable testID="intro-next" accessibilityRole="button" onPress={nextIntro} style={s.cta}>
          <Text style={s.ctaText}>다음</Text>
        </Pressable>
      ) : (
      <View style={s.rateRow}>
        <Pressable testID="rate-dunno" accessibilityRole="button" accessibilityLabel="몰랐다"
          hitSlop={{ top: 10, bottom: 10 }} onPress={() => cardRef.current?.fly(false)} style={[s.rateBtn, s.rateLeft]}>
          <View style={s.rateInner}>
            <Ionicons name="arrow-back" size={16} color={colors.warmInk} />
            <Text style={[s.rateText, { color: colors.warmInk }]}>모르겠어요</Text>
          </View>
        </Pressable>
        <Text style={s.rateDot}>•</Text>
        <Pressable testID="rate-know" accessibilityRole="button" accessibilityLabel="알았다" disabled={!canKnow}
          hitSlop={{ top: 10, bottom: 10 }} onPress={() => cardRef.current?.fly(true)} style={[s.rateBtn, s.rateRight, !canKnow && s.disabled]}>
          <View style={s.rateInner}>
            <Text style={[s.rateText, { color: colors.accentInk }]}>알아요</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.accentInk} />
          </View>
        </Pressable>
      </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  progress: { flex: 1, height: 10, borderRadius: radii.pill, backgroundColor: colors.surf2, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.accent },
  progressLabel: { fontSize: 14, fontWeight: '700', color: colors.mute, minWidth: 52, textAlign: 'right' },
  practice: {
    fontSize: 13, fontWeight: '800', color: colors.warmInk,
    backgroundColor: colors.warmSoft, paddingVertical: 4, paddingHorizontal: 12, borderRadius: radii.pill, overflow: 'hidden',
  },
  topRow: { height: 44, marginTop: 4, alignItems: 'center', justifyContent: 'center' },
  practiceGhost: { fontSize: 13, fontWeight: '700', color: colors.mute, paddingVertical: 4 },
  topLeft: { position: 'absolute', left: 0, top: 0, bottom: 0, justifyContent: 'center' },
  undoTop: { position: 'absolute', right: 0, top: 0, bottom: 0, minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  doneUndo: { minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  deck: { flex: 1, minHeight: 420, marginTop: 12, marginBottom: 10 },
  foot: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 8 },
  chipBtn: { height: 40, paddingHorizontal: 18, borderRadius: radii.pill, backgroundColor: colors.chip, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  ghostBtn: { height: 40, paddingHorizontal: 12, justifyContent: 'center' },
  ghostText: { fontSize: 14, fontWeight: '700', color: colors.mute },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rateBtn: { flex: 1, height: 30, justifyContent: 'center' },
  rateInner: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rateLeft: { alignItems: 'flex-start' },
  rateRight: { alignItems: 'flex-end' },
  rateDot: { fontSize: 12, color: colors.mute },
  disabled: { opacity: 0.4 },
  rateText: { fontSize: 14, fontWeight: '800' },
  coachSlot: { height: 26, marginBottom: 6, alignItems: 'center', justifyContent: 'center' },
  coach: {
    paddingVertical: 3, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10,
    borderRadius: radii.pill, backgroundColor: 'rgba(30,35,32,.55)',
  },
  undoText: { fontSize: 13, fontWeight: '800', color: colors.mute },
  coachText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  doneTitle: { fontSize: fonts.title, fontWeight: '800', color: colors.ink },
  doneSub: { fontSize: fonts.body, color: colors.mute },
  doneScroll: { alignItems: 'center', gap: 16, paddingVertical: 12 },
  doneBig: { alignItems: 'center' },
  doneBigLabel: { fontSize: fonts.body, color: colors.mute },
  doneBigNum: { fontSize: 56, fontWeight: '800', color: colors.accentInk },
  doneStreak: { fontSize: fonts.title, fontWeight: '800', color: colors.accentInk },
  doneCard: { alignSelf: 'stretch', backgroundColor: colors.surf, borderRadius: radii.button, padding: 16, gap: 10 },
  doneHead: { fontSize: fonts.body, fontWeight: '800', color: colors.ink },
  grownList: { gap: 8 },
  grownRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grownDot: { width: 14, height: 14, borderRadius: 7 },
  grownWord: { fontSize: fonts.body, fontWeight: '700', color: colors.ink },
  grownStage: { fontSize: 13, color: colors.mute },
  grownMore: { fontSize: 14, color: colors.mute },
  doneFoot: { gap: 4, paddingTop: 8 },
  cta: {
    height: 60, borderRadius: radii.button, backgroundColor: colors.btnTop, borderBottomWidth: 5,
    borderColor: colors.btnEdge, alignItems: 'center', justifyContent: 'center',
  },
  ctaText: { fontSize: 19, fontWeight: '800', color: colors.btnInk },
  homeBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  homeBtnText: { fontSize: 17, fontWeight: '800', color: colors.accentInk },
});
