"""한국교육과정평가원 영어 문제지(+듣기 대본) PDF 수집.

범위: 수능 2017~2026학년도(게시판 1500234), 6·9월 모의평가 2018~2027학년도(게시판 1500236)
산출: data/raw/csat/*.pdf, data/raw/csat/manifest.csv (내부 전용 — 지문 PDF는 배포하지 않는다)
서버 예의: 요청 사이 2초 이상. manifest에 sha256이 있고 파일이 그대로면 다시 받지 않는다.

사용법 (내려받은 파일을 다루므로 -I 로 실행):
    python -I scripts/fetch_kice_english.py
"""

import csv
import hashlib
import html
import io
import re
import sys
import time
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / "raw" / "csat"
MANIFEST = OUT_DIR / "manifest.csv"
FIELDS = ["exam_id", "school_year", "exam_type", "board_id", "board_seq", "file_name",
          "file_seq", "url", "sha256", "bytes", "downloaded_at"]

BASE = "https://www.suneung.re.kr/boardCnts/"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"}
DELAY = 2.5
# 게시판 → (회차 종류 결정 방식, 학년도 범위)
BOARDS = {"1500234": range(2017, 2027), "1500236": range(2018, 2028)}
MONTH_TYPE = {"6월": "mock06", "9월": "mock09"}

ROW = re.compile(r"<tr[^>]*>(.*?)</tr>", re.S)
CELL = re.compile(r"<td[^>]*>(.*?)</td>", re.S)
FILE = re.compile(r"fn_fileDown\('([0-9a-f]+)'\);\" title='([^']*)'")
SEQ = re.compile(r"goView\('\d+','(\d+)'")
TAGS = re.compile(r"<[^>]+>")


def get(url):
    time.sleep(DELAY)
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def parse_rows(page_html, board_id):
    """영어 행만 (exam_id, school_year, exam_type, board_seq, [(file_seq, title)])로."""
    for row in ROW.findall(page_html):
        cells = CELL.findall(row)
        if len(cells) < 6:
            continue
        text = [html.unescape(TAGS.sub("", c)).strip() for c in cells]
        if not text[1].isdigit() or "영어" not in text[2:4]:
            continue
        year = int(text[1])
        if board_id == "1500234":
            etype = "csat"
        elif text[2] in MONTH_TYPE:
            etype = MONTH_TYPE[text[2]]
        else:
            continue
        seq = SEQ.search(row)
        yield (f"{year}-{etype}", year, etype, seq.group(1) if seq else text[0], FILE.findall(row))


def classify(name):
    """PDF 이름 → questions / script / None(정답·해설 등)."""
    if not name.lower().endswith(".pdf") or "정답" in name or "해설" in name:
        return None
    return "script" if "대본" in name or "스크립트" in name else "questions"


def zip_member_name(info):
    """UTF-8 플래그 없는 zip 이름은 cp437로 읽혀 깨지므로 cp949로 되돌린다."""
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode("cp437").decode("cp949")
    except UnicodeError:
        return info.filename


def collect_pdfs(files):
    """첨부 목록 → {종류: (file_seq, 제목, PDF 바이트)}. zip이면 안의 PDF를 메모리에서 꺼낸다."""
    got = {}

    def offer(kind, file_seq, title, data):
        # 문제지가 여럿(홀수형·짝수형 등)이면 '문제지'가 이름에 든 것, 없으면 먼저 나온 것
        if not data.startswith(b"%PDF"):
            return
        if kind not in got or ("문제지" in title and "문제지" not in got[kind][1]):
            got[kind] = (file_seq, title, data)

    for file_seq, title in files:
        low = title.lower()
        if "정답" in title or "음원" in title or low.endswith(".mp3") or title.startswith("듣기평가."):
            continue
        if low.endswith(".pdf"):
            kind = classify(title)
            if kind and (kind not in got):
                offer(kind, file_seq, title, get(f"{BASE}fileDown.do?fileSeq={file_seq}"))
        elif low.endswith(".zip"):
            z = zipfile.ZipFile(io.BytesIO(get(f"{BASE}fileDown.do?fileSeq={file_seq}")))
            for info in z.infolist():
                name = zip_member_name(info)
                kind = classify(name)
                if kind and info.file_size < 30_000_000:
                    offer(kind, file_seq, name, z.read(info))
    return got


