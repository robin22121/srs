"""카드 예문·고리 문장이 수능 기출 원문과 겹치는지 검사(8단어 연속 일치).

입력: 카드 JSONL, data/raw/csat/manifest.csv 에 적힌 PDF (count_csat_freq.py 와 같은 방식으로 읽음)
산출: 표준출력만. 일치마다 "word | field | 일치한 8단어", 끝에 검사 문장 수·일치 수.
      일치가 있으면 종료 코드 1. PDF 추출 텍스트는 메모리에서만 쓰고 파일로 남기지 않는다(저작권).
규칙: 소문자화, 알파벳 아닌 문자는 공백(’ 와 U+FFFD 는 아포스트로피로 보고 지움), 공백 하나로.
      검사 대상은 examples[].en 과 hooks[].text 중 글자의 50% 이상이 ASCII 알파벳인 것.

사용법 (내려받은 파일을 다루므로 -I 로 실행):
    python -I scripts/check_overlap.py cards.jsonl
"""

import csv
import json
import re
import sys
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw" / "csat"
N = 8
APOS = re.compile("['’�]")


def normalize(text):
    text = APOS.sub("", text.lower())
    return re.sub("[^a-z]+", " ", text).split()


def read_words(pdf_path):
    """PDF 한 개 → 정규화된 단어 목록(홀수형·짝수형 중복은 앞 형만)."""
    with pymupdf.open(pdf_path) as doc:
        pages = [page.get_text() for page in doc]
    for i in range(1, len(pages)):
        if pages[i][:60] == pages[0][:60]:
            pages = pages[:i]
            break
    return normalize(" ".join(pages))


def shingles(words):
    return {" ".join(words[i:i + N]) for i in range(len(words) - N + 1)}


def mostly_english(text):
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return False
    return sum(1 for c in letters if c.isascii()) / len(letters) >= 0.5


def build_corpus():
    with open(RAW_DIR / "manifest.csv", encoding="utf-8-sig", newline="") as f:
        manifest = list(csv.DictReader(f))
    corpus = set()
    for row in manifest:
        corpus |= shingles(read_words(RAW_DIR / row["file_name"]))
    return corpus


def card_texts(card):
    for i, e in enumerate(card.get("examples") or [], 1):
        if isinstance(e, dict) and isinstance(e.get("en"), str):
            yield f"examples[{i}].en", e["en"]
    for i, h in enumerate(card.get("hooks") or [], 1):
        if isinstance(h, dict) and isinstance(h.get("text"), str) and mostly_english(h["text"]):
            yield f"hooks[{i}].text", h["text"]


def find_matches(corpus, text):
    w = normalize(text)
    grams = (" ".join(w[i:i + N]) for i in range(len(w) - N + 1))
    return [g for g in grams if g in corpus]


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    corpus = build_corpus()
    print(f"기출 8단어 조각 {len(corpus)}개")
    checked = matched = 0
    with open(sys.argv[1], encoding="utf-8-sig") as f:
        for line in f:
            if not line.strip():
                continue
            card = json.loads(line)
            for field, text in card_texts(card):
                checked += 1
                for m in find_matches(corpus, text):
                    matched += 1
                    print(f"{card.get('word')} | {field} | {m}")
    print(f"검사 문장 {checked}개, 일치 {matched}건")
    sys.exit(1 if matched else 0)


if __name__ == "__main__":
    main()
