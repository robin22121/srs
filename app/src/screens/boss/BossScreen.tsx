// 주간 보스전: 이번 주 묶음(engine/boss.ts)을 푼다. HP = 남은 카드 수. 답은 applyReview(source=boss)로 기록.
// 몰랐다 카드는 끝에 연습으로 한 번 더(기록 안 함, 학습과 같은 규칙) — 연습까지 끝나야 HP 가 줄어든다.
import { Link } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contentRepo } from '../../db/content';
import { installE2eDebug } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo, type ReviewLog } from '../../db/user';
import {
  applyReview, bossProgress, bossResult, isoWeekId, isoWeekStart, mapRating, MAX_HINTS, openWeeklyBattle, type UserCard,
} from '../../engine';
import { BackFace, FrontFace, type CardModel } from '../../subjects/english/CardFaces';
import { defaultHookId, isCorrectChoice } from '../../subjects/english/templates';
import { colors, fonts, radii } from '../../theme';
import { afterRating, initialQueue, responseMs, toDbUserCard, uuidV4, writesLog, type StudyItem } from '../study/session';
import { LoadError } from '../LoadError';
import { useLoadFailure } from '../../db/autoRetry';
import { loadModel } from '../study/StudyScreen';
import { SwipeCard, type SwipeCardHandle } from '../study/SwipeCard';

interface Fight { dbs: AppDbs; weekId: string; total: number; techniques: Map<string, string>; userCards: Map<string, UserCard> }

