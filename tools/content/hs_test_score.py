"""고등학생 표본 검증(fable 결정 14번) 채점표 → 통과 여부 계산.

입력: docs/hs-test/scoring.csv (선생님이 채운 채점표), docs/hs-test/assignment.csv (단어별 고리 쪽 학습지)
판정 기준은 docs/hs-test/README.md "판정 (실행 전에 고정)"과 같다.
  - 이미 안다고 표시한 단어(already_known 칸이 비어 있지 않고 0이 아님)는 뺀다.
  - 전체 합계에서 고리 쪽 정답률이 뜻만 쪽보다 20%포인트 이상 높고,
  - 채점한 학생의 3분의 2 이상에서 고리 쪽 정답 수가 뜻만 쪽보다 많으면 통과.
correct 칸이 빈 줄(채점 안 한 줄)은 세지 않는다. 채점한 줄이 하나도 없는 학생은 학생 수에서 뺀다.

사용법: python3 -I tools/content/hs_test_score.py [채점표.csv] [--words 단어별결과.csv]
"""
import csv
import sys
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SCORING = ROOT / "docs/hs-test/scoring.csv"
ASSIGNMENT = ROOT / "docs/hs-test/assignment.csv"

PP_THRESHOLD = 20  # 고리 쪽이 뜻만 쪽보다 높아야 하는 %포인트
STUDENT_SHARE = Fraction(2, 3)  # 고리 쪽이 더 많아야 하는 학생 비율


def truthy(v):
    v = (v or "").strip()
    return v not in ("", "0")


def load_hook_sheet(path=ASSIGNMENT):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return {r["word"].strip(): r["hook_on_sheet"].strip().upper() for r in csv.DictReader(f)}


def correct_column(fieldnames):
    for name in fieldnames:
        if name.strip().startswith("correct"):
            return name
    raise SystemExit("채점표에 correct 칸이 없어요")


def score(rows, hook_sheet):
    """rows: 채점표 줄(dict). 돌려주는 값: 판정에 쓰는 숫자를 담은 dict."""
    rows = list(rows)
    if not rows:
        raise SystemExit("채점표가 비어 있어요")
    ccol = correct_column(rows[0].keys())
    total = {"hook": [0, 0], "plain": [0, 0]}  # [정답, 센 단어]
    students = {}
    words = {}
    problems = []
    for i, r in enumerate(rows, start=2):
        word = (r.get("word") or "").strip()
        sheet = (r.get("sheet") or "").strip().upper()
        student = (r.get("student") or "").strip()
        raw = (r.get(ccol) or "").strip()
        if raw == "":
            continue  # 채점 안 한 줄
        if word not in hook_sheet:
            problems.append(f"{i}행: 표본에 없는 단어 '{word}'")
            continue
        if sheet not in ("A", "B"):
            problems.append(f"{i}행: 학습지가 A/B가 아님 '{sheet}'")
            continue
        if raw not in ("0", "1"):
            problems.append(f"{i}행: correct 칸은 1 또는 0 '{raw}'")
            continue
        if truthy(r.get("already_known")):
            continue
        side = "hook" if hook_sheet[word] == sheet else "plain"
        ok = int(raw)
        total[side][0] += ok
        total[side][1] += 1
        st = students.setdefault(student, {"hook": 0, "plain": 0, "counted": 0})
        st[side] += ok
        st["counted"] += 1
        w = words.setdefault(word, {"hook": [0, 0], "plain": [0, 0]})
        w[side][0] += ok
        w[side][1] += 1

    def rate(pair):
        return pair[0] / pair[1] * 100 if pair[1] else None

    hook_rate, plain_rate = rate(total["hook"]), rate(total["plain"])
    diff = hook_rate - plain_rate if hook_rate is not None and plain_rate is not None else None
    scored = {k: v for k, v in students.items() if v["counted"] > 0}
    more_hook = sum(1 for v in scored.values() if v["hook"] > v["plain"])
    need = STUDENT_SHARE * len(scored)
    cond_rate = diff is not None and diff >= PP_THRESHOLD
    cond_students = len(scored) > 0 and more_hook >= need
    return {
        "total": total,
        "hook_rate": hook_rate,
        "plain_rate": plain_rate,
        "diff": diff,
        "students": scored,
        "more_hook": more_hook,
        "need": need,
        "cond_rate": cond_rate,
        "cond_students": cond_students,
        "passed": cond_rate and cond_students,
        "words": words,
        "problems": problems,
    }


def pct(v):
    return "-" if v is None else f"{v:.0f}%"


def report(res):
    t = res["total"]
    diff_txt = "-" if res["diff"] is None else f"{res['diff']:+.0f}%포인트"
    lines = [
        f"고리 쪽 정답률: {pct(res['hook_rate'])} ({t['hook'][0]}/{t['hook'][1]})",
        f"뜻만 쪽 정답률: {pct(res['plain_rate'])} ({t['plain'][0]}/{t['plain'][1]})",
        f"차이: {diff_txt} (기준 {PP_THRESHOLD}%포인트 이상 → {'충족' if res['cond_rate'] else '미충족'})",
        f"고리 쪽이 더 많은 학생: {res['more_hook']}/{len(res['students'])}명"
        f" (기준 {float(res['need']):.1f}명 이상 → {'충족' if res['cond_students'] else '미충족'})",
        f"판정: {'통과' if res['passed'] else '통과 못 함'}",
    ]
    if res["problems"]:
        lines.append("확인할 줄:")
        lines += [f"  - {p}" for p in res["problems"]]
    return "\n".join(lines)


def write_words(res, path):
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["word", "hook_correct", "hook_counted", "plain_correct", "plain_counted"])
        for word, v in sorted(res["words"].items()):
            w.writerow([word, v["hook"][0], v["hook"][1], v["plain"][0], v["plain"][1]])


def main(argv):
    args = list(argv)
    words_out = None
    if "--words" in args:
        i = args.index("--words")
        words_out = args[i + 1]
        del args[i:i + 2]
    path = Path(args[0]) if args else DEFAULT_SCORING
    with open(path, encoding="utf-8-sig", newline="") as f:
        res = score(csv.DictReader(f), load_hook_sheet())
    print(report(res))
    if words_out:
        write_words(res, words_out)
        print(f"단어별 결과: {words_out}")
    return 0 if res["passed"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
