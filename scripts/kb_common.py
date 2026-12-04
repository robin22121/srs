"""지식베이스 스크립트 공통 모듈: 경로, JSON 입출력, 토크나이저."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KB = ROOT / "knowledge"
BOOKS_DIR = KB / "books"
BOOKS_CSV = KB / "books.csv"
CHUNKS_DIR = KB / "chunks"
REVIEW_DIR = KB / "review"
TECH_DIR = KB / "techniques"
SUBJECTS_DIR = KB / "subjects"
TECHNIQUES_JSON = TECH_DIR / "techniques.json"
RULES_JSON = TECH_DIR / "selection_rules.json"
NUMBER_TABLES_JSON = TECH_DIR / "number_tables.json"

HANGUL = re.compile(r"[가-힣]+")
LATIN = re.compile(r"[a-z]+")
DIGITS = re.compile(r"\d+")


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def iter_jsonl(path):
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                yield json.loads(line)


def iter_all_chunks():
    if not CHUNKS_DIR.exists():
        return
    for path in sorted(CHUNKS_DIR.glob("*.jsonl")):
        yield from iter_jsonl(path)


def tokenize(text):
    """한국어는 글자 2-gram, 영어는 단어, 숫자는 그대로.

    형태소 분석기 없이도 '기억의궁전'과 '기억의 궁전'이 같은 토큰을 공유하게 한다.
    """
    text = text.lower()
    tokens = []
    for word in HANGUL.findall(text):
        if len(word) == 1:
            tokens.append(word)
        else:
            tokens.extend(word[i:i + 2] for i in range(len(word) - 1))
    tokens.extend(w for w in LATIN.findall(text) if len(w) > 1)
    tokens.extend(DIGITS.findall(text))
    return tokens


def load_tag_keywords():
    techniques = load_json(TECHNIQUES_JSON)["techniques"]
    return {t["id"]: [k.lower() for k in t["keywords"]] for t in techniques}


def tag_text(text, tag_keywords):
    lowered = text.lower()
    scores = {}
    for tech_id, keywords in tag_keywords.items():
        hits = sum(lowered.count(k) for k in keywords)
        if hits:
            scores[tech_id] = hits
    return dict(sorted(scores.items(), key=lambda kv: -kv[1]))
