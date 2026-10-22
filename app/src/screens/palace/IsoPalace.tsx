// 2.5D 렌더러: 아이소메트릭 마름모 자리(어긋나게 깐 격자) 위에 상자별 4단계 식물. GL·이미지·SVG 없음, RN View 만 쓴다.
import { Pressable, StyleSheet, View } from 'react-native';
import { boxColors, colors } from '../../theme';
import type { PalaceRenderer } from './PalaceRenderer';
import { stageLabel, type Box } from './stage';

const PALETTES = [
  ['#8FD3A9', '#5DB985', '#3F9F70'], // 초록
  ['#C5E08A', '#9CC95A', '#6FA83E'], // 연두
  ['#86CFC4', '#52B1A4', '#2F8F85'], // 청록
  ['#F2C27A', '#E3A04F', '#C97F34'], // 단풍(드물게)
];
const TRUNK = '#A47A52';
const SOIL = '#B98B62';

function Plant({ box, u, off, seed, shape }: { box: Box; u: number; off: number; seed: number; shape: number }) {
  // 원점 = 식물 밑동 가운데, 아래에서 위로 쌓는다. 단계별로 크기·모양이 확 다르다.
  const LEAF = PALETTES[seed < 0.5 ? 0 : seed < 0.75 ? 1 : seed < 0.93 ? 2 : 3];
  const c = (w: number, h: number, bg: string, extra: object = {}) => ({
    position: 'absolute' as const, width: w, height: h, backgroundColor: bg, borderRadius: Math.max(w, h), ...extra,
  });
  const cx = off + u / 2;
  if (box === 1) {
    return (
      <>
        <View style={c(u * 0.34, u * 0.15, SOIL, { left: cx - u * 0.17, bottom: 0 })} />
        <View style={c(u * 0.12, u * 0.09, '#E6C79A', { left: cx - u * 0.06 + (seed - 0.5) * u * 0.1, bottom: u * 0.1 })} />
      </>
    );
  }
  if (box === 2) {
    return (
      <>
        <View style={c(u * 0.3, u * 0.12, SOIL, { left: cx - u * 0.15, bottom: 0 })} />
        <View style={c(u * 0.045, u * 0.3, LEAF[2], { left: cx - u * 0.02, bottom: u * 0.06, borderRadius: 2 })} />
        <View style={c(u * 0.2, u * 0.11, LEAF[0], { left: cx - u * 0.2, bottom: u * 0.3, transform: [{ rotate: '-25deg' }] })} />
        <View style={c(u * 0.2, u * 0.11, LEAF[1], { left: cx, bottom: u * 0.34, transform: [{ rotate: '25deg' }] })} />
      </>
    );
  }
  const conifer = shape < 0.4;
  if (box === 3) {
    return conifer ? (
      <>
        <View style={c(u * 0.07, u * 0.2, TRUNK, { left: cx - u * 0.035, bottom: 0, borderRadius: 3 })} />
        <View style={c(u * 0.44, u * 0.26, LEAF[2], { left: cx - u * 0.22, bottom: u * 0.14 })} />
        <View style={c(u * 0.32, u * 0.24, LEAF[1], { left: cx - u * 0.16, bottom: u * 0.3 })} />
        <View style={c(u * 0.2, u * 0.22, LEAF[0], { left: cx - u * 0.1, bottom: u * 0.48 })} />
      </>
    ) : (
      <>
        <View style={c(u * 0.07, u * 0.34, TRUNK, { left: cx - u * 0.035, bottom: 0, borderRadius: 3 })} />
        <View style={c(u * 0.42, u * 0.38, LEAF[1], { left: cx - u * 0.21, bottom: u * 0.26 })} />
        <View style={c(u * 0.24, u * 0.22, LEAF[0], { left: cx - u * 0.2, bottom: u * 0.38 })} />
      </>
    );
  }
  return conifer ? (
    <>
      <View style={c(u * 0.1, u * 0.24, TRUNK, { left: cx - u * 0.05, bottom: 0, borderRadius: 3 })} />
      <View style={c(u * 0.62, u * 0.34, LEAF[2], { left: cx - u * 0.31, bottom: u * 0.14 })} />
      <View style={c(u * 0.48, u * 0.32, LEAF[1], { left: cx - u * 0.24, bottom: u * 0.38 })} />
      <View style={c(u * 0.32, u * 0.3, LEAF[0], { left: cx - u * 0.16, bottom: u * 0.62 })} />
      <View style={c(u * 0.14, u * 0.2, LEAF[0], { left: cx - u * 0.07, bottom: u * 0.82 })} />
    </>
  ) : (
    <>
      <View style={c(u * 0.1, u * 0.44, TRUNK, { left: cx - u * 0.05, bottom: 0, borderRadius: 3 })} />
      <View style={c(u * 0.34, u * 0.32, LEAF[2], { left: cx - u * 0.36, bottom: u * 0.34 })} />
      <View style={c(u * 0.34, u * 0.32, LEAF[2], { left: cx + u * 0.02, bottom: u * 0.34 })} />
      <View style={c(u * 0.54, u * 0.5, LEAF[1], { left: cx - u * 0.27, bottom: u * 0.42 })} />
      <View style={c(u * 0.28, u * 0.26, LEAF[0], { left: cx - u * 0.2, bottom: u * 0.64 })} />
      <View style={c(u * 0.08, u * 0.08, boxColors[0].tones[0], { left: cx - u * 0.1, bottom: u * 0.5 })} />
      <View style={c(u * 0.08, u * 0.08, boxColors[1].tones[0], { left: cx + u * 0.12, bottom: u * 0.44 })} />
    </>
  );
}

