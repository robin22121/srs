// 설정: 하루 새 카드 한도, 예문 자동 재생, 진동, 복습 알림, 백업 내보내기/가져오기, 콘텐츠 버전 정보.
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { Text } from '../../ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import manifest from '../../../assets/content/manifest.json';
import { AUTO_SPEAK_EXAMPLE_KEY } from '../../audio/player';
import { audioMap } from '../../content/audioMap';
import { exportBackup, importBackup, logsSincePreImport, parseBackup, preImportAt, restorePreImport, summarize, type BackupSummary } from '../../backup/backup';
import { backupFileName, canCopy, copyBackup, pickBackupText, saveBackup } from '../../backup/io';
import { installE2eDebug } from '../../db/debug';
import { getAppDbs, type AppDbs } from '../../db/open';
import { userRepo } from '../../db/user';
import { devMenuEnabled } from '../../devMenu';
import { DIAGNOSIS_ENABLED } from '../../home/firstRun';
import { DEFAULT_NEW_PER_DAY } from '../../engine';
import { HAPTICS_KEY, hapticsOn, setHapticsEnabled } from '../../feedback/haptics';
import { cancelReminder, enableReminder, formatReminderTime, parseReminderMinutes, REMINDER_ON_KEY, REMINDER_STEP, REMINDER_TIME_KEY, scheduleReminder, wrapMinutes } from '../../notify/reminder';
import { getNewPerDay, NEW_PER_DAY_KEY, NEW_PER_DAY_MAX } from '../../home/today';
import { colors, fonts, radii } from '../../theme';
import { LoadError } from '../LoadError';
import { useLoadFailure } from '../../db/autoRetry';

const STEP = 5;
const fmt = (b: BackupSummary) => `카드 ${b.cards}장 · 학습 기록 ${b.logs}건 · 진단 ${b.diagnoses}회`;
const LAST_BACKUP_KEY = 'last_backup_at';

/** ISO 시각 → 기기 현지 시각 "년-월-일 시:분". */
const localTime = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

interface Pending { text: string; info: BackupSummary }

