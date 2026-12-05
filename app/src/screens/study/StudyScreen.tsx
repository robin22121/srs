// 학습 화면: engine.buildSession 회차 → 카드(앞 → 힌트1 → 힌트2 → 정답) → 스와이프/버튼 평가 → review_log.
// '몰랐다' 카드는 회차 끝에 연습으로 한 번 더(기록 안 함, W5 결정).
import { Link } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AUTO_SPEAK_EXAMPLE_KEY, makeAutoSpeaker, stop as stopAudio } from '../../audio/player';
import { contentRepo, type Hook } from '../../db/content';
import { e2eFieldsPatch, installE2eDebug, isE2e } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo, type ReviewLog } from '../../db/user';
import { applyReview, mapRating, MAX_HINTS, type Layer, type UserCard } from '../../engine';
import { BackFace, FrontFace, type CardModel } from '../../subjects/english/CardFaces';
import {
  buildExampleCloze, buildNuanceChoice, defaultHookId, isCorrectChoice, type Template, type WordFields,
} from '../../subjects/english/templates';
import { colors, fonts, radii } from '../../theme';
import {
  afterRating, initialQueue, responseMs, toDbUserCard, uuidV4, writesLog, type StudyItem,
} from './session';
import { buildTodayPlan } from '../../home/today';
import { LoadError } from '../LoadError';
import { SwipeCard, type SwipeCardHandle } from './SwipeCard';

const COACH_SESSIONS = 3;

interface Loaded { dbs: AppDbs; userCards: Map<string, UserCard>; techniques: Map<string, string>; speakExample: boolean }

export function loadModel(dbs: AppDbs, techniques: Map<string, string>, cardId: string): CardModel {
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
    nuance: template === 'nuance_choice' ? buildNuanceChoice(fields, cardId) : null,
  };
}

