// 기억의 장소: 구역 = 덱, 아이템 = note, 성장 단계 = 뜻 카드 상자(stage.ts). 렌더러는 PalaceRenderer 로 교체 가능.
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text, withFont } from '../../ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contentRepo, type Deck, type Hook } from '../../db/content';
import { installE2eDebug } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo } from '../../db/user';
import { isDueOn } from '../../engine';
import { defaultHookId, type WordFields } from '../../subjects/english/templates';
import { boxColors, colors, fonts, radii } from '../../theme';
import { LoadError } from '../LoadError';
import { useLoadFailure } from '../../db/autoRetry';
import { firstEvalByNote, GROVE, pageCount, pageSlice, searchNotes, splitViews, type ViewKey } from './forest';
import { IsoPalace } from './IsoPalace';
import type { PalaceItem, PalaceRenderer } from './PalaceRenderer';
import { noteBox, STAGE_KO, stageLabel, type Box } from './stage';

interface NoteInfo { item: PalaceItem; word: string; meaning: string; pos: string; easy: boolean; noteId: string; zone: number }
interface Zone { deck: Deck; notes: NoteInfo[] }
/** wins = 보스전 결과가 승리인 주의 수(깃발 줄, B-7). */
interface Loaded { zones: Zone[]; firstAt: Map<string, string>; wins: number }

function load(dbs: AppDbs): Loaded {
  const cr = contentRepo(dbs.content);
  const ur = userRepo(dbs.user);
  const byCard = new Map(ur.listUserCards().map((u) => [u.card_id, u]));
  const nowMs = Date.now();
  const zones = cr.listDecks('en').map((deck, zone) => ({
    deck,
    notes: cr.listNotesByDeck(deck.id).map((n): NoteInfo => {
      const f = JSON.parse(n.fields_json) as WordFields;
      const mu = byCard.get(`${n.id}:meaning_recall`);
      return {
        item: { noteId: n.id, word: f.word, box: noteBox(n.id, byCard), due: !!mu?.due && isDueOn(mu.due, nowMs) },
        noteId: n.id, word: f.word, meaning: f.meanings.join(', '), pos: f.pos, easy: mu?.state === 'easy_pool', zone,
      };
    }),
  })).filter((z) => z.notes.length > 0);
  return { zones, firstAt: firstEvalByNote(ur.listFirstEvalByCard()), wins: ur.listBossBattles().filter((b) => b.result === 'win').length };
}

type Views = ReturnType<typeof splitViews<NoteInfo>>;

/** 깃발 줄에 그리는 깃발 최대 수(넘으면 "+N"). */
const FLAGS_MAX = 10;

/** 이긴 주 하나 = 작은 깃발 하나(View 로 그린 단순 깃발). */
function Flag() {
  return (
    <View testID="palace-flag" style={s.flag}>
      <View style={s.flagPole} />
      <View style={s.flagCloth} />
    </View>
  );
}

/** 그 단어가 든 보기·구역·묶음: 내 나무에 있으면 내 나무, 이미 아는 단어면 그 보기, 아니면 전체. */
function locate(zones: readonly Zone[], views: Views, noteId: string): { view: ViewKey; zone: number; page: number } | null {
  const at = (list: readonly NoteInfo[]) => list.findIndex((n) => n.noteId === noteId);
  let i = at(views.mine);
  if (i >= 0) return { view: 'mine', zone: 0, page: Math.floor(i / GROVE) };
  i = at(views.known);
  if (i >= 0) return { view: 'known', zone: 0, page: Math.floor(i / GROVE) };
  const zi = zones.findIndex((z) => at(z.notes) >= 0);
  if (zi < 0) return null;
  return { view: 'all', zone: zi, page: Math.floor(at(zones[zi].notes) / GROVE) };
}

