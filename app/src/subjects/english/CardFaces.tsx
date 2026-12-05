// 영어 템플릿 3종의 앞·뒷면 렌더러. 데이터는 templates.ts 의 순수 함수가 만든다.
import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../ui/Text';
import { audioFor, play } from '../../audio/player';
import type { AudioKind } from '../../content/audioMap';
import type { Hook } from '../../db/content';
import { colors, radii } from '../../theme';
import { BLANK, clozeBlank, clueLabel, isClozeCorrect, isCorrectChoice, type ClozePrompt, type NuanceChoice, type Template, type WordFields } from './templates';

export interface HookView extends Hook { techniqueName: string }

export interface CardModel {
  cardId: string;
  noteId: string;
  template: Template;
  layer: 'meaning' | 'example' | 'nuance';
  fields: WordFields;
  hooks: HookView[];
  freqStar: number;
  cloze: ClozePrompt | null;
  /** 빈칸 카드의 보기 4개(표제어 포함). 빈칸 카드가 아니면 null. */
  clozeChoices: string[] | null;
  nuance: NuanceChoice | null;
}

const PROMPT: Record<Template, string> = {
  meaning_recall: '뜻을 떠올려 보세요',
  example_cloze: '빈칸에 들어갈 단어는?',
  nuance_choice: '문장에 맞는 단어를 고르세요',
};

/** 빈칸 문장을 조각으로: 빈칸 자리에 fill(있으면 굵게) 또는 밑줄 칸. */
function BlankSentence({ text, fills, style }: { text: string; fills?: string[]; style?: object }) {
  const parts = text.split(BLANK);
  return (
    <Text style={[s.sentence, style]}>
      {parts.map((p, i) => (
        <Text key={i}>
          {p}
          {i < parts.length - 1 ? (
            fills ? <Text style={s.fill}>{fills[i] ?? BLANK}</Text> : <Text style={s.blank}>{'   '}</Text>
          ) : null}
        </Text>
      ))}
    </Text>
  );
}

/** 음성 클립이 있을 때만 보이는 작은 스피커 버튼. */
export function Speak({ noteId, kind, label }: { noteId: string; kind: AudioKind; label: string }) {
  const src = audioFor(noteId, kind);
  if (src === undefined) return null;
  return (
    <Pressable testID={`speak-${kind}`} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      onPress={() => play(src)} style={s.speak}>
      <Ionicons name="volume-medium" size={16} color={colors.accentInk} />
    </Pressable>
  );
}

const HINT_LABEL: Record<WordFields['hints'][number]['kind'], string> = {
  blank: '빈칸', synonyms: '유의어', antonyms: '반의어',
};

/** 복습 면(F-3)의 덮인 칸이 열렸는지. */
export interface Covers { scene: boolean; hint1: boolean }
export type CoverKey = keyof Covers;

/** 소개 면: 처음 보는 뜻 카드를 평가 없이 보여 준다(F-1). 원본 장면·실마리(뜻이 비쳐도 되는 면). */
export function IntroFace({ m, hookId }: { m: CardModel; hookId: string | null }) {
  const f = m.fields;
  const scene = f.intro_scene ?? f.scene;
  const hint1 = f.intro_hint1 || f.hint1;
  const hook = m.hooks.find((h) => h.id === hookId) ?? m.hooks[0];
  return (
    <ScrollView testID="intro-card" style={s.introCard} contentContainerStyle={s.introBody}>
      <Text style={s.prompt}>새 단어</Text>
      {scene ? (
        <View testID="intro-scene" style={s.scene}>
          <Text style={s.sceneText}>{scene}</Text>
        </View>
      ) : null}
      <View style={s.wordBlock}>
        <View style={s.wordRow}>
          <Text testID="card-word" style={s.word}>{f.word}</Text>
          <Speak noteId={m.noteId} kind="word" label="단어 듣기" />
        </View>
        {f.ipa ? <Text testID="intro-ipa" style={s.ipa}>{`/${f.ipa}/`}</Text> : null}
        <Text style={s.posChip}>{f.pos}</Text>
      </View>
      <Text testID="intro-meaning" style={s.introMeaning}>{f.meanings.join(', ')}</Text>
      {hook ? (
        <View testID="intro-hook" style={s.hook}>
          <Text style={s.hookTech}>{hook.techniqueName}</Text>
          <Text style={s.hookText}>{hook.text}</Text>
        </View>
      ) : null}
      {hint1 && (!hook || hook.id === m.hooks[0].id) ? <Text style={s.hint1}>{clueLabel(m.hooks)} · {hint1}</Text> : null}
    </ScrollView>
  );
}

