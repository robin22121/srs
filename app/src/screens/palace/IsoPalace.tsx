// 2.5D 렌더러: 아이소메트릭 마름모 자리(어긋나게 깐 격자) 위에 상자별 4단계 식물. GL·이미지·SVG 없음, RN View 만 쓴다.
import { Pressable, StyleSheet, View } from 'react-native';
import { boxColors, colors } from '../../theme';
import type { PalaceItem, PalaceRenderer } from './PalaceRenderer';
import { stageLabel, type Box } from './stage';

const COLS = 6;
const LEAF = ['#8FD3A9', '#5DB985', '#3F9F70'];
const TRUNK = '#A47A52';
const SOIL = '#B98B62';

function Plant({ box, u }: { box: Box; u: number }) {
  // u = 타일 폭. 원점 = 타일 중심 바로 위(식물 밑동), 아래에서 위로 쌓는다.
  const c = (w: number, h: number, bg: string, extra: object = {}) => ({
    position: 'absolute' as const, width: w, height: h, backgroundColor: bg, borderRadius: Math.max(w, h), ...extra,
  });
  const cx = u / 2;
  if (box === 1) {
    return (
      <>
        <View style={c(u * 0.34, u * 0.15, SOIL, { left: cx - u * 0.17, bottom: 0 })} />
        <View style={c(u * 0.12, u * 0.09, '#E6C79A', { left: cx - u * 0.06, bottom: u * 0.1 })} />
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
  if (box === 3) {
    return (
      <>
        <View style={c(u * 0.07, u * 0.34, TRUNK, { left: cx - u * 0.035, bottom: 0, borderRadius: 3 })} />
        <View style={c(u * 0.42, u * 0.38, LEAF[1], { left: cx - u * 0.21, bottom: u * 0.26 })} />
        <View style={c(u * 0.24, u * 0.22, LEAF[0], { left: cx - u * 0.2, bottom: u * 0.38 })} />
      </>
    );
  }
  return (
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

export const IsoPalace: PalaceRenderer = ({ items, selectedId, onPick, width }) => {
  const u = Math.max(40, Math.min(width >= 640 ? 104 : 64, Math.floor((width - 8) / (COLS + 0.5)))); // 타일 폭
  const th = Math.round(u / 2); // 타일 높이
  const plantH = Math.round(u * 1.15);
  const rows = Math.ceil(items.length / COLS);
  const boardH = plantH + rows * (th / 2) + 8;
  const side = u / Math.SQRT2;

  return (
    <View testID="palace-board" style={{ width: COLS * u + u / 2, height: boardH, alignSelf: 'center' }}>
      {items.map((it, i) => {
        const r = Math.floor(i / COLS);
        const col = i % COLS;
        const left = col * u + (r % 2) * (u / 2);
        const top = r * (th / 2);
        const tone = boxColors[it.box - 1].tones;
        const selected = it.noteId === selectedId;
        return (
          <View key={it.noteId} pointerEvents="box-none" style={{ position: 'absolute', left, top, width: u, height: plantH + th / 2 + 4 }}>
            {/* 자리(마름모) + 두께 */}
            <View pointerEvents="none" style={{ position: 'absolute', left: (u - side) / 2, top: plantH - side / 2 + 4, width: side, height: side, backgroundColor: tone[2], transform: [{ scaleY: 0.5 }, { rotate: '45deg' }] }} />
            <View pointerEvents="none" style={{
              position: 'absolute', left: (u - side) / 2, top: plantH - side / 2, width: side, height: side,
              backgroundColor: tone[1], borderWidth: selected ? 3 : 0, borderColor: colors.accent,
              transform: [{ scaleY: 0.5 }, { rotate: '45deg' }],
            }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: u, height: plantH }}>
              <Plant box={it.box} u={u} />
              {it.due ? <View style={[s.due, { left: u / 2 + u * 0.18, top: u * 0.1 }]} /> : null}
            </View>
            {/* 누르는 영역: 자리 중심의 얇은 띠(행 간격 u/4 보다 낮게) — 위아래 행과 겹치지 않는다 */}
            <Pressable
              testID={`palace-item-${it.noteId}`}
              accessibilityRole="button"
              accessibilityLabel={`${it.word} · ${stageLabel(it.box)} · ${it.box}번 상자`}
              onPress={() => onPick(it.noteId)}
              style={{ position: 'absolute', left: u * 0.2, width: u * 0.6, top: plantH - u * 0.11, height: u * 0.22 }}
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