export function StudyScreen() {
  const insets = useSafeAreaInsets();
  const pad = { paddingBottom: 24 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right };
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [queue, setQueue] = useState<StudyItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [model, setModel] = useState<CardModel | null>(null);
  const [hints, setHints] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [hookId, setHookId] = useState<string | null>(null);
  const [stats, setStats] = useState({ logged: 0, knew: 0, again: 0 });
  const [coach, setCoach] = useState(false);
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
      const shown = Number(ur.getSetting('coach_shown') ?? 0) || 0;
      if (shown < COACH_SESSIONS && !isE2e()) {
        ur.setSetting('coach_shown', String(shown + 1));
        if (alive) setCoach(true);
      }
      const cr = contentRepo(dbs.content);
      const { cards, ids } = buildTodayPlan(dbs, new Date());
      const techniques = new Map(cr.listTechniques().map((t) => [t.id, t.name_ko]));
      if (!alive) return;
      const speakExample = ur.getSetting(AUTO_SPEAK_EXAMPLE_KEY) === '1';
      setLoaded({ dbs, userCards: new Map(cards.map((c) => [c.card_id, c])), techniques, speakExample });
      setQueue(initialQueue(ids));
    })().catch((e: unknown) => alive && setError(String(e instanceof Error ? e.message : e)));
    return () => { alive = false; stopAudio(); };
  }, [retry]);

  const item = queue[idx];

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
    const m = loadModel(loaded.dbs, loaded.techniques, item.cardId);
    setModel(m);
    setHints(0);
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

  const pick = useCallback((c: string) => {
    setPicked(c);
    reveal();
  }, [reveal]);

  const canKnow = !(model?.nuance && picked !== null && !isCorrectChoice(model.nuance, picked));

  const rate = useCallback((knewIn: boolean, ratedAt: number) => {
    if (!loaded || !item || !model) return;
    const knew = knewIn && canKnow;
    setCoach(false);
    if (writesLog(item)) {
      const hintsUsed = Math.min(hints, MAX_HINTS) as 0 | 1 | 2;
      const ms = responseMs(shownAt.current, revealedAt.current, ratedAt);
      const prev = loaded.userCards.get(item.cardId)!;
      const { state, log } = applyReview(prev, {
        card_id: item.cardId, hook_id: hookId, layer: model.layer,
        rating: mapRating({ knew, hintsUsed, responseMs: ms, firstSeen: prev.state === 'new' }), hints_used: hintsUsed, response_ms: ms, source: 'study',
      }, { now: () => new Date(ratedAt), uuid: () => uuidV4() });
      const db = loaded.dbs.user;
      const ur = userRepo(db);
      db.exec('BEGIN');
      try {
        ur.upsertUserCard(toDbUserCard(state, log.reviewed_at));
        ur.appendReviewLog(log as ReviewLog);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        setError(String(e));
        return;
      }
      loaded.userCards.set(item.cardId, state);
      setStats((s) => ({ logged: s.logged + 1, knew: s.knew + (knew ? 1 : 0), again: s.again + (knew ? 0 : 1) }));
    }
    setQueue((q) => afterRating(q, idx, knew));
    setIdx((i) => i + 1);
  }, [loaded, item, model, canKnow, hints, hookId, idx]);

  if (error) return <View style={[s.root, pad]}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (!loaded) return <View style={[s.root, pad, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  if (!item) {
    return (
      <View style={[s.root, pad, s.center]} testID="study-done">
        <Text accessibilityRole="header" style={s.doneTitle}>
          {queue.length === 0 ? '오늘 할 카드가 없어요' : '오늘 학습 끝!'}
        </Text>
        {queue.length > 0 ? (
          <Text style={s.doneSub}>{stats.logged}장 · 알았다 {stats.knew} · 몰랐다 {stats.again}</Text>
        ) : null}
        <Link href="/" style={s.homeBtn}>홈으로</Link>
      </View>
    );
  }

  const mainTotal = queue.filter((q) => !q.practice).length;
  const pos = Math.min(idx + 1, queue.length);
  const hintLabel = hints >= maxHints ? '정답 보기' : hints === 0 ? '힌트 보기' : '힌트 하나 더';

  return (
    <View style={[s.root, pad]}>
      <View style={s.top}>
        <View style={s.progress}><View style={[s.progressFill, { width: `${(idx / queue.length) * 100}%` }]} /></View>
        <Text testID="study-progress" style={s.progressLabel}>{pos} / {queue.length}</Text>
      </View>
      {item.practice ? (
        <Text testID="practice-badge" style={s.practice}>연습 · 다시 보기(기록 안 함)</Text>
      ) : (
        <Text style={s.practiceGhost}>오늘 {mainTotal}장</Text>
      )}
      <View style={s.deck}>
        {model && model.cardId === item.cardId ? (
          <SwipeCard
            key={idx}
            ref={cardRef}
            flipped={flipped}
            canKnow={canKnow}
            onRate={rate}
            onSwipeUp={nextHint}
            front={<FrontFace m={model} hints={hints} picked={picked} onPick={pick} hookId={hookId} />}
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
      {/* 스와이프 코치: 카드 밖(카드와 화살표 행 사이) 얇은 알약. 자리는 회차 내내 유지해 뒤집을 때 카드가 출렁이지 않게. */}
      {coach ? (
        <View style={s.coachSlot} pointerEvents="none">
          {!flipped ? (
            <View testID="swipe-coach" pointerEvents="none" style={s.coach}>
              <Text style={s.coachArrow}>←</Text>
              <Text style={s.coachText}>밀어서 평가</Text>
              <Text style={s.coachArrow}>→</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      <View style={s.rateRow}>
        <Pressable testID="rate-dunno" accessibilityRole="button" accessibilityLabel="몰랐다"
          hitSlop={{ top: 10, bottom: 10 }} onPress={() => cardRef.current?.fly(false)} style={[s.rateBtn, s.rateLeft]}>
          <Text style={[s.rateText, { color: colors.warmInk }]}>← 모르겠어요</Text>
        </Pressable>
        <Text style={s.rateDot}>•</Text>
        <Pressable testID="rate-know" accessibilityRole="button" accessibilityLabel="알았다" disabled={!canKnow}
          hitSlop={{ top: 10, bottom: 10 }} onPress={() => cardRef.current?.fly(true)} style={[s.rateBtn, s.rateRight, !canKnow && s.disabled]}>
          <Text style={[s.rateText, { color: colors.accentInk }]}>알아요 →</Text>
        </Pressable>
      </View>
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
    alignSelf: 'center', marginTop: 10, fontSize: 13, fontWeight: '800', color: colors.warmInk,
    backgroundColor: colors.warmSoft, paddingVertical: 4, paddingHorizontal: 12, borderRadius: radii.pill, overflow: 'hidden',
  },
  practiceGhost: { alignSelf: 'center', marginTop: 10, fontSize: 13, fontWeight: '700', color: colors.mute, paddingVertical: 4 },
  deck: { flex: 1, minHeight: 420, marginTop: 12, marginBottom: 10 },
  foot: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 8 },
  chipBtn: { height: 40, paddingHorizontal: 18, borderRadius: radii.pill, backgroundColor: colors.chip, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  ghostBtn: { height: 40, paddingHorizontal: 12, justifyContent: 'center' },
  ghostText: { fontSize: 14, fontWeight: '700', color: colors.mute },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rateBtn: { flex: 1, height: 30, justifyContent: 'center' },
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
  coachArrow: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  coachText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  doneTitle: { fontSize: fonts.title, fontWeight: '800', color: colors.ink },
  doneSub: { fontSize: fonts.body, color: colors.mute },
  homeBtn: {
    backgroundColor: colors.surf, color: colors.accentInk, fontSize: 17, fontWeight: '800',
    paddingVertical: 14, paddingHorizontal: 28, borderRadius: radii.button, overflow: 'hidden',
  },
});
