// 개발자 메뉴(설정의 버전 정보를 길게 누르거나 /dev): 기법별·고리별 유지율, 저성과 카드, 재생성 대상 CSV 내보내기.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../ui/Text';
import { saveBackup } from '../../backup/io';
import { getAppDbs } from '../../db/open';
import { userRepo } from '../../db/user';
import { buildReport, pct, type Report } from '../../engine/report';
import { colors, fonts, radii } from '../../theme';

interface Loaded { report: Report; techName: Map<string, string>; logs: number }

function load(dbs: Awaited<ReturnType<typeof getAppDbs>>): Loaded {
  const log = userRepo(dbs.user).listAllReviewLog();
  const c = dbs.content;
  const hookTech = new Map(c.all<{ id: string; technique_id: string }>('SELECT id, technique_id FROM hook').map((h) => [h.id, h.technique_id]));
  const cardNote = new Map(c.all<{ id: string; note_id: string }>('SELECT id, note_id FROM card').map((x) => [x.id, x.note_id]));
  const noteWord = new Map(c.all<{ id: string; fields_json: string }>('SELECT id, fields_json FROM note')
    .map((n) => [n.id, String((JSON.parse(n.fields_json) as { word?: string }).word ?? '')]));
  const techName = new Map(c.all<{ id: string; name_ko: string }>('SELECT id, name_ko FROM technique').map((t) => [t.id, t.name_ko]));
  return { report: buildReport({ log, hookTech, cardNote, noteWord }), techName, logs: log.length };
}

export function DevScreen() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAppDbs().then((d) => alive && setData(load(d))).catch((e: unknown) => alive && setError(String(e instanceof Error ? e.message : e)));
    return () => { alive = false; };
  }, []);

  if (error) return <View style={s.root}><Text style={s.err}>열기 실패: {error}</Text></View>;
  if (!data) return <View style={[s.root, s.center]}><ActivityIndicator color={colors.accent} /></View>;
  const { report, techName } = data;

  const exportCsv = async () => {
    try {
      await saveBackup(report.csv, `srs-regen-targets-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv');
      setMsg(`내보냈어요: 저성과 카드 ${report.lowCards.length}장`);
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <ScrollView style={s.root} contentContainerStyle={s.scroll}>
      <View style={s.card}>
        <Text style={s.h}>기법별 유지율</Text>
        <Text style={s.sub}>복습 간격 1일 이상인 복습 중 Good 이상의 비율 · 기록 {data.logs}건</Text>
        <View testID="dev-technique">
          {report.byTechnique.length === 0 ? <Text style={s.sub}>아직 기록이 없어요</Text> : report.byTechnique.map((r) => (
            <Text key={r.key} style={s.row}>{techName.get(r.key) ?? r.key}  {pct(r.retention)}  ({r.good}/{r.reviews})</Text>
          ))}
        </View>
      </View>
      <View style={s.card}>
        <Text style={s.h}>고리별 유지율</Text>
        <View testID="dev-hook">
          {report.byHook.slice(0, 30).map((r) => (
            <Text key={r.key} style={s.row}>{r.key}  {pct(r.retention)}  ({r.good}/{r.reviews})</Text>
          ))}
        </View>
      </View>
      <View style={s.card}>
        <Text style={s.h}>저성과 카드 ({report.lowCards.length})</Text>
        <Text style={s.sub}>몰랐다 3회 이상, 또는 복습 3회 이상에서 유지율 60% 미만</Text>
        <View testID="dev-low">
          {report.lowCards.slice(0, 50).map((c) => (
            <Text key={c.note_id} style={s.row}>{c.word || c.note_id}  몰랐다 {c.again_count} · 복습 {c.reviews} · {pct(c.retention)}</Text>
          ))}
        </View>
        <Pressable testID="dev-export-csv" accessibilityRole="button" onPress={exportCsv} style={s.btn}>
          <Text style={s.btnText}>재생성 대상 CSV 내보내기</Text>
        </Pressable>
        {msg ? <Text testID="dev-msg" style={s.msg}>{msg}</Text> : null}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  err: { color: colors.warmInk, fontSize: fonts.body, padding: 24 },
  scroll: { padding: 20, paddingBottom: 40, gap: 16, width: '100%', maxWidth: 720, alignSelf: 'center' },
  card: { backgroundColor: colors.surf, borderRadius: radii.button, padding: 20, gap: 8, boxShadow: `0 4px 12px ${colors.shadow}` },
  h: { fontSize: 18, fontWeight: '800', color: colors.ink },
  sub: { fontSize: fonts.sub, color: colors.mute, lineHeight: 20 },
  row: { fontSize: fonts.sub, color: colors.ink, paddingVertical: 2 },
  btn: { height: 48, paddingHorizontal: 20, borderRadius: radii.button, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, backgroundColor: colors.btnTop, borderColor: colors.btnEdge, marginTop: 4 },
  btnText: { fontSize: 15, fontWeight: '800', color: colors.btnInk },
  msg: { fontSize: fonts.sub, fontWeight: '700', color: colors.accentInk },
});