// noteId 로 시드된 결정적 난수(0~1). 같은 단어는 항상 같은 모양·자리.
function rnd(id: string, k: number): number {
  let h = 2166136261 ^ k;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
const HEIGHT: Record<Box, number> = { 1: 0.26, 2: 0.46, 3: 0.72, 4: 1.0 }; // 식물 높이(u 배) = 누르는 영역 높이
const ROCK = '#B9B7AA';

export const IsoPalace: PalaceRenderer = ({ items, selectedId, onPick, width }) => {
  const cols = width >= 640 ? 8 : 5;
  const cw = width / (cols + 0.4);
  const u = Math.min(cw * 1.05, 96);
  const ch = cw * 0.64;
  const plantH = Math.round(u * 1.15);
  const pondCols = [cols - 2, cols - 1];
  // 칸 배정: 연못 칸(2행째, 오른쪽 둘)은 비운다.
  const slots: { x: number; y: number }[] = [];
  let r = 0;
  while (slots.length < items.length) {
    for (let c = 0; c < cols && slots.length < items.length; c++) {
      if (r === 1 && pondCols.includes(c)) continue;
      slots.push({ x: (c + 0.7) * cw, y: r * ch });
    }
    r++;
  }
  const rows = Math.max(r, 2);
  const boardH = plantH + rows * ch + 8;
  const boardW = cols * cw + cw * 0.4;
  const gx = (Math.ceil(cols / 2) + 0.2) * cw; // 길이 지나는 세로 통로 중심(plant 지터가 닿지 않게 칸 사이)
  const placed = items.map((it, i) => {
    const jx = (rnd(it.noteId, 1) - 0.5) * cw * 0.22;
    const jy = (rnd(it.noteId, 2) - 0.5) * ch * 0.3;
    return { it, x: slots[i].x + jx, y: slots[i].y + jy };
  }).sort((a, b) => a.y - b.y); // 뒤에서 앞으로 그려 앞 나무가 위에 오고, 누르는 영역도 같은 순서
  const rocks = [0.18, 0.55, 0.83].map((f, k) => ({ x: gx + (k % 2 ? 1 : -1) * cw * 0.45, y: plantH + rows * ch * f }));

  return (
    <View testID="palace-board" style={{ width: boardW, height: boardH, alignSelf: 'center' }}>
      {/* 땅 */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: plantH * 0.55, bottom: 0, backgroundColor: '#D5E9C8', borderRadius: u }} />
      {/* 오솔길: 통로를 따라 구불구불 이어지는 흙길 조각 */}
      {Array.from({ length: Math.ceil(rows * 2.2) }, (_, k) => (
        <View key={`p${k}`} pointerEvents="none" style={{
          position: 'absolute', width: cw * 0.36, height: cw * 0.2, borderRadius: cw, backgroundColor: '#E8D7B3',
          left: gx + Math.sin(k * 0.9) * cw * 0.12 - cw * 0.18, top: plantH + k * (ch / 2.2) + ch * 0.2,
        }} />
      ))}
      {/* 연못 */}
      <View pointerEvents="none" style={{
        position: 'absolute', left: (cols - 2 + 0.2) * cw, top: plantH + ch * 0.35, width: cw * 1.75, height: ch * 0.85,
        backgroundColor: '#9CCBE0', borderRadius: cw, borderWidth: 3, borderColor: '#C9E4EF', transform: [{ rotate: '-6deg' }],
      }} />
      {rocks.map((k, i) => (
        <View key={`r${i}`} pointerEvents="none" style={{ position: 'absolute', left: k.x - cw * 0.13, top: k.y, width: cw * 0.26, height: cw * 0.16, borderRadius: cw, backgroundColor: ROCK }} />
      ))}
      {placed.map(({ it, x, y }) => {
        const selected = it.noteId === selectedId;
        const sc = 0.88 + rnd(it.noteId, 3) * 0.28;
        const up = u * sc;
        const hh = HEIGHT[it.box] * up;
        const left = x - u / 2;
        const top = y; // 컨테이너 밑동 = top + plantH
        return (
          <View key={it.noteId} pointerEvents="box-none" style={{ position: 'absolute', left, top, width: u, height: plantH + 6 }}>
            <View pointerEvents="none" style={{
              position: 'absolute', left: u * 0.5 - up * 0.3, top: plantH - up * 0.07, width: up * 0.6, height: up * 0.16, borderRadius: up,
              backgroundColor: 'rgba(60,90,60,0.22)', borderWidth: selected ? 3 : 0, borderColor: colors.accent,
            }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: u, height: plantH }}>
              <View style={{ position: 'absolute', left: 0, bottom: 0, width: u, height: plantH, transform: [{ scaleX: rnd(it.noteId, 4) < 0.5 ? -1 : 1 }] }}>
                <Plant box={it.box} u={up} off={(u - up) / 2} seed={rnd(it.noteId, 5)} shape={rnd(it.noteId, 6)} />
              </View>
              {it.due ? <View style={[s.due, { left: u / 2 + up * 0.2, top: plantH - hh - 4 }]} /> : null}
            </View>
            {/* 누르는 영역 = 보이는 식물의 바운딩 박스 */}
            <Pressable
              testID={`palace-item-${it.noteId}`}
              accessibilityRole="button"
              accessibilityLabel={`${it.word} · ${stageLabel(it.box)} · ${it.box}번 상자`}
              onPress={() => onPick(it.noteId)}
              style={{ position: 'absolute', left: u * 0.5 - up * 0.3, width: up * 0.6, top: plantH - hh, height: hh }}
            />
          </View>
        );
      })}
    </View>
  );
};

const s = StyleSheet.create({
  due: { position: 'absolute', width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFD66B', borderWidth: 1.5, borderColor: '#fff' },
});
