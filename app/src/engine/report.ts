// 효과 측정 리포트(순수 함수): review_log + hook→기법 + card→note 로 기법·고리별 유지율과 저성과 카드를 계산한다.
// DB·UI import 없음. 앱 개발자 메뉴와 tools/content/report.ts 가 같이 쓴다.
// 유지율 = elapsed_days ≥ 1 인 복습 중 rating ≥ 3(Good 이상)의 비율. 진단(source=diagnosis)은 고리를 보여 주지 않으므로 제외.
// 보스전(source=boss)은 눌러 고르기·간격 미변경이라 고리 효과가 아니므로 제외(B-11).

export interface ReportLog { card_id: string; hook_id: string | null; rating: number; elapsed_days: number | null; source?: string }

export interface ReportInput {
  log: ReportLog[];
  hookTech: ReadonlyMap<string, string>;
  cardNote: ReadonlyMap<string, string>;
  noteWord?: ReadonlyMap<string, string>;
}
export interface ReportOptions { minAgain?: number; retentionBelow?: number; minReviews?: number }

export interface RetentionRow { key: string; reviews: number; good: number; retention: number }
export interface LowCard {
  note_id: string; word: string; hook_id: string; technique: string;
  again_count: number; reviews: number; retention: number | null; reason: string;
}
export interface Report { byTechnique: RetentionRow[]; byHook: RetentionRow[]; lowCards: LowCard[]; csv: string }

export const DEFAULT_MIN_AGAIN = 3;
export const DEFAULT_RETENTION_BELOW = 0.6;
export const DEFAULT_MIN_REVIEWS = 3;

const counted = (l: ReportLog) => l.source !== 'diagnosis' && l.source !== 'boss';
const isMatured = (l: ReportLog) => counted(l) && l.elapsed_days !== null && l.elapsed_days >= 1;

function tally(rows: ReportLog[], keyOf: (l: ReportLog) => string | undefined): RetentionRow[] {
  const m = new Map<string, { reviews: number; good: number }>();
  for (const l of rows) {
    const k = keyOf(l);
    if (!k) continue;
    const t = m.get(k) ?? { reviews: 0, good: 0 };
    t.reviews++;
    if (l.rating >= 3) t.good++;
    m.set(k, t);
  }
  return [...m].map(([key, t]) => ({ key, ...t, retention: t.good / t.reviews }))
    .sort((a, b) => a.retention - b.retention || b.reviews - a.reviews || a.key.localeCompare(b.key));
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const CSV_HEADER = ['note_id', 'word', 'chosen_hook_id', 'technique', 'again_count', 'reviews', 'retention'];

/** log 는 시간순이어야 한다(마지막으로 보여 준 고리를 chosen_hook 으로 쓴다). */
export function buildReport(input: ReportInput, opts: ReportOptions = {}): Report {
  const minAgain = opts.minAgain ?? DEFAULT_MIN_AGAIN;
  const below = opts.retentionBelow ?? DEFAULT_RETENTION_BELOW;
  const minReviews = opts.minReviews ?? DEFAULT_MIN_REVIEWS;
  const { hookTech, cardNote, noteWord } = input;
  const logs = input.log.filter(counted);
  const matured = logs.filter(isMatured);

  const byTechnique = tally(matured, (l) => (l.hook_id ? hookTech.get(l.hook_id) : undefined));
  const byHook = tally(matured, (l) => l.hook_id ?? undefined);

  const perNote = new Map<string, { again: number; reviews: number; mGood: number; mTotal: number; hook: string | null }>();
  for (const l of logs) {
    const note = cardNote.get(l.card_id);
    if (!note) continue;
    const t = perNote.get(note) ?? { again: 0, reviews: 0, mGood: 0, mTotal: 0, hook: null };
    t.reviews++;
    if (l.rating === 1) t.again++;
    if (isMatured(l)) { t.mTotal++; if (l.rating >= 3) t.mGood++; }
    if (l.hook_id) t.hook = l.hook_id;
    perNote.set(note, t);
  }
  const lowCards: LowCard[] = [];
  for (const [note, t] of perNote) {
    const retention = t.mTotal ? t.mGood / t.mTotal : null;
    const reasons: string[] = [];
    if (t.again >= minAgain) reasons.push(`몰랐다 ${t.again}회`);
    if (retention !== null && t.mTotal >= minReviews && retention < below) reasons.push(`유지율 ${Math.round(retention * 100)}%`);
    if (!reasons.length) continue;
    lowCards.push({
      note_id: note, word: noteWord?.get(note) ?? '', hook_id: t.hook ?? '', technique: t.hook ? hookTech.get(t.hook) ?? '' : '',
      again_count: t.again, reviews: t.reviews, retention, reason: reasons.join(' · '),
    });
  }
  lowCards.sort((a, b) => b.again_count - a.again_count || (a.retention ?? 1) - (b.retention ?? 1) || a.note_id.localeCompare(b.note_id));

  const csv = [CSV_HEADER.join(','), ...lowCards.map((c) => [
    c.note_id, c.word, c.hook_id, c.technique, c.again_count, c.reviews, c.retention === null ? '' : c.retention.toFixed(3),
  ].map(csvCell).join(','))].join('\n') + '\n';
  return { byTechnique, byHook, lowCards, csv };
}

export const pct = (r: number | null) => (r === null ? '-' : `${(r * 100).toFixed(1)}%`);
