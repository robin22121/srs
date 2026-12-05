"""고등학생 표본 검증(fable 결정 14번) 인쇄용 시험지 만들기.

입력: content/english/league_import/sample-030.jsonl (리그 표본 30장 — 첫 고리가 판정을 거친 카드)
출력: docs/hs-test/ 아래
  - sheets.html      인쇄용: 학습지 A, 학습지 B, 다음 날 시험지(인쇄하면 쪽이 나뉨)
  - scoring.csv      채점표 틀(학생 번호 × 단어)
  - assignment.csv   단어별 묶음(A의 고리 쪽 15 / B의 고리 쪽 15)
사용법: python3 -I tools/content/hs_test_sheets.py
"""
import csv
import html
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "content/english/league_import/sample-030.jsonl"
OUT = ROOT / "docs/hs-test"

cards = [json.loads(l) for l in SRC.read_text(encoding="utf-8").splitlines() if l.strip()]
assert len(cards) == 30, len(cards)

# 묶음 나누기: 단어 순서대로 번갈아(앞뒤 난이도가 한쪽에 몰리지 않게) X·Y 15개씩.
group_x = [c for i, c in enumerate(cards) if i % 2 == 0]
group_y = [c for i, c in enumerate(cards) if i % 2 == 1]
# 학습지 A: X는 고리, Y는 뜻만 / 학습지 B: 반대. 학생 번호 홀수 = A, 짝수 = B.


def meaning(c):
    return ", ".join(c["meanings"])


def hook_line(c):
    return c["hooks"][0]["text"]


def study_sheet(title, with_hook, without_hook):
    rows = []
    items = [(c, True) for c in with_hook] + [(c, False) for c in without_hook]
    random.Random(title).shuffle(items)  # 고리 카드와 뜻만 카드를 섞어 놓는다(고정 씨앗)
    for n, (c, hooked) in enumerate(items, 1):
        extra = f'<div class="hook">{html.escape(hook_line(c))}</div>' if hooked else ""
        rows.append(
            f'<tr><td class="n">{n}</td><td class="w">{html.escape(c["word"])}</td>'
            f'<td><div class="m">{html.escape(c["pos"])} · {html.escape(meaning(c))}</div>{extra}</td>'
            f'<td class="k">□</td></tr>'
        )
    return f"""<section><h1>{title}</h1>
<p class="g">이미 뜻을 아는 단어는 오른쪽 칸에 ✓ 표시만 해 주세요(채점에서 뺍니다). 나머지는 10분 동안 읽고 외워 보세요. 내일 뜻을 묻습니다.</p>
<table><tr><th>#</th><th>단어</th><th>뜻 (그리고 외우는 고리)</th><th>이미 앎</th></tr>{''.join(rows)}</table></section>"""


def test_sheet():
    items = list(cards)
    random.Random("next-day").shuffle(items)
    rows = "".join(f'<tr><td class="n">{n}</td><td class="w">{html.escape(c["word"])}</td><td class="blank"></td></tr>' for n, c in enumerate(items, 1))
    return f"""<section><h1>다음 날 시험지</h1>
<p class="g">학생 번호: ______ · 단어마다 생각나는 우리말 뜻을 쓰세요. 모르면 비워 두세요. 시간 10분.</p>
<table><tr><th>#</th><th>단어</th><th>뜻</th></tr>{rows}</table></section>"""


CSS = """body{font-family:'Pretendard','Apple SD Gothic Neo',sans-serif;font-size:14px;margin:24px}
section{page-break-after:always}h1{font-size:20px}p.g{color:#444}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:6px 8px;vertical-align:top}
td.n{width:28px;text-align:center}td.w{width:130px;font-weight:700;font-size:16px}td.k{width:60px;text-align:center}
.m{font-weight:600}.hook{margin-top:4px;color:#205a43}td.blank{height:28px}"""

OUT.mkdir(parents=True, exist_ok=True)
(OUT / "sheets.html").write_text(
    f"<!doctype html><meta charset='utf-8'><title>고등학생 표본 검증 시험지</title><style>{CSS}</style>"
    + study_sheet("학습지 A (학생 번호 홀수)", group_x, group_y)
    + study_sheet("학습지 B (학생 번호 짝수)", group_y, group_x)
    + test_sheet(),
    encoding="utf-8",
)
with open(OUT / "assignment.csv", "w", encoding="utf-8", newline="") as f:
    w = csv.writer(f)
    w.writerow(["word", "group", "hook_on_sheet", "first_hook"])
    for c in group_x:
        w.writerow([c["word"], "X", "A", hook_line(c)])
    for c in group_y:
        w.writerow([c["word"], "Y", "B", hook_line(c)])
with open(OUT / "scoring.csv", "w", encoding="utf-8", newline="") as f:
    w = csv.writer(f)
    w.writerow(["student", "sheet", "word", "already_known", "correct(1/0)", "note"])
    for s in range(1, 11):
        for c in cards:
            w.writerow([s, "A" if s % 2 else "B", c["word"], "", "", ""])
print("written", OUT)
