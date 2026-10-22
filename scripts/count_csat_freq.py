"""수능·모의평가 영어 기출 단어 빈도표(원형 기준).

입력: data/raw/csat/manifest.csv 에 적힌 PDF (fetch_kice_english.py 가 받은 것)
산출: data/vocab/csat_freq.csv — 열 lemma, total_count, exam_count, in_curriculum, curriculum_level
      (원형과 숫자만 담는다. 추출 텍스트는 메모리에서만 쓰고 파일로 남기지 않는다.)
규칙: 영문 알파벳 단어만(아포스트로피 축약은 앞부분만), 소문자화, 한 글자 제외.
      n't 축약의 앞부분(shouldn, didn …)은 원래 조동사로 되돌린다(D4 ②).
      말뭉치 전체에서 소문자로 한 번도 안 나온 단어는 고유명사로 보고 뺀다.
      원형은 simplemma(en) + 보정(D4·D10): 불규칙 과거형 표, 어간 후보 복원
      (simplemma가 만든 원형이 말뭉치에 없으면 -ing/-ed/-es/-s 어간 후보로 대체).
      듣기 대본 PDF 는 같은 회차(exam_id)로 센다.

사용법 (내려받은 파일을 다루므로 -I 로 실행):
    python -I scripts/count_csat_freq.py
"""

import csv
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pymupdf
import simplemma

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw" / "csat"
CURRICULUM = ROOT / "data" / "vocab" / "curriculum_basic.csv"
OUT = ROOT / "data" / "vocab" / "csat_freq.csv"
APOS = "'’�"  # 일부 PDF 는 아포스트로피가 깨져 U+FFFD 로 추출된다
WORD = re.compile(f"[A-Za-z]+(?:[{APOS}]+[A-Za-z]+)*")
MIN_TOKENS = 1500

# n't 축약의 앞부분 → 원래 조동사 (can't 의 앞부분 can 은 그대로)
NT_FRONT = {
    "shouldn": "should", "didn": "did", "doesn": "does", "isn": "is", "aren": "are",
    "wasn": "was", "weren": "were", "couldn": "could", "wouldn": "would",
    "hasn": "has", "haven": "have", "hadn": "had", "mustn": "must", "needn": "need",
    "don": "do", "won": "will",
}

# 불규칙 과거형·과거분사 → 원형. 기본 어휘 표제어·변형이면 쓰지 않는다(found, left, saw …).
IRREGULAR = {}
for _base, _forms in {
    "begin": "began begun", "bend": "bent", "bite": "bitten", "blow": "blew blown",
    "break": "broke broken", "bring": "brought", "build": "built", "buy": "bought",
    "catch": "caught", "choose": "chose chosen", "come": "came", "deal": "dealt",
    "do": "did done", "draw": "drew drawn", "drink": "drank drunk", "drive": "drove driven",
    "eat": "ate eaten", "fall": "fell fallen", "feed": "fed", "feel": "felt",
    "fight": "fought", "find": "found", "fly": "flew flown", "forget": "forgot forgotten",
    "forgive": "forgave forgiven", "freeze": "froze frozen", "get": "got gotten",
    "give": "gave given", "go": "went gone", "grow": "grew grown", "hang": "hung",
    "have": "had", "hear": "heard", "hide": "hid hidden", "hold": "held", "keep": "kept",
    "know": "knew known", "lead": "led", "leave": "left", "lend": "lent", "light": "lit",
    "lose": "lost", "make": "made", "mean": "meant", "meet": "met", "pay": "paid",
    "run": "ran", "ride": "rode ridden", "ring": "rang rung", "rise": "rose risen",
    "say": "said", "see": "saw seen", "sell": "sold", "send": "sent",
    "shake": "shook shaken", "shine": "shone", "shoot": "shot", "sing": "sang sung",
    "sink": "sank sunk", "sit": "sat", "sleep": "slept", "slide": "slid",
    "speak": "spoke spoken", "spend": "spent", "spin": "spun", "stand": "stood",
    "steal": "stole stolen", "stick": "stuck", "strike": "struck", "swear": "swore sworn",
    "swim": "swam swum", "sweep": "swept", "take": "took taken", "teach": "taught",
    "tear": "tore torn", "tell": "told", "think": "thought", "throw": "threw thrown",
    "understand": "understood", "wake": "woke woken", "wear": "wore worn", "win": "won",
    "write": "wrote written", "withdraw": "withdrew withdrawn", "overcome": "overcame",
    "become": "became", "undertake": "undertook undertaken", "forbid": "forbade forbidden",
    "be": "was were been", "lay": "laid", "bind": "bound", "seek": "sought",
    "bear": "bore borne", "burn": "burnt", "learn": "learnt", "lean": "leant",
    "shrink": "shrank shrunk", "spread": "spread", "strive": "strove striven",
    "wind": "wound", "weave": "wove woven", "mistake": "mistook mistaken",
    "overtake": "overtook overtaken", "rebuild": "rebuilt", "retell": "retold",
    "foresee": "foresaw foreseen", "outgrow": "outgrew outgrown", "undergo": "underwent undergone",
}.items():
    for _f in _forms.split():
        if _f != _base:
            IRREGULAR[_f] = _base


