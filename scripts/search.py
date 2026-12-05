"""지식베이스 청크 검색 (BM25).

사용법:
    python scripts/search.py "기억의 궁전 장소 경로"
    python scripts/search.py "숫자 변환" --technique consonant_number -k 3

에이전트(RAG)는 search()를 import해서 쓴다. 임베딩 검색은 청크가 충분히 쌓인 뒤 추가한다.
"""

import argparse
import math
import sys
from collections import Counter

from kb_common import iter_all_chunks, tokenize

K1, B = 1.5, 0.75

# 질의 전용 같은 뜻 낱말 묶음(색인은 그대로). 질의에 한 낱말이 있으면 같은 묶음의 나머지를 덧붙인다.
SYNONYMS = [
    ("뜻", "의미"),
    ("소리", "발음"),
    ("외우기", "외우는", "외우", "암기"),
    ("순서", "차례"),
    ("낱말", "단어"),
    ("모양", "형태", "생김새"),
    ("장소", "궁전"),
    ("여러", "복수", "다수"),
]


def expand_query(query):
    extra = []
    for group in SYNONYMS:
        if any(w in query for w in group):
            extra.extend(w for w in group if w not in query)
    return query + " " + " ".join(extra) if extra else query


class Index:
    def __init__(self, chunks):
        self.chunks = chunks
        self.tfs = [Counter(tokenize(c["heading"] + " " + c["text"])) for c in chunks]
        self.lengths = [sum(tf.values()) for tf in self.tfs]
        self.avg_len = (sum(self.lengths) / len(self.lengths)) if chunks else 0
        df = Counter()
        for tf in self.tfs:
            df.update(tf.keys())
        n = len(chunks)
        self.idf = {t: math.log(1 + (n - d + 0.5) / (d + 0.5)) for t, d in df.items()}

    def search(self, query, k=5, technique=None, verified_only=False):
        terms = tokenize(expand_query(query))
        scored = []
        for i, tf in enumerate(self.tfs):
            chunk = self.chunks[i]
            if technique and technique not in chunk["tags"]:
                continue
            if verified_only and not chunk.get("verified", False):
                continue
            score = 0.0
            for t in terms:
                f = tf.get(t)
                if not f:
                    continue
                norm = K1 * (1 - B + B * self.lengths[i] / self.avg_len)
                score += self.idf[t] * f * (K1 + 1) / (f + norm)
            if score > 0:
                scored.append((score, chunk))
        scored.sort(key=lambda sc: -sc[0])
        return scored[:k]


_index = None


def search(query, k=5, technique=None, verified_only=False):
    global _index
    if _index is None:
        _index = Index(list(iter_all_chunks()))
    return _index.search(query, k=k, technique=technique, verified_only=verified_only)


def main():
    parser = argparse.ArgumentParser(description="지식베이스 청크 검색")
    parser.add_argument("query")
    parser.add_argument("-k", type=int, default=5)
    parser.add_argument("--technique", help="이 기법 태그가 붙은 청크만")
    parser.add_argument("--verified-only", action="store_true", help="사진 대조를 마친(verified) 청크만")
    args = parser.parse_args()

    results = search(args.query, k=args.k, technique=args.technique, verified_only=args.verified_only)
    if not results:
        print("결과 없음 (먼저 scripts/ingest.py 로 PDF를 수집했는지 확인하세요)")
        return 1
    for score, c in results:
        if c["page_start"] is None or c["page_end"] is None:
            pages = "?"
        else:
            pages = f"{c['page_start']}" if c["page_start"] == c["page_end"] else f"{c['page_start']}-{c['page_end']}"
        mark = "✓" if c.get("verified", False) else "·"
        print(f"[{score:.2f}] {mark} {c['book_id']} p.{pages} {c['heading']}")
        print(f"    {c['text'][:200]}…")
        print(f"    tags: {c['tags']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
