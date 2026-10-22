import { writeFileSync } from 'fs';
import { join } from 'path';
import { replay } from './review';
import { formatReport, simulate } from './sim';

describe('모의 학습 200장 × 60일', () => {
  it('보고서를 sim-report.txt에 쓰고, 재생 결과가 최종 상태와 같다', () => {
    const r = simulate();
    writeFileSync(join(__dirname, 'sim-report.txt'), formatReport(r), 'utf8');
    expect(r.days).toHaveLength(60);
    const re = replay(r.logs);
    for (const [id, c] of r.cards) if (c.state !== 'new') expect(re.get(id)).toEqual(c);
  });
});