export function SettingsScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [dbs, setDbs] = useState<AppDbs | null>(null);
  const [perDay, setPerDay] = useState(DEFAULT_NEW_PER_DAY);
  const [speakExample, setSpeakExample] = useState(false);
  const [haptics, setHaptics] = useState(true);
  const [reminderOn, setReminderOn] = useState(false);
  const [reminderMin, setReminderMin] = useState(parseReminderMinutes(undefined));
  const [reminderMsg, setReminderMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [prevAt, setPrevAt] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const onLoadFail = useLoadFailure(setError, setRetry);
  const [hasDiag, setHasDiag] = useState(false);
  const [lostLogs, setLostLogs] = useState(0);

  useEffect(() => {
    let alive = true;
    getAppDbs().then((d) => {
      installE2eDebug(d.user, d.content);
      if (!alive) return;
      setDbs(d);
      setPerDay(getNewPerDay(userRepo(d.user)));
      setSpeakExample(userRepo(d.user).getSetting(AUTO_SPEAK_EXAMPLE_KEY) === '1');
      setHaptics(hapticsOn(userRepo(d.user).getSetting(HAPTICS_KEY)));
      setReminderOn(userRepo(d.user).getSetting(REMINDER_ON_KEY) === '1');
      setReminderMin(parseReminderMinutes(userRepo(d.user).getSetting(REMINDER_TIME_KEY)));
      setLastBackup(userRepo(d.user).getSetting(LAST_BACKUP_KEY) ?? null);
      setPrevAt(preImportAt(d.user));
      setHasDiag(!!userRepo(d.user).latestDiagnosis());
    }).catch((e: unknown) => alive && onLoadFail(e));
    return () => { alive = false; };
  }, [retry]);

  const report = (ok: boolean, text: string) => setMsg({ ok, text });
  const fail = (e: unknown) => report(false, e instanceof Error ? e.message : String(e));

  const changePerDay = (delta: number) => {
    if (!dbs) return;
    const next = Math.min(NEW_PER_DAY_MAX, Math.max(0, perDay + delta));
    userRepo(dbs.user).setSetting(NEW_PER_DAY_KEY, String(next));
    setPerDay(next);
  };

  const toggleSpeakExample = (on: boolean) => {
    if (!dbs) return;
    userRepo(dbs.user).setSetting(AUTO_SPEAK_EXAMPLE_KEY, on ? '1' : '0');
    setSpeakExample(on);
  };

  const toggleHaptics = (on: boolean) => {
    if (!dbs) return;
    userRepo(dbs.user).setSetting(HAPTICS_KEY, on ? '1' : '0');
    setHapticsEnabled(on);
    setHaptics(on);
  };

  // 복습 알림: 켜면 권한을 묻고 허락돼야 켜진다. 예약 실패·거부면 스위치를 도로 끈다.
  const toggleReminder = async (on: boolean) => {
    if (!dbs) return;
    const repo = userRepo(dbs.user);
    setReminderMsg(null);
    try {
      if (!on) { await cancelReminder(); repo.setSetting(REMINDER_ON_KEY, '0'); setReminderOn(false); return; }
      if ((await enableReminder(reminderMin)) === 'denied') {
        repo.setSetting(REMINDER_ON_KEY, '0'); setReminderOn(false); setReminderMsg('알림 권한이 꺼져 있어요. 기기 설정에서 알림을 허용해 주세요.');
        return;
      }
      repo.setSetting(REMINDER_ON_KEY, '1'); setReminderOn(true);
    } catch (e) {
      repo.setSetting(REMINDER_ON_KEY, '0'); setReminderOn(false); setReminderMsg(`알림을 설정하지 못했어요: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const changeReminderTime = async (delta: number) => {
    if (!dbs) return;
    const next = wrapMinutes(reminderMin + delta);
    userRepo(dbs.user).setSetting(REMINDER_TIME_KEY, String(next));
    setReminderMin(next);
    if (!reminderOn) return;
    try { await scheduleReminder(next); } catch (e) { setReminderMsg(`알림을 설정하지 못했어요: ${e instanceof Error ? e.message : String(e)}`); }
  };

  const backupText = () => JSON.stringify(exportBackup(dbs!.user, manifest.bundle_version));

  const markBackedUp = () => {
    const at = new Date().toISOString();
    userRepo(dbs!.user).setSetting(LAST_BACKUP_KEY, at);
    setLastBackup(at);
  };

  const doExport = async () => {
    try {
      const text = backupText();
      const info = summarize(JSON.parse(text));
      const how: string = await saveBackup(text, backupFileName());
      markBackedUp();
      report(true, how === 'shared' ? '공유 창을 열었어요 — 저장할 곳을 골라 주세요' : `내보냈어요: ${fmt(info)}`);
    } catch (e) { fail(e); }
  };

  const doCopy = async () => {
    try { await copyBackup(backupText()); markBackedUp(); report(true, '백업 내용을 클립보드에 복사했어요'); } catch (e) { fail(e); }
  };

  const doPick = async () => {
    try {
      const text = await pickBackupText();
      if (text === null) return;
      setPending({ text, info: summarize(parseBackup(text)) });
      setMsg(null);
    } catch (e) { setPending(null); fail(e); }
  };

  const doImport = () => {
    if (!dbs || !pending) return;
    try {
      const info = importBackup(dbs.user, pending.text);
      setPerDay(getNewPerDay(userRepo(dbs.user)));
      setPending(null);
      setLastBackup(userRepo(dbs.user).getSetting(LAST_BACKUP_KEY) ?? null);
      setPrevAt(preImportAt(dbs.user));
      report(true, `가져왔어요: ${fmt(info)}${info.recalculated > 0 ? ` · ${info.recalculated}장의 복습 일정을 다시 계산했어요` : ''}`);
    } catch (e) { setPending(null); fail(e); }
  };

  const doRestore = () => {
    if (!dbs) return;
    try {
      const info = restorePreImport(dbs.user);
      setPerDay(getNewPerDay(userRepo(dbs.user)));
      setLastBackup(userRepo(dbs.user).getSetting(LAST_BACKUP_KEY) ?? null);
      setPrevAt(preImportAt(dbs.user));
      setRestoring(false);
      report(true, `가져오기 전 기록으로 되돌렸어요: ${fmt(info)}`);
    } catch (e) { setRestoring(false); fail(e); }
  };

  if (error) return <View style={s.root}><LoadError message={error} onRetry={() => { setError(null); setRetry((n) => n + 1); }} /></View>;
  if (!dbs) return <View style={[s.root, s.center]}><ActivityIndicator color={colors.accent} /></View>;

  const appVersion = Constants.expoConfig?.version ?? '-';

  return (
    <ScrollView style={s.root} contentContainerStyle={[s.scroll, width >= 768 && s.scrollWide, { paddingBottom: 40 + insets.bottom, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]}>
      <View style={s.card}>
        <Text style={s.h}>하루 새 카드</Text>
        <Text style={s.sub}>하루에 새로 배울 카드 수의 한도예요. 복습은 한도와 상관없이 나와요.</Text>
        <View style={s.stepper}>
          <Pressable testID="perday-minus" accessibilityRole="button" accessibilityLabel="줄이기" onPress={() => changePerDay(-STEP)} style={s.stepBtn}>
            <Text style={s.stepText}>−</Text>
          </Pressable>
          <Text testID="perday-value" style={s.value}>{perDay}장</Text>
          <Pressable testID="perday-plus" accessibilityRole="button" accessibilityLabel="늘리기" onPress={() => changePerDay(STEP)} style={s.stepBtn}>
            <Text style={s.stepText}>+</Text>
          </Pressable>
        </View>
        <Text style={s.hint}>기본 {DEFAULT_NEW_PER_DAY}장 · {STEP}장씩 바뀌어요</Text>
      </View>

      {Object.keys(audioMap).length > 0 ? (
      <View style={s.card}>
        <View style={s.switchRow}>
          <Text style={s.h}>예문 자동 재생</Text>
          <Switch testID="auto-speak-example" accessibilityLabel="예문 자동 재생" value={speakExample} onValueChange={toggleSpeakExample}
            trackColor={{ false: colors.chip, true: colors.accent }} />
        </View>
        <Text style={s.sub}>카드를 뒤집으면 첫 예문을 읽어 줘요. 꺼 두면 예문 옆 스피커를 눌러 들어요.</Text>
      </View>
      ) : null}

      <View style={s.card}>
        <View style={s.switchRow}>
          <Text style={s.h}>진동</Text>
          <Switch testID="haptics-switch" accessibilityLabel="진동" value={haptics} onValueChange={toggleHaptics}
            trackColor={{ false: colors.chip, true: colors.accent }} />
        </View>
        <Text style={s.sub}>카드를 평가하거나 보스전 답을 고를 때 짧게 진동해요.</Text>
      </View>

      {Platform.OS !== 'web' ? (
      <View style={s.card}>
        <View style={s.switchRow}>
          <Text style={s.h}>복습 알림</Text>
          <Switch testID="reminder-switch" accessibilityLabel="복습 알림" value={reminderOn} onValueChange={toggleReminder}
            trackColor={{ false: colors.chip, true: colors.accent }} />
        </View>
        <Text style={s.sub}>매일 정한 시각에 한 번, 복습을 알려 줘요. 알림은 이 기기 안에서만 예약돼요.</Text>
        <View style={s.stepper}>
          <Pressable testID="reminder-minus" accessibilityRole="button" accessibilityLabel="30분 빠르게" onPress={() => changeReminderTime(-REMINDER_STEP)} style={s.stepBtn}>
            <Text style={s.stepText}>−</Text>
          </Pressable>
          <Text testID="reminder-time" style={[s.value, { minWidth: 120 }]}>{formatReminderTime(reminderMin)}</Text>
          <Pressable testID="reminder-plus" accessibilityRole="button" accessibilityLabel="30분 늦게" onPress={() => changeReminderTime(REMINDER_STEP)} style={s.stepBtn}>
            <Text style={s.stepText}>+</Text>
          </Pressable>
        </View>
        {reminderMsg ? <Text testID="reminder-msg" style={[s.msg, { color: colors.warmInk }]}>{reminderMsg}</Text> : null}
      </View>
      ) : null}

      {DIAGNOSIS_ENABLED ? (
      <View style={s.card}>
        <Text style={s.h}>진단</Text>
        <Text style={s.sub}>10문제로 내 수준을 다시 찾아요. 이미 아는 단어로 분류된 단어는 그대로 두고, 모르겠다고 하면 다시 배울 단어로 돌아와요.</Text>
        <View style={s.btnRow}>
          <Pressable testID="settings-rediagnose" accessibilityRole="button" onPress={() => router.push('/diagnosis')} style={[s.btn, s.plain]}>
            <Text style={s.btnText}>{hasDiag ? '진단 다시 하기' : '진단 하기'}</Text>
          </Pressable>
        </View>
      </View>
      ) : null}

      <View style={s.card}>
        <Text style={s.h}>백업</Text>
        <Text style={s.sub}>학습 기록과 카드 상태를 파일 하나로 저장해요. 다른 기기로 옮기거나 되돌릴 때 써요.</Text>
        <Text testID="backup-last" style={s.hint}>{lastBackup ? `마지막 내보내기: ${localTime(lastBackup)}` : '아직 내보낸 적 없어요'}</Text>
        <View style={s.btnRow}>
          <Pressable testID="backup-export" accessibilityRole="button" onPress={doExport} style={[s.btn, s.primary]}>
            <Text style={[s.btnText, { color: colors.btnInk }]}>내보내기</Text>
          </Pressable>
          {canCopy ? (
            <Pressable testID="backup-copy" accessibilityRole="button" onPress={doCopy} style={[s.btn, s.plain]}>
              <Text style={s.btnText}>복사</Text>
            </Pressable>
          ) : null}
          <Pressable testID="backup-import" accessibilityRole="button" onPress={doPick} style={[s.btn, s.plain]}>
            <Text style={s.btnText}>가져오기</Text>
          </Pressable>
        </View>
        {pending ? (
          <View style={s.confirm} testID="import-confirm">
            <Text style={s.confirmTitle}>이 백업으로 바꿀까요?</Text>
            <Text style={s.sub}>{fmt(pending.info)}</Text>
            <Text style={s.sub}>저장 시각 {localTime(pending.info.exportedAt)}</Text>
            <Text style={s.warn}>지금 기기의 학습 기록과 카드 상태는 이 백업으로 교체돼요.</Text>
            <View style={s.btnRow}>
              <Pressable testID="import-apply" accessibilityRole="button" onPress={doImport} style={[s.btn, s.warm]}>
                <Text style={[s.btnText, { color: colors.warmInk }]}>바꾸기</Text>
              </Pressable>
              <Pressable testID="import-cancel" accessibilityRole="button" onPress={() => setPending(null)} style={[s.btn, s.plain]}>
                <Text style={s.btnText}>취소</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {prevAt ? (
          <View style={s.btnRow}>
            <Pressable testID="backup-restore-prev" accessibilityRole="button" onPress={() => { setLostLogs(logsSincePreImport(dbs.user)); setRestoring(true); }} style={[s.btn, s.plain]}>
              <Text style={s.btnText}>가져오기 전으로 되돌리기</Text>
            </Pressable>
            <Text style={s.hint}>보관 시각 {localTime(prevAt)}</Text>
          </View>
        ) : null}
        {restoring ? (
          <View style={s.confirm} testID="restore-confirm">
            <Text style={s.confirmTitle}>가져오기 전 기록으로 되돌릴까요?</Text>
            {prevAt ? <Text style={s.sub}>보관 시각 {localTime(prevAt)}</Text> : null}
            {lostLogs > 0 ? <Text style={s.warn}>그 뒤에 쌓인 학습 기록 {lostLogs}건이 사라져요</Text> : null}
            <Text style={s.warn}>지금 기기의 학습 기록과 카드 상태는 가져오기 전 기록으로 교체돼요.</Text>
            <View style={s.btnRow}>
              <Pressable testID="restore-apply" accessibilityRole="button" onPress={doRestore} style={[s.btn, s.warm]}>
                <Text style={[s.btnText, { color: colors.warmInk }]}>되돌리기</Text>
              </Pressable>
              <Pressable testID="restore-cancel" accessibilityRole="button" onPress={() => setRestoring(false)} style={[s.btn, s.plain]}>
                <Text style={s.btnText}>취소</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {msg ? <Text testID="backup-msg" style={[s.msg, !msg.ok && { color: colors.warmInk }]}>{msg.text}</Text> : null}
      </View>

      <View style={s.card}>
        <Text style={s.h}>버전 정보</Text>
        <Text testID="version-info" style={s.sub} onLongPress={devMenuEnabled() ? () => router.push('/dev') : undefined}>
          콘텐츠 {manifest.bundle_version} · 카드 {manifest.counts.cards}장 · 단어 {manifest.counts.notes}개{'\n'}
          만든 날 {manifest.built_at.slice(0, 10)} · 앱 {appVersion}
        </Text>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 20, paddingBottom: 40, gap: 16 },
  scrollWide: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingTop: 28 },
  card: {
    backgroundColor: colors.surf, borderRadius: radii.button, padding: 20, gap: 10, boxShadow: `0 4px 12px ${colors.shadow}`,
  },
  h: { fontSize: 18, fontWeight: '800', color: colors.ink },
  sub: { fontSize: fonts.sub, color: colors.mute, lineHeight: 20 },
  hint: { fontSize: 12, color: colors.mute },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 4 },
  stepBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.chip, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 24, fontWeight: '800', color: colors.ink },
  value: { fontSize: 24, fontWeight: '800', color: colors.ink, minWidth: 72, textAlign: 'center' },
  btnRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 4 },
  btn: { height: 48, paddingHorizontal: 20, borderRadius: radii.button, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3 },
  primary: { backgroundColor: colors.btnTop, borderColor: colors.btnEdge },
  plain: { backgroundColor: colors.chip, borderColor: colors.edge },
  warm: { backgroundColor: colors.warmSoft, borderColor: colors.warmEdge },
  btnText: { fontSize: 15, fontWeight: '800', color: colors.ink },
  confirm: { backgroundColor: colors.warmSoft, borderRadius: radii.button, padding: 16, gap: 6, marginTop: 6 },
  confirmTitle: { fontSize: 16, fontWeight: '800', color: colors.warmInk },
  warn: { fontSize: fonts.sub, color: colors.warmInk, fontWeight: '700' },
  msg: { fontSize: fonts.sub, fontWeight: '700', color: colors.accentInk, marginTop: 4 },
});
