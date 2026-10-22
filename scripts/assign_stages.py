"""영단어 단계(0~3)와 수능 빈출도 ★ 배정.

입력: data/vocab/curriculum_basic.csv, data/vocab/csat_freq.csv, scripts/stage_exceptions.py
산출: data/vocab/word_stages.csv — 열 word, stage, stage_ko, stars, exam_count, total_count,
                                    curriculum_level, family_head, family_rule
      data/vocab/review/family_links.csv — word, family_head, family_rule, exam_count
      data/vocab/review/excluded.csv     — word, reason, exam_count
      (단어와 숫자만 담는다. 문장 없음.)
규칙(작업계획서 2026-10-22-단어-단계-빈출도.md D1~D10):
  기본 어휘 3,000개는 등급 안에서 exam_count 내림(동률 total_count 내림, 알파벳)으로 잘라
  기초 점검 1,500 / 고1 800 / 고2 700 에 넣고, 기본 어휘 밖은 가족이면 머리 단어의 단계를,
  단독어(exam_count>=2)면 상위 300 은 고2, 나머지는 고3 에 둔다.
  ★: exam_count >= 20 → 3, 6~19 → 2, 그 밖 → 1 (가족 단어도 자기 exam_count).

사용법:
    python -I scripts/assign_stages.py
"""

import csv
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stage_exceptions import ABBREV, MANUAL_LINK, NO_LINK  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CURRICULUM = ROOT / "data" / "vocab" / "curriculum_basic.csv"
FREQ = ROOT / "data" / "vocab" / "csat_freq.csv"
OUT = ROOT / "data" / "vocab" / "word_stages.csv"
REVIEW = ROOT / "data" / "vocab" / "review"

STAGE_KO = {0: "기초 점검", 1: "고1 필수", 2: "고2 핵심", 3: "고3·수능 실전"}
MIN_OUTSIDE = 2  # D7: 기본 어휘 밖 단어는 exam_count >= 2 만 싣는다
MID_STAGE0 = 700  # 중·고 공통 상위 700 → 기초 점검, 나머지 500 → 고1
OTHER_STAGE1 = 300  # 그 밖 상위 300 → 고1, 나머지 700 → 고2
OUTSIDE_STAGE2 = 300  # 기본 어휘 밖 단독어 상위 300 → 고2, 나머지 → 고3

PRONOUN = {
    "i": "me my mine myself", "you": "your yours yourself yourselves",
    "he": "him his himself", "she": "her hers herself", "it": "its itself",
    "we": "us our ours ourselves", "they": "them their theirs themselves",
}
COMPARATIVE = {
    "more": ["many", "much"], "most": ["many", "much"],
    "less": ["little"], "least": ["little"],
    "better": ["good"], "best": ["good"], "worse": ["bad"], "worst": ["bad"],
}
# 긴 접미사부터. 기본 어휘 표제어에 닿는 첫 후보를 쓴다.
SUFFIXES = [
    "ation", "ition", "ibility", "ability", "ness", "ment", "tion", "sion", "ship", "hood",
    "less", "ful", "ity", "ive", "ous", "ence", "ance", "able", "ible",
    "ing", "ist", "ly", "er", "or", "al", "ic",
]
ROMAN = re.compile(r"[ivx]+")  # 로마 숫자 조각(iii, xii …)


def key(row):
    """D8 정렬 키: exam_count 내림 → total_count 내림 → 단어 오름."""
    return (-row["exam"], -row["total"], row["word"])


def stars(exam):
    return 3 if exam >= 20 else 2 if exam >= 6 else 1


def stem_forms(stem):
    """어간 복원 후보: 그대로, +e, 겹자음 하나, i→y."""
    out = [stem, stem + "e"]
    if len(stem) > 1 and stem[-1] == stem[-2]:
        out.append(stem[:-1])
    if stem.endswith("i"):
        out.append(stem[:-1] + "y")
    return out


