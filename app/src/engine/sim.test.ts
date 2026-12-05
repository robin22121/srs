import { writeFileSync } from 'fs';
import { join } from 'path';
import { replay } from './review';
import { formatReport, formatSummary, simulate, summarize } from './sim';

describe('모의 학습 200장 × 60일', () => {
  it('보고서를 sim-report.txt에 쓰고, 재생 결과가 최종 상태와 같다', () => {
    const r = simulate();
    const old = simulate({ learner: 'old' });
    writeFileSync(
      join(__dirname, 'sim-report.txt'),
      formatReport(r) + `\n비교 — 새 규칙 + 옛 학습자 모델(소개·확인·덮인 칸 없음): ${formatSummary(summarize(old))}\n`,
      'utf8',
    );
    for (const x of [r, old]) {
      expect(x.days).toHaveLength(60);
      const re = replay(x.logs);
      for (const [id, c] of x.cards) if (c.state !== 'new') expect(re.get(id)).toEqual(c);
    }
  });

  it('소개·확인 모델: 새 카드마다 확인 기록 1행(소개는 기록 없음), 하루 장수는 카드 수', () => {
    const r = simulate({ cards: 40, days: 3, easyPoolCards: 0 });
    // 첫날 새 카드 20장 → 그날 학습 기록 20행(확인), 하루 장수 20
    expect(r.days[0]).toMatchObject({ total: 20, fresh: 20 });
    const day1 = r.logs.filter((l) => l.source === 'study' && Date.parse(l.reviewed_at) < Date.UTC(2026, 0, 6, 0));
    expect(day1).toHaveLength(20);
    expect(new Set(day1.map((l) => l.card_id)).size).toBe(20);
  });

  it('층 카드 모델: 회차마다 같은 단어 카드가 두 장 이상 없고, 빈칸 카드가 새 카드로 열린다', () => {
    const r = simulate({ layers: true, cards: 40, days: 30, easyPoolCards: 0 });
    expect(r.days.every((d) => d.samePairs === 0)).toBe(true);
    expect([...r.cards.keys()].some((id) => id.endsWith(':example_cloze') && r.cards.get(id)!.state !== 'new')).toBe(true);
  });
});
