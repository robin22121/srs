"""영단어 카드 JSONL 형식 검증.

입력: 카드 JSONL (content/english/p1/GENERATION.md 형식), 선택으로 content/english/p1/words.csv
산출: 표준출력만(파일 없음). 오류는 한 줄에 하나 "line N word: message", 끝에 요약.
      오류가 있으면 종료 코드 1.
규칙: 키 집합·뜻 개수·target_type·hooks(기법 13개 id, etymology)·hint가 뜻을 그대로 담지 않기·
      예문 2개(15단어 이하, 표제어 활용형 정확히 한 번)·collocations 3개·nuance·derived 검사.
      --words 를 주면 words.csv 와 대조해 빠진 단어 수를 보고한다.
      --complete 를 함께 주면 빠진 단어·초과 단어·중복을 오류로 센다(없으면 빠진 수만 보고).

사용법:
    python -I scripts/validate_cards.py cards.jsonl
    python -I scripts/validate_cards.py cards.jsonl --words content/english/p1/words.csv --complete
"""

import argparse
import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TECHNIQUES = ROOT / "knowledge" / "techniques" / "techniques.json"
DEFAULT_WORDS = ROOT / "content" / "english" / "p1" / "words.csv"

REQUIRED = ["word", "pos", "meanings", "target_type", "hooks", "hint1", "hint2",
            "examples", "collocations", "nuance", "derived"]
OPTIONAL = ["review", "model", "batch", "roots"]
TARGET_TYPES = {"word_root_visible", "word_root_hidden"}
ETYMOLOGY = {"fact", "mnemonic", "none"}
TOKEN = re.compile(r"[a-z]+(?:'[a-z]+)*")


def forms_of(w):
    """표제어 하나의 활용형 집합(규칙 변화만)."""
    f = {w, w + "s", w + "es", w + "ed", w + "ing", w + "d"}
    if w.endswith("y") and len(w) > 1:
        f |= {w[:-1] + "ies", w[:-1] + "ied"}
    if w.endswith("e"):
        f.add(w[:-1] + "ing")
    if len(w) >= 2 and w[-1] not in "aeiouwxy" and w[-2] in "aeiou":
        f |= {w + w[-1] + "ed", w + w[-1] + "ing"}
    return f


def count_headword(word, text):
    """문장 안 표제어(활용형 포함) 출현 횟수. 여러 단어 표제어는 구 전체, 마지막 단어만 활용 허용."""
    toks = TOKEN.findall(text.lower().replace("’", "'"))
    parts = TOKEN.findall(word.lower())
    if not parts:
        return 0
    head, last = parts[:-1], forms_of(parts[-1])
    n = len(parts)
    return sum(1 for i in range(len(toks) - n + 1)
               if toks[i:i + n - 1] == head and toks[i + n - 1] in last)


def nonempty_str(v):
    return isinstance(v, str) and v.strip() != ""


def check_roots(roots, word):
    """선택 칸 roots: 1~3개 어근, 어근마다 단어 2~4개, 빈 값 없음, 표제어 불포함."""
    if not isinstance(roots, list) or not 1 <= len(roots) <= 3:
        return ["ROOTS_SHAPE: roots 는 1~3개 배열"]
    errs = []
    for r in roots:
        ws = r.get("words") if isinstance(r, dict) else None
        if not isinstance(r, dict) or set(r) != {"root", "gloss", "words"} \
                or not nonempty_str(r["root"]) or not nonempty_str(r["gloss"]) \
                or not isinstance(ws, list) or not 2 <= len(ws) <= 4 \
                or not all(isinstance(w, dict) and set(w) == {"word", "meaning"}
                           and nonempty_str(w["word"]) and nonempty_str(w["meaning"]) for w in ws):
            errs.append("ROOTS_SHAPE: roots 항목은 {root, gloss, words(2~4개 {word, meaning})}, 빈 값 없음")
            continue
        if any(w["word"].strip().lower() == str(word).strip().lower() for w in ws):
            errs.append(f"ROOTS_SELF: roots 에 표제어 '{word}' 가 들어 있음")
    return errs


