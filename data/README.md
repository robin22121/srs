# 단어 데이터

## raw/ (내려받은 원본, 고치지 않음)

| 파일 | 내용 | 출처 |
| --- | --- | --- |
| `goe_curriculum_vocab.pdf` | 2022 개정 영어과 교육과정 기본 어휘 목록 및 검색 프로그램(KICE Word Lister) 안내 (한국교육과정평가원, 71쪽) | [경기도교육청 게시 PDF](https://www.goe.go.kr/resource/old/BBSMSTR_000000030136/BBS_202307111028067791.pdf), 2026-10-22 내려받음 |

## raw/csat/ (내부 전용 — 외부 공유·앱 포함 금지)

평가원 수능 2017~2026학년도 + 6·9월 모의평가 2018~2027학년도 영어 문제지·듣기 대본 PDF 60개와 `manifest.csv`(출처 URL·sha256).
`python -I scripts/fetch_kice_english.py`로 받는다. 저작권은 평가원·원저작자에게 있어 단어 빈도 계산에만 쓴다(`docs/decisions.md` 기출 사용 범위).

## vocab/ (가공 결과)

| 파일 | 만드는 법 | 내용 |
| --- | --- | --- |
| `curriculum_basic.csv` | `python -I scripts/parse_curriculum_vocab.py data/raw/goe_curriculum_vocab.pdf data/vocab/curriculum_basic.csv` | 기본 어휘 3,000개 |
| `csat_freq.csv` | `python -I scripts/count_csat_freq.py` | 기출 30회 단어 빈도: `lemma, total_count, exam_count(0~30), in_curriculum, curriculum_level`. 원형·숫자만 |
| `word_stages.csv` | `python -I scripts/assign_stages.py` (예외 목록 `scripts/stage_exceptions.py`) | 앱 단어 5,316개: `word, stage(0 기초 점검~3 고3·수능 실전), stage_ko, stars(1~3), exam_count, total_count, curriculum_level, family_head, family_rule`. 규칙은 `docs/decisions.md` 단어 단계·빈출도 |
| `review/family_links.csv`, `review/excluded.csv` | 위 스크립트가 함께 만든다 | 파생어 연결과 제외 단어(검토용) |

`curriculum_basic.csv` 열:

- `headword` 표제어
- `variants` 철자 변형 (예: colour, maths / math)
- `level` / `level_ko` 교육과정 권장 학교급: `elementary` 초등 800, `mid_high_common` 중·고 공통 1,200, `other` 그 밖의 과목 1,000
- `derived` 원본에 함께 적힌 대표 파생어
- `source_entry` 원본 PDF의 항목 그대로 (검증용)

검증: 3,000개 = 800 / 1,200 / 1,000으로 공식 수치와 일치, 해석 실패 0, 중복 0.

## 다음 단계

- 수능 숙어 단계: 기출에서 구동사·숙어를 구 단위로 집계한다(`docs/decisions.md` 백로그).
