// 기억의 장소: 구역 = 덱, 아이템 = note, 성장 단계 = 뜻 카드 상자(stage.ts). 렌더러는 PalaceRenderer 로 교체 가능.
import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contentRepo, type Deck, type Hook } from '../../db/content';
import { installE2eDebug } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo } from '../../db/user';
import { isDueOn } from '../../engine';
import type { WordFields } from '../../subjects/english/templates';
import { boxColors, colors, fonts, radii } from '../../theme';
import { LoadError } from '../LoadError';
import { useLoadFailure } from '../../db/autoRetry';
import { IsoPalace } from './IsoPalace';
import type { PalaceItem, PalaceRenderer } from './PalaceRenderer';
import { noteBox, STAGE_KO, stageLabel, type Box } from './stage';

interface NoteInfo { item: PalaceItem; meaning: string; pos: string; hook: string | null }
const GROVE = 40; // 한 번에 보이는 나무(구역 안 숲 하나)
interface Zone { deck: Deck; notes: NoteInfo[] }

function load(dbs: AppDbs): Zone[] {
  const cr = contentRepo(dbs.content);
  const ur = userRepo(dbs.user);
  const byCard = new Map(ur.listUserCards().map((u) => [u.card_id, u]));
  const nowMs = Date.now();
  return cr.listDecks('en').map((deck) => ({
    deck,
    notes: cr.listNotesByDeck(deck.id).map((n) => {
      const f = JSON.parse(n.fields_json) as WordFields;
      const mu = byCard.get(`${n.id}:meaning_recall`);
      const hooks: Hook[] = cr.listActiveHooksByNote(n.id);
      const chosen = hooks.find((h) => h.id === mu?.chosen_hook_id) ?? hooks[0];
      return {
        item: { noteId: n.id, word: f.word, box: noteBox(n.id, byCard), due: !!mu?.due && isDueOn(mu.due, nowMs) },
        meaning: f.meanings.join(', '), pos: f.pos, hook: chosen?.text ?? null,
      };
    }),
  })).filter((z) => z.notes.length > 0);
}

export function PalaceScreen({ Renderer = IsoPalace }: { Renderer?: PalaceRenderer }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoneIdx, setZoneIdx] = useState(0);
  const [grove, setGrove] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const focused = useRef(false);

  useEffect(() => {
    let alive = true;
    getAppDbs().then((dbs) => {
      installE2eDebug(dbs.user, dbs.content);
      if (!alive) return;
      const z = load(dbs);
      setZones(z);
      // 학습 완료 화면에서 넘어온 단어(focus): 그 단어가 든 구역·묶음을 열고 그 나무를 고른 상태로(한 번만)
      if (focus && !focused.current) {
        focused.current = true;
        const zi = z.findIndex((zone) => zone.notes.some((n) => n.item.noteId === focus));
        if (zi >= 0) {
          setZoneIdx(zi);
          setGrove(Math.floor(z[zi].notes.findIndex((n) => n.item.noteId === focus) / GROVE));
          setPicked(focus);
        }
      }
    }).catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; };
  }, [retry]);

  const zone = zones?.[zoneIdx];
  const counts = useMemo(() => {
    const c = [0, 0, 0, 0];
    zone?.notes.forEach((n) => c[n.item.box - 1]++);
    return c;
  }, [zone]);
  const groveCount = Math.ceil((zone?.notes.length ?? 0) / GROVE);
  const groveNotes = zone?.notes.slice(grove * GROVE, (grove + 1) * GROVE) ?? [];
  const dueCount = zone?.notes.filter((n) => n.item.due).length ?? 0;
  const sel = zone?.notes.find((n) => n.item.noteId === picked) ?? null;

  if (error) return <View style={s.root}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (!zones) return <View style={[s.root, s.center]}><ActivityIndicator color={colors.accent} /></View>;
  if (!zone) return <View style={[s.root, s.center]}><Text style={s.sub}>아직 심을 단어가 없어요</Text></View>;

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 220 + insets.bottom, paddingLeft: 12 + insets.left, paddingRight: 12 + insets.right }]}>
        <Text style={s.title}>영어 숲</Text>
        <Text style={s.sub}>
          {dueCount ? `반짝이는 나무 ${dueCount}그루가 기다려요` : '오늘 숲 돌보기 끝'}
        </Text>
        <Link href="/boss" style={s.bossLink} testID="boss-link">이번 주 보스전 ›</Link>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.zones}>
          {zones.map((z, i) => (
            <Pressable key={z.deck.id} testID={`zone-${z.deck.id}`} accessibilityRole="button" onPress={() => { setZoneIdx(i); setGrove(0); setPicked(null); setRevealed(false); }}
              style={[s.zone, i === zoneIdx && s.zoneOn]}>
              <Text style={[s.zoneText, i === zoneIdx && s.zoneTextOn]}>{z.deck.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Text testID="palace-summary" style={s.summary}>
          {STAGE_KO.map((k, i) => `${k} ${counts[i]}`).join(' · ')}
        </Text>
        {groveCount > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.zones}>
            {Array.from({ length: groveCount }, (_, g) => (
              <Pressable key={g} testID={`grove-${g}`} accessibilityRole="button" onPress={() => { setGrove(g); setPicked(null); setRevealed(false); }}
                style={[s.zone, g === grove && s.zoneOn]}>
                <Text style={[s.zoneText, g === grove && s.zoneTextOn]}>{`${g * GROVE + 1}–${Math.min((g + 1) * GROVE, zone.notes.length)}`}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <View style={s.stage}>
          <Renderer
            items={groveNotes.map((n) => n.item)}
            selectedId={picked}
            onPick={(id) => { setPicked(id); setRevealed(false); }}
            width={Math.min(width, width >= 768 ? 920 : 520) - 24}
          />
        </View>
      </ScrollView>
      {sel ? (
        <View style={[s.sheet, { paddingBottom: 28 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]} testID="palace-sheet">
          <View style={s.tags}>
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
              {sel.hook ? <Text style={s.hook}>암기 고리  {sel.hook}</Text> : null}
            </View>
          )}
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
  zones: { gap: 8, paddingHorizontal: 8, paddingVertical: 14 },
  zone: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: radii.pill, backgroundColor: colors.surf },
  zoneOn: { backgroundColor: colors.ink },
  zoneText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  zoneTextOn: { color: colors.bg },
  summary: { fontSize: 13, fontWeight: '700', color: colors.mute, paddingHorizontal: 8, marginBottom: 6 },
  stage: { backgroundColor: '#E7F2E3', borderRadius: 24, paddingVertical: 14, paddingHorizontal: 4, overflow: 'hidden' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.surf, padding: 20, paddingBottom: 28, gap: 10,
    borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: colors.line,
  },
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
});