def read_tokens(pdf_path):
    """PDF 한 개 → 토큰 목록(대소문자 그대로, 한 글자 제외)."""
    with pymupdf.open(pdf_path) as doc:
        pages = [page.get_text() for page in doc]
    # 홀수형·짝수형이 한 PDF에 이어 붙어 있으면(표지 쪽이 다시 나옴) 앞 형만 센다
    for i in range(1, len(pages)):
        if pages[i][:60] == pages[0][:60]:
            pages = pages[:i]
            break
    tokens = []
    for w in WORD.findall(" ".join(pages)):
        parts = re.split(f"[{APOS}]+", w)
        front = parts[0]
        # n't 축약이면 앞부분을 조동사로 되돌린다 (shouldn't → should, won't → will)
        if len(parts) > 1 and parts[1].lower() == "t" and front.lower() in NT_FRONT:
            mapped = NT_FRONT[front.lower()]
            front = mapped.capitalize() if front[0].isupper() else mapped
        tokens.append(front)
    return [t for t in tokens if len(t) > 1]


def stem_candidates(tok):
    """-ing/-ed/-es/-s 를 뗀 어간 후보(그대로, +e, 겹자음 하나, i→y). 길이 3 이상만."""
    cands = set()
    for suf in ("ing", "ed", "es", "s"):
        if not tok.endswith(suf):
            continue
        stem = tok[: -len(suf)]
        cands.update([stem, stem + "e"])
        if len(stem) > 1 and stem[-1] == stem[-2]:
            cands.add(stem[:-1])
        if stem.endswith("i"):
            cands.add(stem[:-1] + "y")
    return {c for c in cands if len(c) >= 3}


def make_lemmatizer(lower_seen, bare_count, index, headwords):
    """토큰(소문자) → 원형. D4·D10 보정 포함. 결과는 캐시한다."""
    cache = {}

    def lemma_of(tok):
        if tok in cache:
            return cache[tok]
        if tok in IRREGULAR and tok not in index:
            lem = IRREGULAR[tok]
        else:
            lem = simplemma.lemmatize(tok, lang="en")
            if lem != tok and lem not in lower_seen and lem not in index:
                cands = [c for c in stem_candidates(tok) if c in lower_seen]
                if cands:
                    # 기본 어휘 표제어 우선 → 말뭉치 단독 출현 수 → 알파벳 (결정적)
                    lem = min(cands, key=lambda c: (c not in headwords, -bare_count[c], c))
        cache[tok] = lem
        return lem

    return lemma_of


def load_curriculum():
    """소문자 단어(표제어·변형) → (표제어, 단계). 표제어 수도 함께."""
    index, headwords = {}, 0
    with open(CURRICULUM, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            headwords += 1
            forms = [row["headword"]] + [v for v in row["variants"].split(" / ") if v.strip()]
            for form in forms:
                index.setdefault(form.strip().lower(), (row["headword"], row["level"]))
    return index, headwords


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    with open(RAW_DIR / "manifest.csv", encoding="utf-8-sig", newline="") as f:
        manifest = list(csv.DictReader(f))

    per_exam = defaultdict(list)  # exam_id -> 토큰
    for row in manifest:
        per_exam[row["exam_id"]].extend(read_tokens(RAW_DIR / row["file_name"]))

    lower_seen = {t for tokens in per_exam.values() for t in tokens if t.islower()}
    total, exams = Counter(), defaultdict(set)
    index, n_headwords = load_curriculum()
    headwords = {h.lower() for h, _ in index.values()}
    bare_count = Counter(t.lower() for tokens in per_exam.values() for t in tokens
                         if t.lower() in lower_seen)
    lemma_of = make_lemmatizer(lower_seen, bare_count, index, headwords)
    print(f"처리한 회차 {len(per_exam)}개")
    for exam_id in sorted(per_exam):
        tokens = per_exam[exam_id]
        kept = [t.lower() for t in tokens if t.lower() in lower_seen]
        flag = "  <-- 1,500 미만, 텍스트 레이어 확인" if len(kept) < MIN_TOKENS else ""
        print(f"  {exam_id}: 토큰 {len(kept)}{flag}")
        for tok in kept:
            lemma = lemma_of(tok)
            total[lemma] += 1
            exams[lemma].add(exam_id)

    rows = []
    for lemma, count in total.most_common():
        hit = index.get(lemma)
        rows.append([lemma, count, len(exams[lemma]), "Y" if hit else "N", hit[1] if hit else ""])
    with open(OUT, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["lemma", "total_count", "exam_count", "in_curriculum", "curriculum_level"])
        w.writerows(rows)

    appeared = {index[l][0] for l in total if l in index}
    outside = sum(1 for r in rows if r[3] == "N" and r[2] >= 3)
    print(f"총 토큰 {sum(total.values())}, 고유 원형 {len(total)}")
    print(f"기본 어휘 {n_headwords}개 중 기출에 나온 것 {len(appeared)}개")
    print(f"기본 어휘 밖 원형 중 exam_count>=3: {outside}개")
    print("상위 20:", ", ".join(f"{r[0]}({r[1]})" for r in rows[:20]))
    print(f"저장: {OUT}")


if __name__ == "__main__":
    main()