def check_card(card, tech_ids):
    """카드 하나 → 오류 메시지 목록."""
    errs = []
    keys = set(card)
    missing = [k for k in REQUIRED if k not in keys]
    extra = sorted(keys - set(REQUIRED) - set(OPTIONAL))
    if missing:
        errs.append(f"키 없음: {', '.join(missing)}")
    if extra:
        errs.append(f"허용되지 않은 키: {', '.join(extra)}")
    word = card.get("word")
    if not nonempty_str(word):
        errs.append("word 비어 있음")
        word = ""
    if "pos" in card and not nonempty_str(card["pos"]):
        errs.append("pos 비어 있음")

    meanings = card.get("meanings")
    ok_meanings = []
    if "meanings" in card:
        if not isinstance(meanings, list) or not 1 <= len(meanings) <= 2 \
                or not all(nonempty_str(m) for m in meanings):
            errs.append("meanings 는 비어 있지 않은 문자열 1~2개")
        else:
            ok_meanings = [m.strip() for m in meanings]

    if "target_type" in card and card["target_type"] not in TARGET_TYPES:
        errs.append(f"target_type 값 오류: {card['target_type']!r}")

    hooks = card.get("hooks")
    if "hooks" in card:
        if not isinstance(hooks, list) or not 2 <= len(hooks) <= 3:
            errs.append("hooks 는 2~3개")
        else:
            for i, h in enumerate(hooks, 1):
                if not isinstance(h, dict):
                    errs.append(f"hooks[{i}] 객체 아님")
                    continue
                if h.get("technique") not in tech_ids:
                    errs.append(f"hooks[{i}].technique 오류: {h.get('technique')!r}")
                for k in ("text", "image_prompt"):
                    if not nonempty_str(h.get(k)):
                        errs.append(f"hooks[{i}].{k} 비어 있음")
                if h.get("etymology") not in ETYMOLOGY:
                    errs.append(f"hooks[{i}].etymology 오류: {h.get('etymology')!r}")

    for k in ("hint1", "hint2"):
        if k in card:
            v = card[k]
            if not nonempty_str(v):
                errs.append(f"{k} 비어 있음")
            else:
                for m in ok_meanings:
                    if m in v:
                        errs.append(f"{k} 에 뜻 {m!r} 그대로 들어 있음")

    ex = card.get("examples")
    if "examples" in card:
        if not isinstance(ex, list) or len(ex) != 2:
            errs.append("examples 는 정확히 2개")
        else:
            for i, e in enumerate(ex, 1):
                if not isinstance(e, dict) or not nonempty_str(e.get("en")) \
                        or not nonempty_str(e.get("ko")):
                    errs.append(f"examples[{i}] 는 en·ko 비어 있지 않은 객체여야 함")
                    continue
                n_words = len(e["en"].split())
                if n_words > 15:
                    errs.append(f"examples[{i}].en {n_words}단어 (15 이하)")
                if word:
                    c = count_headword(word, e["en"])
                    if c != 1:
                        errs.append(f"examples[{i}].en 에 표제어 {c}회 (정확히 1회)")

    col = card.get("collocations")
    if "collocations" in card and (not isinstance(col, list) or len(col) != 3
                                   or not all(nonempty_str(c) for c in col)):
        errs.append("collocations 는 비어 있지 않은 문자열 정확히 3개")

    if "nuance" in card and card["nuance"] is not None:
        n = card["nuance"]
        if not isinstance(n, dict) or not isinstance(n.get("synonyms"), list) \
                or len(n["synonyms"]) < 2 or not all(nonempty_str(s) for s in n["synonyms"]) \
                or not nonempty_str(n.get("text")):
            errs.append("nuance 는 null 또는 {synonyms(2개 이상), text}")

    d = card.get("derived")
    if "derived" in card and (not isinstance(d, list) or len(d) > 3
                              or not all(nonempty_str(x) for x in d)):
        errs.append("derived 는 문자열 목록 3개 이하")

    if "roots" in card:
        errs.extend(check_roots(card["roots"], word))
    return errs


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="카드 JSONL 검증")
    ap.add_argument("cards")
    ap.add_argument("--words", nargs="?", const=str(DEFAULT_WORDS), default=None)
    ap.add_argument("--complete", action="store_true")
    args = ap.parse_args()

    tech_ids = {t["id"] for t in json.loads(TECHNIQUES.read_text(encoding="utf-8"))["techniques"]}
    n_err, n_cards, seen = 0, 0, Counter()
    with open(args.cards, encoding="utf-8-sig") as f:
        for ln, line in enumerate(f, 1):
            if not line.strip():
                continue
            n_cards += 1
            try:
                card = json.loads(line)
            except json.JSONDecodeError as e:
                print(f"line {ln} ?: JSON 오류 {e}")
                n_err += 1
                continue
            if not isinstance(card, dict):
                print(f"line {ln} ?: 객체 아님")
                n_err += 1
                continue
            w = card.get("word", "?")
            if isinstance(w, str):
                seen[w] += 1
            for msg in check_card(card, tech_ids):
                print(f"line {ln} {w}: {msg}")
                n_err += 1

    if args.words:
        with open(args.words, encoding="utf-8-sig", newline="") as f:
            expected = [r["word"] for r in csv.DictReader(f)]
        exp = set(expected)
        missing = [w for w in expected if w not in seen]
        extra = sorted(w for w in seen if w not in exp)
        dup = sorted(w for w, c in seen.items() if c > 1)
        print(f"words.csv {len(expected)}개 중 카드 없음 {len(missing)}개")
        if args.complete:
            for w in missing:
                print(f"missing {w}: 카드 없음")
            for w in extra:
                print(f"extra {w}: words.csv 에 없음")
            for w in dup:
                print(f"dup {w}: {seen[w]}회 나옴")
            n_err += len(missing) + len(extra) + len(dup)
    print(f"카드 {n_cards}장, 오류 {n_err}건")
    sys.exit(1 if n_err else 0)


if __name__ == "__main__":
    main()