def find_exams():
    """두 게시판 목록을 쪽마다 읽어 범위 안 회차를 모은다. 다 찾으면 멈춘다."""
    wanted = set()
    for board_id, years in BOARDS.items():
        types = ["csat"] if board_id == "1500234" else ["mock06", "mock09"]
        wanted |= {f"{y}-{t}" for y in years for t in types}
    found = {}
    for board_id, years in BOARDS.items():
        page, last = 1, 1
        while page <= last:
            url = f"{BASE}list.do?boardID={board_id}&m=0403&s=suneung&page={page}"
            page_html = get(url).decode("utf-8", errors="replace")
            last = max([last] + [int(n) for n in re.findall(r"page=(\d+)&amp;accordionCnts", page_html)])
            for exam_id, year, etype, seq, files in parse_rows(page_html, board_id):
                if year in years and exam_id not in found:
                    found[exam_id] = (year, etype, board_id, seq, files)
            print(f"  {board_id} {page}/{last}쪽 — 찾은 회차 {len(found)}")
            if wanted <= set(found):
                break
            page += 1
    return wanted, found


def read_manifest():
    if not MANIFEST.exists():
        return []
    with open(MANIFEST, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_manifest(rows):
    rows.sort(key=lambda r: (r["exam_id"], r["file_name"]))
    with open(MANIFEST, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = read_manifest()
    done = {r["file_name"]: r for r in rows}
    wanted, found = find_exams()
    problems = {}
    for exam_id in sorted(wanted):
        if exam_id not in found:
            problems[exam_id] = "게시판 목록에서 영어 행을 못 찾음"
            continue
        year, etype, board_id, seq, files = found[exam_id]
        q = f"{exam_id}-questions.pdf"
        if q in done and (OUT_DIR / q).exists() and                 hashlib.sha256((OUT_DIR / q).read_bytes()).hexdigest() == done[q]["sha256"]:
            continue
        got = collect_pdfs(files)
        if "questions" not in got:
            problems[exam_id] = "영어 문제지 PDF 첨부 없음(또는 PDF 아님)"
        for kind, (file_seq, title, data) in got.items():
            name = f"{exam_id}-{kind}.pdf"
            (OUT_DIR / name).write_bytes(data)
            url = f"{BASE}fileDown.do?fileSeq={file_seq}"
            done[name] = {"exam_id": exam_id, "school_year": year, "exam_type": etype,
                          "board_id": board_id, "board_seq": seq, "file_name": name,
                          "file_seq": file_seq, "url": url,
                          "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data),
                          "downloaded_at": datetime.now().isoformat(timespec="seconds")}
            write_manifest(list(done.values()))
            print(f"  받음 {name} ({len(data)/1e6:.1f}MB) ← {title}")
    write_manifest(list(done.values()))

    have = {r["exam_id"] for r in done.values() if r["file_name"].endswith("-questions.pdf")}
    scripts = {r["exam_id"] for r in done.values() if r["file_name"].endswith("-script.pdf")}
    print(f"문제지 확보 {len(have)}/{len(wanted)}회, 듣기 대본 PDF {len(scripts)}회")
    for exam_id in sorted(wanted):
        state = "OK" if exam_id in have else "없음 — " + problems.get(exam_id, "문제지 미확보")
        extra = "" if exam_id in scripts else " (대본 PDF 없음)"
        print(f"  {exam_id}: {state}{extra}")
    total = sum(int(r["bytes"]) for r in done.values())
    print(f"PDF {len(done)}개, {total/1e6:.1f}MB")


if __name__ == "__main__":
    main()
