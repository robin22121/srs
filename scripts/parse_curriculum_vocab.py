"""교육과정 기본 어휘 PDF → 단어표(CSV).

원본: 한국교육과정평가원 '2022 개정 영어과 교육과정 기본 어휘 목록 및 검색 프로그램(KICE Word Lister)' 안내 자료
      (경기도교육청 게시 PDF, data/raw/goe_curriculum_vocab.pdf)
표기: *  = 초등학교 권장 800개
      ** = 중학교 및 고등학교 공통과목 권장 1,200개
      표시 없음 = 그 밖의 과목 권장 1,000개
      ( ) = 대표 파생어,  A / B = 철자 변형

사용법 (내려받은 파일을 다루므로 -I 로 실행):
    python -I scripts/parse_curriculum_vocab.py data/raw/goe_curriculum_vocab.pdf data/vocab/curriculum_basic.csv
"""

import csv
import re
import sys
from collections import Counter
from pathlib import Path

import pymupdf

FIRST_PAGE, LAST_PAGE = 7, 36  # 기본 어휘 목록이 있는 쪽(1부터 셈)
LEVELS = {2: ("mid_high_common", "중·고 공통"), 1: ("elementary", "초등"), 0: ("other", "그 밖의 과목")}
SKIP = re.compile(r"^(- \d+ -|기본 어휘 목록|[A-Z])$")
FORM = re.compile(r"^([A-Za-z][A-Za-z.'\- ]*?)\s*(\*{0,2})$")


def raw_lines(pdf_path):
    doc = pymupdf.open(pdf_path)
    for i in range(FIRST_PAGE - 1, LAST_PAGE):
        for line in doc[i].get_text().splitlines():
            line = line.strip()
            if line and not SKIP.match(line):
                yield line


def join_entries(lines):
    """괄호가 덜 닫혔거나 '/'로 끝난 줄은 다음 줄과 잇는다."""
    entries, buf = [], ""
    for line in lines:
        if buf and (buf.count("(") > buf.count(")") or buf.endswith("/") or line.startswith("(")):
            buf += " " + line
        else:
            if buf:
                entries.append(buf)
            buf = line
    if buf:
        entries.append(buf)
    return entries


def parse_entry(entry):
    head, _, rest = entry.partition("(")
    derived = []
    if rest:
        inner = rest.rsplit(")", 1)[0]
        derived = [d.strip() for d in inner.split(",") if d.strip()]
    forms = []
    for part in head.split("/"):
        part = part.strip()
        if not part:
            continue
        m = FORM.match(part)
        if not m:
            raise ValueError(f"해석할 수 없는 항목: {entry!r}")
        forms.append((m.group(1).strip(), len(m.group(2))))
    if not forms:
        raise ValueError(f"표제어가 없는 항목: {entry!r}")
    return forms, derived


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    pdf_path, out_path = Path(sys.argv[1]), Path(sys.argv[2])

    rows, errors = [], []
    for entry in join_entries(raw_lines(pdf_path)):
        try:
            forms, derived = parse_entry(entry)
        except ValueError as e:
            errors.append(str(e))
            continue
        headword, stars = forms[0]
        code, label = LEVELS[stars]
        rows.append({
            "headword": headword,
            "variants": " / ".join(f for f, _ in forms[1:]),
            "level": code,
            "level_ko": label,
            "derived": ", ".join(derived),
            "source_entry": entry,
        })

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)

    counts = Counter(r["level"] for r in rows)
    dupes = [w for w, n in Counter(r["headword"].lower() for r in rows).items() if n > 1]
    print(f"표제어 {len(rows)}개 → {out_path}")
    print(f"  초등(*) {counts['elementary']} / 중·고 공통(**) {counts['mid_high_common']} / 그 밖(표시 없음) {counts['other']}")
    print(f"  철자 변형 있음 {sum(1 for r in rows if r['variants'])}, 파생어 있음 {sum(1 for r in rows if r['derived'])}")
    if dupes:
        print(f"  중복 표제어 {len(dupes)}개: {', '.join(dupes[:20])}")
    if errors:
        print(f"  해석 실패 {len(errors)}개:")
        for e in errors[:30]:
            print(f"    {e}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
