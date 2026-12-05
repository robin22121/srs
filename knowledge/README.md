# 암기법 지식베이스 (P0)

기억력 도서의 암기법을 에이전트가 참고할 수 있게 정리한 내부 자료입니다.
도서 원문(PDF, 청크, 검토 보고서의 발췌)은 내부 검토용이며 앱 콘텐츠나 외부 배포에 쓰지 않습니다.

## 폴더

| 경로 | 내용 | 직접 고치나 |
| --- | --- | --- |
| `books/` | 보유 도서 PDF (OCR 처리된 것) | 넣기만 |
| `books/<book_id>/notes-*.md` | 사진으로 받은 책의 판독 노트 (파일별 표, 기법·규칙·절차, 판독 불가 목록) | 예 |
| `books/<book_id>/verified.csv` | 사진과 직접 대조를 마친 사진 목록 (열 image,pages,…) | 예 |
| `books/<book_id>/photos/` | 책 사진 원본 | 넣기만 |
| `books.csv` | 도서 목록. `file` 열에 PDF 파일 이름 | 예 |
| `techniques/techniques.json` | 기법 카드 14종 (원본) | 예 |
| `techniques/selection_rules.json` | 대상 유형 → 기법 선택 규칙 | 예 |
| `techniques/number_tables.json` | 숫자 읽기, 자음 대응표, 페그 표 (초안) | 예 |
| `techniques/TECHNIQUES.md` | 사람이 읽는 기법 헌장 | 아니요 (자동 생성) |
| `subjects/<과목>.json` | 과목별 베이스 (세부 영역·흔한 대상·과목 규칙·함정·출처) | 예 |
| `subjects/SUBJECTS.md` | 사람이 읽는 과목 베이스 | 아니요 (자동 생성) |
| `ADVICE.md` | 암기 조언 절차 | 예 |
| `chunks/` | PDF·판독 노트에서 뽑은 청크 (`<book_id>.jsonl`, `<book_id>.notes.jsonl`) | 아니요 (자동 생성) |
| `review/` | 기법별 도서 대조 보고서 | 아니요 (자동 생성) |

## 작업 순서

1. PDF를 `knowledge/books/`에 넣고, `books.csv`의 `file` 열에 파일 이름을 적는다.
2. 설치 (처음 한 번): `python -m pip install -r requirements.txt`
3. 수집: `python scripts/ingest.py`
   - 텍스트가 없는 쪽이 있으면 'OCR 필요' 쪽 번호가 나온다.
   - 사진으로 받은 책은 PDF 대신: 사진을 읽어 `books/<book_id>/notes-*.md`(판독 노트)를 쓰고 `python scripts/ingest_notes.py` 로 `chunks/<book_id>.notes.jsonl`을 만든다. 사진과 대조한 쪽은 `verified.csv`에 적는다.
   - 유지 순서: 노트를 고치면 → `ingest_notes.py` 재실행 → 영향 받는 기법 카드 재대조.
4. 검색 확인: `python scripts/search.py "기억의 궁전"` (결과의 ✓ = 사진 대조 완료, `--verified-only`로 그것만)
5. 대조 보고서: `python scripts/build_review.py` → `knowledge/review/README.md`부터 본다.
6. 보고서를 보며 `techniques.json`을 고치고, `sources`에 근거 쪽수를 적고, `status`를 `approved`로 바꾼다.
7. 검사와 문서 생성: `python scripts/validate.py && python scripts/render_techniques.py && python scripts/render_subjects.py`

14개 기법이 모두 `approved`가 되면 P0 관문(기법 헌장 승인)을 통과한다.

## 열린 질문

- 자음 숫자 변환표: 초안은 1ㄱ 2ㄴ 3ㄷ 4ㄹ 5ㅁ 6ㅂ 7ㅅ 8ㅇ 9ㅈ 0ㅊ. 도서 체계를 보고 확정한다.
- 자주 쓰는 두 자리 숫자의 고정 단어(19 = 식구 등)는 『기적의 암기법』을 보고 채운다.