/** 눌러 고르는 보기(유의어 카드·빈칸 카드 공용). 고르면 잠기고 정답은 초록, 틀린 선택은 빨강. */
function Choices({ choices, picked, onPick, isRight }: {
  choices: string[]; picked: string | null; onPick: (c: string) => void; isRight: (c: string) => boolean;
}) {
  return (
    <View style={s.choices}>
      {choices.map((c) => {
        const chosen = picked === c;
        const ok = picked !== null && isRight(c);
        return (
          <Pressable
            key={c} testID="choice-option" accessibilityRole="button" disabled={picked !== null}
            onPress={() => onPick(c)}
            style={[s.choice, ok && s.choiceOk, chosen && !ok && s.choiceBad]}
          >
            <Text style={s.choiceText}>{c}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function FrontFace({
  m, hints, picked, onPick, hookId, reviewFace = false, covers, onCover,
}: {
  m: CardModel; hints: number; picked: string | null; onPick: (c: string) => void; hookId: string | null;
  /** 복습 면(F-3): 장면·실마리를 덮어 두고 누르면 연다. 보스전은 끈다(F-10). */
  reviewFace?: boolean; covers?: Covers; onCover?: (k: CoverKey) => void;
}) {
  const f = m.fields;
  const rv = reviewFace && m.template === 'meaning_recall';
  const hint1Shown = m.template === 'meaning_recall' && (!m.hooks.length || m.hooks[0].id === hookId) && !!f.hint1;
  return (
    <View style={s.frontBody}>
      <Text style={s.prompt}>{PROMPT[m.template]}</Text>
      {!rv && m.template === 'meaning_recall' && f.scene ? (
        <View testID="card-scene" style={s.scene}>
          <Text numberOfLines={3} style={s.sceneText}>{f.scene}</Text>
        </View>
      ) : null}
      {m.template === 'meaning_recall' ? (
        <View style={s.wordBlock}>
          <View style={s.wordRow}>
            <Text testID="card-word" style={s.word}>{f.word}</Text>
            <Speak noteId={m.noteId} kind="word" label="단어 듣기" />
          </View>
          <Text style={s.posChip}>{f.pos}</Text>
        </View>
      ) : null}
      {rv ? (
        <View style={s.covers}>
          {f.scene ? (covers?.scene ? (
            <View testID="card-scene" style={s.scene}>
              <Text numberOfLines={3} style={s.sceneText}>{f.scene}</Text>
            </View>
          ) : (
            <Pressable testID="cover-scene" accessibilityRole="button" onPress={() => onCover?.('scene')} style={s.cover}>
              <Text style={s.coverText}>장면 보기</Text>
            </Pressable>
          )) : null}
          {hint1Shown ? (covers?.hint1 ? (
            <Text testID="hint1" style={s.hint1}>{clueLabel(m.hooks)} · {f.hint1}</Text>
          ) : (
            <Pressable testID="cover-hint1" accessibilityRole="button" onPress={() => onCover?.('hint1')} style={s.cover}>
              <Text style={s.coverText}>실마리 보기</Text>
            </Pressable>
          )) : null}
        </View>
      ) : null}
      {m.template === 'example_cloze' && m.cloze ? (
        <View style={s.center}>
          <BlankSentence text={m.cloze.text} />
          <Text style={s.ko}>{m.cloze.ko}</Text>
          {m.clozeChoices ? <Choices choices={m.clozeChoices} picked={picked} onPick={onPick} isRight={(c) => isClozeCorrect(f, c)} /> : null}
        </View>
      ) : null}
      {m.template === 'nuance_choice' && m.nuance ? (
        <View style={s.center}>
          <BlankSentence text={m.nuance.text} />
          <Text style={s.ko}>{m.nuance.ko}</Text>
          <Choices choices={m.nuance.choices} picked={picked} onPick={onPick} isRight={(c) => isCorrectChoice(m.nuance!, c)} />
        </View>
      ) : null}
      <View style={s.hints}>
        {!rv && hint1Shown ? (
          <Text testID="hint1" style={s.hint1}>{clueLabel(m.hooks)} · {f.hint1}</Text>
        ) : null}
        {f.hints.slice(0, hints).map((h, i) => (
          <View key={i} testID={`hint${i + 2}`} style={s.hintRow}>
            <Text style={s.hintKind}>{HINT_LABEL[h.kind]}</Text>
            <Text style={s.hintText}>{h.kind === 'blank' ? `“${h.text}”` : h.text}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** 어근 고리 아래: 어근마다 "part(부분)" + 같은 어근 단어 칩. */
function RootsBlock({ roots }: { roots: NonNullable<WordFields['roots']> }) {
  return (
    <View testID="roots-block" style={s.roots}>
      <Text style={s.rootsK}>같은 어근</Text>
      {roots.map((r) => (
        <View key={r.root} style={s.rootRow}>
          <Text style={s.rootHead}>{r.root}({r.gloss})</Text>
          <View style={s.rootChips}>
            {r.words.map((w) => (
              <Text key={w.word} style={s.rootChip}>
                <Text style={s.rootWord}>{w.word}</Text> {w.meaning}
              </Text>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export function BackFace({
  m, picked, hookId, onHook,
}: { m: CardModel; picked: string | null; hookId: string | null; onHook: (id: string) => void }) {
  const f = m.fields;
  const right = picked === null ? null
    : m.nuance ? isCorrectChoice(m.nuance, picked)
    : m.clozeChoices ? isClozeCorrect(f, picked) : null;
  // 자리 순서는 카드를 열 때 고른 고리 기준으로 한 번만 정한다(펼친 뒤 다른 고리를 골라도 안 바뀐다).
  const openedWith = useRef(hookId);
  const [expanded, setExpanded] = useState(false);
  const [derivedOpen, setDerivedOpen] = useState(false);
  const first = m.hooks.find((h) => h.id === openedWith.current) ?? m.hooks[0];
  const rest = m.hooks.filter((h) => h !== first);
  const current = m.hooks.find((h) => h.id === hookId) ?? first;
  const shown = first ? (expanded ? [first, ...rest] : [current]) : [];
  return (
    <ScrollView style={s.backScroll} contentContainerStyle={s.backBody}>
      {right !== null ? (
        <Text testID="choice-result" style={[s.result, right ? s.resultOk : s.resultBad]}>
          {right ? '맞았어요' : `아쉬워요 — 정답은 ${f.word}`}
        </Text>
      ) : null}
      <View style={s.headRow}>
        <Text style={s.backHead}>{f.word}</Text>
        {f.ipa ? <Text testID="card-ipa" style={s.ipa}>{`/${f.ipa}/`}</Text> : null}
      </View>
      <View style={s.meanRow}>
        <Text style={s.posChip}>{f.pos}</Text>
        {m.freqStar > 0 ? (
          <Text testID="card-stars" accessibilityLabel={`수능 빈출도 별 ${m.freqStar}개`} style={s.stars}>{`수능 ${'★'.repeat(m.freqStar)}`}</Text>
        ) : null}
        <Text testID="card-meaning" style={s.mean}>{f.meanings.join(', ')}</Text>
      </View>
      <Text style={s.hookK}>암기 고리 · 마음에 드는 고리를 고르세요</Text>
      {shown.map((h) => {
        const on = h.id === hookId;
        return (
          <View key={h.id} style={s.hookWrap}>
          <Pressable
            testID="hook-option" accessibilityRole="radio" accessibilityState={{ checked: on }}
            onPress={() => onHook(h.id)} style={[s.hook, on && s.hookOn]}
          >
            <View style={s.hookTechRow}>
              <Text style={s.hookTech}>{h.techniqueName}{on ? ' · 내 고리' : ''}</Text>
              {h.etymology === 'mnemonic' ? <Text testID="hook-mnemonic" style={s.mnemonicTag}>연상용</Text> : null}
            </View>
            <Text style={s.hookText}>{h.text}</Text>
          </Pressable>
          {h.technique_id === 'root_affix' && f.roots?.length ? <RootsBlock roots={f.roots} /> : null}
          </View>
        );
      })}
      {rest.length > 0 ? (
        <Pressable testID="hook-more" accessibilityRole="button" onPress={() => setExpanded((v) => !v)} style={s.hookMore}>
          <Text style={s.hookMoreText}>{expanded ? '다른 고리 접기' : `다른 고리 보기 (${rest.length})`}</Text>
        </Pressable>
      ) : null}
      {f.examples.map((ex, i) => {
        const exCloze = clozeBlank(ex.en, f.word);
        return (
          <View key={i} style={s.exRow}>
            <View style={s.example}>
              <BlankSentence text={exCloze.text} fills={exCloze.answers} style={s.exText} />
              <Text style={s.exKo}>{ex.ko}</Text>
            </View>
            <Speak noteId={m.noteId} kind={i === 0 ? 'ex1' : 'ex2'} label={`예문 ${i + 1} 듣기`} />
          </View>
        );
      })}
      {f.nuance ? (
        <View testID="nuance-box" style={s.nuance}>
          <Text style={s.nuanceK}>유의어 · {f.nuance.synonyms.join(', ')}</Text>
          <Text style={s.nuanceText}>{f.nuance.text}</Text>
        </View>
      ) : null}
      {f.antonyms.length > 0 ? (
        <Text testID="antonyms-block" style={s.antonyms}>반의어 · {f.antonyms.join(', ')}</Text>
      ) : null}
      {f.derived?.length ? (
        <View>
          <Pressable testID="derived-more" accessibilityRole="button" accessibilityState={{ expanded: derivedOpen }}
            onPress={() => setDerivedOpen((v) => !v)} style={s.hookMore}>
            <Text style={s.hookMoreText}>{derivedOpen ? '접기' : '더 보기'}</Text>
          </Pressable>
          {derivedOpen ? (
            <View testID="derived-list" style={s.derived}>
              <Text style={s.rootsK}>같은 가족 단어</Text>
              {f.derived.map((d) => <Text key={d} style={s.derivedItem}>{d}</Text>)}
            </View>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  frontBody: { flex: 1, paddingTop: 4, overflow: 'hidden' },
  prompt: { fontSize: 13, fontWeight: '700', color: colors.mute, textAlign: 'center' },
  scene: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.chip },
  sceneText: { fontSize: 13, lineHeight: 19, color: colors.mute, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  wordBlock: { alignItems: 'center', gap: 8, marginTop: 14 },
  stars: { fontSize: 14, fontWeight: '800', color: colors.warmInk, marginTop: 3 },
  wordRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  word: { flexShrink: 1, fontSize: 32, fontWeight: '800', color: colors.ink, letterSpacing: -0.6, textAlign: 'center' },
  speak: { flexShrink: 0, width: 30, height: 30, borderRadius: 15, backgroundColor: colors.chip, alignItems: 'center', justifyContent: 'center' },
  sentence: { fontSize: 21, fontWeight: '700', color: colors.ink, lineHeight: 30, textAlign: 'center' },
  blank: { textDecorationLine: 'underline', color: colors.accentInk },
  fill: { fontWeight: '800', color: colors.accentInk },
  ko: { fontSize: 14, color: colors.mute, textAlign: 'center' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 6 },
  choice: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: radii.pill, backgroundColor: colors.chip },
  choiceOk: { backgroundColor: colors.accentSoft },
  choiceBad: { backgroundColor: colors.warmSoft },
  choiceText: { fontSize: 16, fontWeight: '800', color: colors.ink },
  covers: { alignSelf: 'stretch', gap: 8, marginTop: 14 },
  cover: { paddingVertical: 12, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.chip, alignItems: 'center' },
  coverText: { fontSize: 14, fontWeight: '800', color: colors.accentInk },
  introCard: {
    flex: 1, borderRadius: radii.card, backgroundColor: colors.cardA, borderBottomWidth: 8, borderColor: colors.edge,
    boxShadow: '0 26px 44px rgba(80,64,40,.13)',
  },
  introBody: { padding: 22, gap: 6 },
  introMeaning: { fontSize: 23, fontWeight: '800', color: colors.ink, letterSpacing: -0.4, lineHeight: 30, textAlign: 'center', marginTop: 8 },
  hints: { alignItems: 'center', gap: 6, paddingTop: 10 },
  hint1: { fontSize: 13, fontWeight: '700', color: colors.accentInk, textAlign: 'center' },
  hintRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  hintKind: { flexShrink: 0, fontSize: 11, fontWeight: '800', color: colors.mute, backgroundColor: colors.chip, paddingVertical: 2, paddingHorizontal: 7, borderRadius: radii.pill, overflow: 'hidden' },
  hintText: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  backScroll: { flex: 1 },
  backBody: { paddingBottom: 8, gap: 10 },
  result: { alignSelf: 'flex-start', fontSize: 13, fontWeight: '800', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 10, overflow: 'hidden' },
  resultOk: { backgroundColor: colors.accentSoft, color: colors.accentInk },
  resultBad: { backgroundColor: colors.warmSoft, color: colors.warmInk },
  backHead: { fontSize: 15, fontWeight: '700', color: colors.mute },
  headRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 },
  ipa: { fontSize: 13, color: colors.mute },
  meanRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  posChip: {
    fontSize: 13, fontWeight: '800', paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8, overflow: 'hidden',
    backgroundColor: colors.accentSoft, color: colors.accentInk, marginTop: 3,
  },
  mean: { flex: 1, fontSize: 23, fontWeight: '800', color: colors.ink, letterSpacing: -0.4, lineHeight: 30 },
  exRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  example: { flex: 1, gap: 4 },
  exText: { fontSize: 16, lineHeight: 23, textAlign: 'left', fontWeight: '600' },
  exKo: { fontSize: 13, color: colors.mute },
  nuance: { backgroundColor: colors.chip, padding: 10, borderRadius: 12, gap: 3 },
  nuanceK: { fontSize: 12, fontWeight: '800', color: colors.accentInk },
  nuanceText: { fontSize: 13, lineHeight: 19, color: colors.ink },
  antonyms: { fontSize: 13, fontWeight: '700', color: colors.warmInk },
  hookK: { fontSize: 12, fontWeight: '800', color: colors.accentInk, marginTop: 2 },
  hookWrap: { gap: 6 },
  hookMore: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 4 },
  hookMoreText: { fontSize: 13, fontWeight: '800', color: colors.accentInk },
  roots: { paddingHorizontal: 12, paddingVertical: 8, gap: 6, borderRadius: 12, backgroundColor: colors.surf2 },
  derived: { paddingHorizontal: 12, paddingVertical: 8, gap: 4, borderRadius: 12, backgroundColor: colors.surf2 },
  derivedItem: { fontSize: 14, color: colors.ink },
  rootsK: { fontSize: 11, fontWeight: '800', color: colors.mute },
  rootRow: { gap: 4 },
  rootHead: { fontSize: 14, fontWeight: '800', color: colors.accentInk },
  rootChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  rootChip: { fontSize: 13, color: colors.mute, backgroundColor: colors.surf, paddingVertical: 3, paddingHorizontal: 9, borderRadius: radii.pill, overflow: 'hidden' },
  rootWord: { fontWeight: '800', color: colors.ink },
  hook: { padding: 12, borderRadius: 16, backgroundColor: colors.chip, borderWidth: 2, borderColor: 'transparent', gap: 3 },
  hookOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  hookTechRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mnemonicTag: { fontSize: 11, fontWeight: '800', color: colors.mute, backgroundColor: colors.surf2, paddingVertical: 1, paddingHorizontal: 6, borderRadius: radii.pill, overflow: 'hidden' },
  hookTech: { fontSize: 12, fontWeight: '800', color: colors.mute },
  hookText: { fontSize: 15, fontWeight: '700', color: colors.ink, lineHeight: 21 },
});