export function BossScreen() {
  const insets = useSafeAreaInsets();
  const pad = { paddingBottom: 24 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right };
  const [fight, setFight] = useState<Fight | null>(null);
  const [none, setNone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);
  const [queue, setQueue] = useState<StudyItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [hp, setHp] = useState(0);
  const [knewFirst, setKnewFirst] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const [model, setModel] = useState<CardModel | null>(null);
  const [hints, setHints] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [hookId, setHookId] = useState<string | null>(null);
  const [hit, setHit] = useState(false);
  const shownAt = useRef(0);
  const revealedAt = useRef<number | null>(null);
  const cardRef = useRef<SwipeCardHandle>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const dbs = await getAppDbs();
      installE2eDebug(dbs.user, dbs.content);
      const ur = userRepo(dbs.user);
      const now = new Date();
      const thisWeekStart = isoWeekStart(isoWeekId(now));
      const thisWeekEnd = new Date(thisWeekStart.getFullYear(), thisWeekStart.getMonth(), thisWeekStart.getDate() + 7);
      const opened = openWeeklyBattle(
        { getBattle: ur.getBossBattle, insertBattle: ur.insertBossBattle, updateBattleCards: ur.updateBossBattleCards },
        {
          logs: ur.listAllReviewLog(), userCards: ur.listUserCards(),
          weekBossLogCount: ur.listBossLogsBetween(thisWeekStart.toISOString(), thisWeekEnd.toISOString()).length,
        },
        now,
      );
      if (!alive) return;
      if (!opened) { setNone(true); return; }
      const { battle } = opened;
      const ids = JSON.parse(battle.card_ids_json) as string[];
      const weekStart = isoWeekStart(battle.week_id);
      const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);
      const prog = bossProgress(ids, ur.listBossLogsBetween(weekStart.toISOString(), weekEnd.toISOString()));
      const cr = contentRepo(dbs.content);
      setFight({
        dbs, weekId: battle.week_id, total: ids.length,
        techniques: new Map(cr.listTechniques().map((t) => [t.id, t.name_ko])),
        userCards: new Map(ur.listUserCards().map((u) => [u.card_id, u as unknown as UserCard])),
      });
      setKnewFirst(prog.knewFirst);
      setHp(prog.remaining.length);
      setQueue(initialQueue(prog.remaining));
      let res = battle.result;
      if (!res && prog.remaining.length === 0) { // 연습 도중 나갔던 경우: 본 시도는 모두 끝났으니 마감
        res = bossResult(prog.knewFirst, ids.length);
        ur.updateBossBattle(battle.week_id, 0, res, now.toISOString());
        setHp(0);
      }
      setResult(res);
    })().catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; };
  }, [retry]);

  const item = queue[idx];

  useEffect(() => {
    if (!fight || !item) { setModel(null); return; }
    const m = loadModel(fight.dbs, fight.techniques, item.cardId);
    setModel(m);
    setHints(0); setFlipped(false); setPicked(null);
    setHookId(defaultHookId(m.hooks, fight.userCards.get(item.cardId)?.chosen_hook_id ?? null));
    shownAt.current = Date.now();
    revealedAt.current = null;
  }, [fight, item, idx]);

  const reveal = useCallback(() => {
    if (revealedAt.current === null) revealedAt.current = Date.now();
    setFlipped(true);
  }, []);
  const maxHints = model?.fields.hints.length ?? 0;
  const nextHint = useCallback(() => { if (hints < maxHints) setHints(hints + 1); else reveal(); }, [hints, maxHints, reveal]);
  const pick = useCallback((c: string) => { setPicked(c); reveal(); }, [reveal]);
  const canKnow = !(model?.nuance && picked !== null && !isCorrectChoice(model.nuance, picked));

  const rate = useCallback((knewIn: boolean, ratedAt: number) => {
    if (!fight || !item || !model) return;
    const knew = knewIn && canKnow;
    const ur = userRepo(fight.dbs.user);
    let knewNow = knewFirst;
    if (writesLog(item)) {
      const hintsUsed = Math.min(hints, MAX_HINTS) as 0 | 1 | 2;
      const ms = responseMs(shownAt.current, revealedAt.current, ratedAt);
      const rating = mapRating({ knew, hintsUsed, responseMs: ms, firstSeen: fight.userCards.get(item.cardId)!.state === 'new' });
      const prev = fight.userCards.get(item.cardId)!;
      const { state, log } = applyReview(prev, {
        card_id: item.cardId, hook_id: hookId, layer: model.layer, rating, hints_used: hintsUsed, response_ms: ms, source: 'boss',
      }, { now: () => new Date(ratedAt), uuid: () => uuidV4() });
      const db = fight.dbs.user;
      db.exec('BEGIN');
      try {
        ur.upsertUserCard(toDbUserCard(state, log.reviewed_at));
        ur.appendReviewLog(log as ReviewLog);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); setError(String(e)); return; }
      fight.userCards.set(item.cardId, state);
      if (rating >= 2) knewNow += 1;
    }
    // 본 시도에서 알았거나(→ 쓰러뜨림) 연습이 끝나면 HP 1 감소. 본 시도에서 몰랐으면 연습이 뒤에 붙는다.
    const defeated = item.kind === 'practice' || knew;
    const nextHp = defeated ? hp - 1 : hp;
    let res: string | null = null;
    if (nextHp === 0) {
      res = bossResult(knewNow, fight.total);
      ur.updateBossBattle(fight.weekId, 0, res, new Date(ratedAt).toISOString());
    } else {
      ur.updateBossBattle(fight.weekId, nextHp, null, null);
    }
    setKnewFirst(knewNow);
    setHp(nextHp);
    if (res) setResult(res);
    if (defeated) { setHit(true); setTimeout(() => setHit(false), 350); }
    setQueue((q) => afterRating(q, idx, knew));
    setIdx((i) => i + 1);
  }, [fight, item, model, canKnow, hints, hookId, idx, hp, knewFirst]);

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
  if (!fight) return <View style={[s.root, pad, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  const pct = fight.total ? Math.max(0, hp) / fight.total : 0;
  const header = (
    <View style={s.bossRow}>
      <View testID="boss-monster" style={[s.monster, hit && s.monsterHit, result && s.monsterDown]}>
        <View style={s.eyes}><View style={s.eye} /><View style={s.eye} /></View>
        <View style={s.mouth} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={s.week}>{isoWeekId(new Date()) === fight.weekId ? '이번 주 보스' : '지난 보스'}</Text>
        <View style={s.hpTrack}><View testID="boss-hp-fill" style={[s.hpFill, { width: `${pct * 100}%` }]} /></View>
        <Text testID="boss-hp" style={s.hpText}>HP {hp} / {fight.total}</Text>
        <Text testID="boss-pos" style={s.week}>{Math.min(idx + 1, queue.length)} / {queue.length}</Text>
      </View>
    </View>
  );

  if (!item) {
    const win = result === 'win';
    return (
      <View style={[s.root, pad]} testID="boss-done">
        {header}
        <View style={[s.center, { flex: 1 }]}>
          <Text accessibilityRole="header" style={s.doneTitle}>
            {result ? (win ? '보스를 쓰러뜨렸어요!' : '보스를 물리쳤어요') : '오늘은 여기까지'}
          </Text>
          <Text style={s.doneSub}>
            {result ? `처음에 알았던 카드 ${knewFirst} / ${fight.total}` : `남은 카드 ${hp}장`}
          </Text>
          <Link href="/place" style={s.homeBtn}>기억의 장소로</Link>
        </View>
      </View>
    );
  }

  const hintLabel = hints >= maxHints ? '정답 보기' : hints === 0 ? '힌트 보기' : '힌트 하나 더';
  return (
    <View style={[s.root, pad]}>
      {header}
      {item.kind === 'practice' ? <Text testID="practice-badge" style={s.practice}>연습 · 다시 보기(기록 안 함)</Text> : <View style={{ height: 30 }} />}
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
      <View style={s.rateRow}>
        <Pressable testID="rate-dunno" accessibilityRole="button" accessibilityLabel="몰랐다"
          onPress={() => cardRef.current?.fly(false)} style={[s.rateBtn, s.warm]}>
          <Text style={[s.rateText, { color: colors.warmInk }]}>모르겠어요</Text>
        </Pressable>
        <Pressable testID="rate-know" accessibilityRole="button" accessibilityLabel="알았다" disabled={!canKnow}
          onPress={() => cardRef.current?.fly(true)} style={[s.rateBtn, s.primary, !canKnow && s.disabled]}>
          <Text style={[s.rateText, { color: colors.btnInk }]}>알아요</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 14 },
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
  practice: {
    alignSelf: 'center', marginTop: 10, fontSize: 13, fontWeight: '800', color: colors.warmInk,
    backgroundColor: colors.warmSoft, paddingVertical: 4, paddingHorizontal: 12, borderRadius: radii.pill, overflow: 'hidden',
  },
  deck: { flex: 1, minHeight: 420, marginTop: 12, marginBottom: 18 },
  foot: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 8 },
  chipBtn: { height: 40, paddingHorizontal: 18, borderRadius: radii.pill, backgroundColor: colors.chip, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  ghostBtn: { height: 40, paddingHorizontal: 12, justifyContent: 'center' },
  ghostText: { fontSize: 14, fontWeight: '700', color: colors.mute },
  rateRow: { flexDirection: 'row', gap: 12 },
  rateBtn: { flex: 1, height: 58, borderRadius: radii.button, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 4 },
  warm: { backgroundColor: colors.warmSoft, borderColor: colors.warmEdge },
  primary: { backgroundColor: colors.btnTop, borderColor: colors.btnEdge },
  disabled: { opacity: 0.4 },
  rateText: { fontSize: 17, fontWeight: '800' },
  doneTitle: { fontSize: fonts.title, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  doneSub: { fontSize: fonts.body, color: colors.mute },
  homeBtn: {
    backgroundColor: colors.surf, color: colors.accentInk, fontSize: 17, fontWeight: '800',
    paddingVertical: 14, paddingHorizontal: 28, borderRadius: radii.button, overflow: 'hidden',
  },
});