export function PalaceScreen({ Renderer = IsoPalace }: { Renderer?: PalaceRenderer }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewKey>('mine');
  const [zoneIdx, setZoneIdx] = useState(0);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [query, setQuery] = useState('');
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const focused = useRef(false);
  const dbsRef = useRef<AppDbs | null>(null);
  const techRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    let alive = true;
    getAppDbs().then((dbs) => {
      installE2eDebug(dbs.user, dbs.content);
      if (!alive) return;
      dbsRef.current = dbs;
      techRef.current = new Map(contentRepo(dbs.content).listTechniques().map((t) => [t.id, t.name_ko]));
      const d = load(dbs);
      setData(d);
      // 학습 완료 화면에서 넘어온 단어(focus): 그 단어가 든 보기·묶음을 열고 그 나무를 고른 상태로(한 번만)
      if (focus && !focused.current) {
        focused.current = true;
        const loc = locate(d.zones, splitViews(d.zones.flatMap((z) => z.notes), d.firstAt), focus);
        if (loc) {
          setView(loc.view); setZoneIdx(loc.zone); setPage(loc.page);
          setPicked(focus);
        }
      }
    }).catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; };
  }, [retry]);

  const zones = data?.zones;
  const flat = useMemo(() => zones?.flatMap((z) => z.notes) ?? [], [zones]);
  const views = useMemo(() => splitViews(flat, data?.firstAt ?? new Map()), [flat, data]);
  const list: readonly NoteInfo[] = view === 'all' ? zones?.[zoneIdx]?.notes ?? [] : views[view];
  const counts = useMemo(() => {
    const c = [0, 0, 0, 0];
    list.forEach((n) => c[n.item.box - 1]++);
    return c;
  }, [list]);
  const pages = pageCount(list.length);
  const pg = Math.min(page, Math.max(pages - 1, 0));
  const pageNotes = pageSlice(list, pg);
  const dueCount = list.filter((n) => n.item.due).length;
  const sel = picked ? flat.find((n) => n.noteId === picked) ?? null : null;
  const hasEval = !!picked && !!data?.firstAt.has(picked);
  const results = useMemo(() => searchNotes(flat, query), [flat, query]);

  // 단어 창을 열 때(고른 단어가 바뀔 때) 그 단어의 고리만 읽는다
  useEffect(() => {
    const dbs = dbsRef.current;
    if (!picked || !dbs) { setHooks([]); setChosen(null); return; }
    setHooks(contentRepo(dbs.content).listActiveHooksByNote(picked));
    setChosen(userRepo(dbs.user).getUserCard(`${picked}:meaning_recall`)?.chosen_hook_id ?? null);
  }, [picked]);

  const close = () => { setPicked(null); setRevealed(false); };
  useEffect(() => {
    if (!sel) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setPicked(null); setRevealed(false); return true; });
    return () => sub.remove();
  }, [!!sel]);

  const changeView = (v: ViewKey) => { setView(v); setPage(0); close(); };
  const goPage = (p: number) => { setPage(p); close(); };
  const pickResult = (n: NoteInfo) => {
    Keyboard.dismiss();
    const loc = zones ? locate(zones, views, n.noteId) : null;
    if (!loc) return;
    setQuery('');
    setView(loc.view); setZoneIdx(loc.zone); setPage(loc.page);
    setPicked(n.noteId); setRevealed(false);
  };
  const chooseHook = (hookId: string) => {
    const dbs = dbsRef.current;
    if (!picked || !dbs) return;
    userRepo(dbs.user).setChosenHookForNote(picked, hookId);
    setChosen(hookId);
  };

  if (error) return <View style={s.root}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (!zones) return <View style={[s.root, s.center]}><ActivityIndicator color={colors.accent} /></View>;
  if (zones.length === 0) return <View style={[s.root, s.center]}><Text style={s.sub}>아직 심을 단어가 없어요</Text></View>;

  const showHookId = defaultHookId(hooks, chosen);
  const shownHook = hooks.find((h) => h.id === showHookId);
  const viewPills: { key: ViewKey; label: string }[] = [
    { key: 'mine', label: '내 나무' },
    ...(views.known.length > 0 ? [{ key: 'known' as const, label: '이미 아는 단어' }] : []),
    { key: 'all', label: '전체' },
  ];

  return (
    <View style={s.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.scroll, { paddingBottom: 220 + insets.bottom, paddingLeft: 12 + insets.left, paddingRight: 12 + insets.right }]}>
        <Text style={s.title}>궁전 정원</Text>
        <Text style={s.sub}>
          {dueCount ? `반짝이는 나무 ${dueCount}그루가 기다려요` : '오늘 정원 돌보기 끝'}
        </Text>
        <Link href="/boss" style={withFont(s.bossLink)} testID="boss-link">이번 주 보스전<Ionicons name="chevron-forward" size={14} color={colors.warmInk} /></Link>
        <TextInput
          testID="palace-search" value={query} onChangeText={setQuery} placeholder="단어나 뜻으로 찾기" placeholderTextColor={colors.mute}
          autoCapitalize="none" autoCorrect={false} style={withFont(s.search)}
        />
        {results.length > 0 ? (
          <View testID="palace-search-results" style={s.results}>
            {results.map((n) => {
              const tag = data!.firstAt.has(n.noteId) ? null : n.easy ? '이미 아는 단어' : '아직 안 배운 단어';
              return (
                <Pressable key={n.noteId} testID={`palace-search-item-${n.noteId}`} accessibilityRole="button" onPress={() => pickResult(n)} style={s.resultRow}>
                  <Text style={s.resultWord}>{n.word}</Text>
                  {tag ? <Text style={s.resultTag}>{tag}</Text> : null}
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <View style={s.pills}>
          {viewPills.map((p) => (
            <Pressable key={p.key} testID={`palace-view-${p.key}`} accessibilityRole="button" accessibilityState={{ selected: view === p.key }}
              onPress={() => changeView(p.key)} style={[s.zone, view === p.key && s.zoneOn]}>
              <Text style={[s.zoneText, view === p.key && s.zoneTextOn]}>{p.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text testID="palace-counts" style={s.summary}>
          {[`내 나무 ${views.mine.length}`, ...(views.known.length > 0 ? [`이미 아는 단어 ${views.known.length}`] : []), `전체 ${flat.length}`].join(' · ')}
        </Text>
        <View testID="palace-flags" style={s.flags}>
          <Text testID="palace-wins" style={s.flagsText}>이긴 주 {data!.wins}개</Text>
          {Array.from({ length: Math.min(data!.wins, FLAGS_MAX) }, (_, i) => <Flag key={i} />)}
          {data!.wins > FLAGS_MAX ? <Text testID="palace-flags-more" style={s.flagsText}>+{data!.wins - FLAGS_MAX}</Text> : null}
        </View>
        {view === 'all' && zones.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.zones}>
            {zones.map((z, i) => (
              <Pressable key={z.deck.id} testID={`zone-${z.deck.id}`} accessibilityRole="button" onPress={() => { setZoneIdx(i); setPage(0); close(); }}
                style={[s.zone, i === zoneIdx && s.zoneOn]}>
                <Text style={[s.zoneText, i === zoneIdx && s.zoneTextOn]}>{z.deck.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        {view === 'mine' && list.length === 0 ? (
          <View testID="palace-empty" style={s.empty}>
            <Text style={s.emptyTitle}>아직 심은 나무가 없어요</Text>
            <Text style={s.emptySub}>학습을 시작하면 여기에 자라요</Text>
            <Pressable testID="palace-empty-start" accessibilityRole="button" onPress={() => router.push('/study')} style={s.emptyBtn}>
              <Text style={s.emptyBtnText}>학습 시작</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Text testID="palace-summary" style={s.summary}>
              {STAGE_KO.map((k, i) => `${k} ${counts[i]}`).join(' · ')}
            </Text>
            <Pressable testID="palace-stage" accessible={false} onPress={close} style={s.stage}>
              <Renderer
                items={pageNotes.map((n) => n.item)}
                selectedId={picked}
                onPick={(id) => { setPicked(id); setRevealed(false); }}
                width={Math.min(width, width >= 768 ? 920 : 520) - 24}
              />
            </Pressable>
            {pages > 1 ? (
              <View style={s.pager}>
                <Pressable testID="palace-prev" accessibilityRole="button" accessibilityState={{ disabled: pg === 0 }} disabled={pg === 0}
                  onPress={() => goPage(pg - 1)} style={[s.pageBtn, pg === 0 && s.pageBtnOff]}>
                  <Ionicons name="chevron-back" size={14} color={colors.ink} />
                  <Text style={s.zoneText}>이전</Text>
                </Pressable>
                <Text testID="palace-page" style={s.pageText}>{`${pg + 1} / ${pages}`}</Text>
                <Pressable testID="palace-next" accessibilityRole="button" accessibilityState={{ disabled: pg >= pages - 1 }} disabled={pg >= pages - 1}
                  onPress={() => goPage(pg + 1)} style={[s.pageBtn, pg >= pages - 1 && s.pageBtnOff]}>
                  <Text style={s.zoneText}>다음</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.ink} />
                </Pressable>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
      {sel ? (
        <View style={[s.sheet, { paddingBottom: 28 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]} testID="palace-sheet">
          <Pressable testID="palace-sheet-close" accessibilityRole="button" accessibilityLabel="닫기" onPress={close} style={[s.close, { right: 8 + insets.right }]}>
            <Ionicons name="close" size={28} color={colors.mute} />
          </Pressable>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            <View style={[s.tags, { paddingRight: 44 }]}>
              <View style={s.tag}>
                <View style={[s.sw, { backgroundColor: boxColors[sel.item.box - 1].tones[0] }]} />
                <Text style={s.tagText}>{stageLabel(sel.item.box as Box)} · {sel.item.box}번 상자</Text>
              </View>
              {sel.item.due ? <View style={[s.tag, { backgroundColor: colors.accentSoft }]}><Text style={[s.tagText, { color: colors.accentInk }]}>오늘 볼 단어</Text></View> : null}
            </View>
            <Text style={s.word}>{sel.item.word}</Text>
            {!revealed ? (
              <Pressable testID="palace-reveal" accessibilityRole="button" onPress={() => setRevealed(true)} style={s.ask}>
                <Text style={s.askText}>무슨 뜻일까요? 눌러서 확인</Text>
              </Pressable>
            ) : (
              <View style={{ gap: 8 }}>
                <Text style={s.mean}><Text style={s.pos}>{sel.pos}  </Text>{sel.meaning}</Text>
                {hasEval ? (
                  <>
                    <Text style={s.hookK}>암기 고리  마음에 드는 고리를 고르세요</Text>
                    {hooks.map((h) => {
                      const on = h.id === showHookId;
                      return (
                        <Pressable key={h.id} testID={`palace-hook-${h.id}`} accessibilityRole="radio" accessibilityState={{ checked: on }}
                          onPress={() => chooseHook(h.id)} style={[s.hookRow, on && s.hookRowOn]}>
                          <Text style={s.hookTech}>{techRef.current.get(h.technique_id) ?? h.technique_id}{on ? ' · 내 고리' : ''}</Text>
                          <Text style={s.hookText}>{h.text}</Text>
                        </Pressable>
                      );
                    })}
                  </>
                ) : (
                  <>
                    {shownHook ? <Text style={s.hook}>암기 고리  {shownHook.text}</Text> : null}
                    <Text style={s.hookK}>학습을 시작하면 고리를 고를 수 있어요</Text>
                  </>
                )}
              </View>
            )}
            {sel.item.due ? (
              <Pressable testID="palace-study-today" accessibilityRole="button" onPress={() => router.push('/study')} style={s.cta}>
                <Text style={s.ctaText}>오늘 학습 시작</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  scroll: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 220 },
  title: { fontSize: fonts.title, fontWeight: '800', color: colors.ink, paddingHorizontal: 8 },
  sub: { fontSize: fonts.sub, color: colors.mute, paddingHorizontal: 8, marginTop: 2 },
  bossLink: {
    alignSelf: 'flex-start', marginTop: 10, marginHorizontal: 8, backgroundColor: colors.warmSoft, color: colors.warmInk,
    fontSize: 14, fontWeight: '800', paddingVertical: 8, paddingHorizontal: 14, borderRadius: radii.pill, overflow: 'hidden',
  },
  search: {
    marginTop: 12, marginHorizontal: 8, backgroundColor: colors.surf, borderRadius: radii.button, borderWidth: 1, borderColor: colors.line,
    paddingVertical: 10, paddingHorizontal: 14, fontSize: 15, color: colors.ink,
  },
  results: { marginHorizontal: 8, marginTop: 6, backgroundColor: colors.surf, borderRadius: 16, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  resultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderColor: colors.line },
  resultWord: { fontSize: 16, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  resultTag: { fontSize: 12, fontWeight: '700', color: colors.mute },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 8, paddingTop: 12, paddingBottom: 6 },
  zones: { gap: 8, paddingHorizontal: 8, paddingVertical: 14 },
  zone: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: radii.pill, backgroundColor: colors.surf },
  zoneOn: { backgroundColor: colors.ink },
  zoneText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  zoneTextOn: { color: colors.bg },
  summary: { fontSize: 13, fontWeight: '700', color: colors.mute, paddingHorizontal: 8, marginBottom: 6 },
  flags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 6, paddingHorizontal: 8, marginBottom: 8 },
  flagsText: { fontSize: 13, fontWeight: '700', color: colors.mute },
  flag: { width: 12, height: 18 },
  flagPole: { position: 'absolute', left: 0, top: 0, width: 2, height: 18, borderRadius: 1, backgroundColor: colors.ink },
  flagCloth: { position: 'absolute', left: 2, top: 1, width: 10, height: 7, borderTopRightRadius: 2, borderBottomRightRadius: 2, backgroundColor: '#E8745A' },
  stage: { backgroundColor: '#E7F2E3', borderRadius: 24, paddingVertical: 14, paddingHorizontal: 4, overflow: 'hidden' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingTop: 12 },
  pageBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8, paddingHorizontal: 14, borderRadius: radii.pill, backgroundColor: colors.surf },
  pageBtnOff: { opacity: 0.4 },
  pageText: { fontSize: 14, fontWeight: '800', color: colors.ink, minWidth: 64, textAlign: 'center' },
  empty: { backgroundColor: '#E7F2E3', borderRadius: 24, paddingVertical: 36, paddingHorizontal: 16, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  emptySub: { fontSize: 14, color: colors.mute },
  emptyBtn: { marginTop: 12, backgroundColor: colors.accent, borderRadius: radii.button, paddingVertical: 12, paddingHorizontal: 28 },
  emptyBtnText: { fontSize: 15, fontWeight: '800', color: colors.btnInk },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '72%', backgroundColor: colors.surf, padding: 20, paddingBottom: 28,
    borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: colors.line,
  },
  close: { position: 'absolute', top: 8, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  tags: { flexDirection: 'row', gap: 8 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.chip, paddingVertical: 5, paddingHorizontal: 10, borderRadius: radii.pill },
  sw: { width: 10, height: 10, borderRadius: 5 },
  tagText: { fontSize: 12, fontWeight: '800', color: colors.ink },
  word: { fontSize: 28, fontWeight: '800', color: colors.ink },
  ask: { backgroundColor: colors.chip, borderRadius: radii.button, paddingVertical: 12, alignItems: 'center' },
  askText: { fontSize: 14, fontWeight: '700', color: colors.mute },
  mean: { fontSize: 18, fontWeight: '700', color: colors.ink },
  pos: { fontSize: 13, color: colors.mute },
  hook: { fontSize: 14, color: colors.accentInk, backgroundColor: colors.accentSoft, padding: 10, borderRadius: 14, overflow: 'hidden' },
  hookK: { fontSize: 13, fontWeight: '700', color: colors.mute },
  hookRow: { backgroundColor: colors.chip, borderRadius: 14, padding: 10, gap: 2, borderWidth: 1, borderColor: 'transparent' },
  hookRowOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  hookTech: { fontSize: 12, fontWeight: '800', color: colors.accentInk },
  hookText: { fontSize: 14, color: colors.ink },
  cta: { backgroundColor: colors.accent, borderRadius: radii.button, paddingVertical: 12, alignItems: 'center' },
  ctaText: { fontSize: 15, fontWeight: '800', color: colors.btnInk },
});