def ie_form(word):
    """-ying → -ie (lying→lie, dying→die). 어간이 3자라 4자 조건에서 따로 뺀다."""
    return word[:-4] + "ie" if word.endswith("ying") else None


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, lineterminator="\r\n")
        w.writerow(header)
        w.writerows(rows)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    curriculum = read_csv(CURRICULUM)
    freq = {}
    for r in read_csv(FREQ):
        freq[r["lemma"].lower()] = (int(r["total_count"]), int(r["exam_count"]))  # 'I' → 'i'

    # --- 1. 기본 어휘 단계 배정 (D1)
    heads = {}  # 소문자 표제어 → 행
    by_level = {"elementary": [], "mid_high_common": [], "other": []}
    for c in curriculum:
        hk = c["headword"].lower()
        total, exam = freq.get(hk, (0, 0))
        row = {"word": c["headword"], "total": total, "exam": exam, "level": c["level"]}
        heads[hk] = row
        by_level[c["level"]].append(row)
    for rows in by_level.values():
        rows.sort(key=key)
    for r in by_level["elementary"]:
        r["stage"] = 0
    for i, r in enumerate(by_level["mid_high_common"]):
        r["stage"] = 0 if i < MID_STAGE0 else 1
    for i, r in enumerate(by_level["other"]):
        r["stage"] = 1 if i < OTHER_STAGE1 else 2

    # --- 2. 기본 어휘 밖 후보 (D7) 와 가족 연결
    variant_of = {}  # variants/derived 열의 단어 → 머리 단어
    for c in curriculum:
        h = c["headword"].lower()
        for v in c["variants"].split(" / "):
            if v.strip():
                variant_of.setdefault(v.strip().lower(), h)
        for d in c["derived"].split(","):
            if d.strip():
                variant_of.setdefault(d.strip().lower(), h)
    pronoun_of = {f: h for h, forms in PRONOUN.items() for f in forms.split() if h in heads}

    outside = sorted(
        ({"word": w, "total": t, "exam": e} for w, (t, e) in freq.items()
         if w not in heads and e >= MIN_OUTSIDE),
        key=key,
    )

    def link(word):
        """표제어 연결(머리 단어 소문자, 규칙) 또는 None. 접미사 규칙은 따로."""
        if word in MANUAL_LINK:
            return MANUAL_LINK[word], "manual"
        v = variant_of.get(word)
        if v and (word, v) not in NO_LINK:
            return v, "derived_col"
        if word in pronoun_of and (word, pronoun_of[word]) not in NO_LINK:
            return pronoun_of[word], "pronoun"
        for h in COMPARATIVE.get(word, []):
            if h in heads:
                return h, "comparative"
        return None

    def suffix_link(word):
        for suf in SUFFIXES:
            if word.endswith(suf) and len(word) > len(suf):
                for cand in stem_forms(word[: -len(suf)]):
                    if len(cand) >= 4 and cand in heads and (word, cand) not in NO_LINK:
                        return cand, "suffix"
                if suf == "ing":
                    cand = ie_form(word)
                    if cand in heads and (word, cand) not in NO_LINK:
                        return cand, "suffix"
        return None

    family, solo, excluded = [], [], []
    for r in outside:
        w = r["word"]
        res = link(w)
        if res is None:
            reason = ""
            if not w.isalpha():
                reason = "nonalpha"
            elif w in ABBREV:
                reason = "abbrev"
            elif len(w) <= 2:
                reason = "short"
            elif ROMAN.fullmatch(w):
                reason = "roman"
            if reason:
                excluded.append([w, reason, r["exam"]])
                continue
            res = suffix_link(w)
        if res:
            r["head"], r["rule"], r["head_key"] = heads[res[0]]["word"], res[1], res[0]
            family.append(r)
        else:
            solo.append(r)

    # 단독어: 상위 300 → 고2, 나머지 → 고3 (solo 는 이미 D8 순)
    for i, r in enumerate(solo):
        r["stage"] = 2 if i < OUTSIDE_STAGE2 else 3
    for r in family:
        r["stage"] = heads[r["head_key"]]["stage"]

    # --- 3. 산출
    all_rows = []
    for r in heads.values():
        all_rows.append({**r, "head": "", "rule": ""})
    for r in family:
        all_rows.append({**r, "level": ""})
    for r in solo:
        all_rows.append({**r, "head": "", "rule": "", "level": ""})
    all_rows.sort(key=lambda r: (r["stage"],) + key(r))
    write_csv(OUT, ["word", "stage", "stage_ko", "stars", "exam_count", "total_count",
                    "curriculum_level", "family_head", "family_rule"],
              [[r["word"], r["stage"], STAGE_KO[r["stage"]], stars(r["exam"]), r["exam"],
                r["total"], r["level"], r["head"], r["rule"]] for r in all_rows])
    write_csv(REVIEW / "family_links.csv", ["word", "family_head", "family_rule", "exam_count"],
              [[r["word"], r["head"], r["rule"], r["exam"]] for r in sorted(family, key=key)])
    excluded.sort(key=lambda x: (-x[2], x[0]))
    write_csv(REVIEW / "excluded.csv", ["word", "reason", "exam_count"], excluded)

    # --- 4. 통계
    print(f"기본 어휘 {len(heads)}개 / 가족 {len(family)}개 / 단독어 {len(solo)}개 / 제외 {len(excluded)}개")
    print("단계별 (기본 어휘 / 가족 / 단독어):")
    for s in range(4):
        n = [sum(1 for r in grp if r["stage"] == s) for grp in (heads.values(), family, solo)]
        print(f"  {s} {STAGE_KO[s]}: {n[0]} / {n[1]} / {n[2]}  (합 {sum(n)})")
    sc = Counter(stars(r["exam"]) for r in all_rows)
    print("★별:", ", ".join(f"★{k}={sc[k]}" for k in (3, 2, 1)))
    rc = Counter(r["rule"] for r in family)
    print("가족 연결 규칙별:", ", ".join(f"{k}={v}" for k, v in sorted(rc.items())))
    ec = Counter(x[1] for x in excluded)
    print("제외 사유별:", ", ".join(f"{k}={v}" for k, v in sorted(ec.items())))
    total_tokens = sum(t for t, _ in freq.values())
    cum = 0
    print("누적 토큰 커버리지 (참고값):")
    for s in range(4):
        cum += sum(r["total"] for r in all_rows if r["stage"] == s)
        print(f"  단계 {s}까지: {cum / total_tokens:.1%}")
    print(f"저장: {OUT}")


if __name__ == "__main__":
    main()
