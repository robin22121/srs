"""기법 카드 초안을 보유 도서와 대조하는 검토 보고서 생성.

사용법: python scripts/build_review.py [-k 6]

출력: knowledge/review/<technique_id>.md
각 보고서에는 카드 초안 요약, 관련도가 높은 도서 청크(쪽 번호 포함), 검토 체크리스트가 들어간다.
검토자는 보고서를 보고 techniques.json의 내용을 고치고 sources에 근거 쪽수를 적는다.
도서 발췌는 내부 검토용이며 앱 콘텐츠나 외부 배포에 쓰지 않는다.
"""

import argparse
import sys

from kb_common import REVIEW_DIR, TECHNIQUES_JSON, iter_all_chunks, load_json
from search import Index

EXCERPT_CHARS = 400


def pages(c):
    return f"p.{c['page_start']}" if c["page_start"] == c["page_end"] else f"p.{c['page_start']}-{c['page_end']}"


def find_evidence(index, tech, k):
    """태그가 붙은 청크를 우선하고, 모자라면 전체에서 검색해 채운다."""
    query = " ".join([tech["name_ko"], tech["name_en"], *tech["keywords"]])
    hits = index.search(query, k=k, technique=tech["id"])
    seen = {c["id"] for _, c in hits}
    if len(hits) < k:
        hits += [(s, c) for s, c in index.search(query, k=k * 2) if c["id"] not in seen][: k - len(hits)]
    return hits


def render(tech, hits):
    lines = [
        f"# 검토: {tech['name_ko']} ({tech['id']})",
        "",
        f"상태: {tech['status']}",
        "",
        "## 카드 초안",
        "",
        f"**원리:** {tech['principle']}",
        "",
        "**절차:**",
        *[f"{i}. {s}" for i, s in enumerate(tech["steps"], 1)],
        "",
        "**예시:**",
        *[f"- [{e['subject']}] {e['target']} — {e['hook']}" for e in tech["examples"]],
        "",
        "## 도서 근거 후보",
        "",
    ]
    if not hits:
        lines += ["관련 청크를 찾지 못했습니다. 도서에 이 기법이 없거나 다른 용어를 쓸 수 있습니다. keywords를 보강해 보세요.", ""]
    for score, c in hits:
        excerpt = c["text"][:EXCERPT_CHARS] + ("…" if len(c["text"]) > EXCERPT_CHARS else "")
        lines += [
            f"### {c['book_id']} {pages(c)} (점수 {score:.1f})",
            f"단원: {c['heading'] or '-'} · 태그: {', '.join(c['tags']) or '-'}",
            "",
            f"> {excerpt}",
            "",
        ]
    lines += [
        "## 검토 체크리스트",
        "",
        "- [ ] 원리 설명이 도서 내용과 어긋나지 않는다",
        "- [ ] 도서에 있는 절차 중 초안에 빠진 단계를 보강했다",
        "- [ ] 도서의 적용 조건·주의점을 not_fits / pitfalls에 반영했다",
        "- [ ] 예시는 새로 만든 것이며 도서 문장을 옮기지 않았다",
        "- [ ] sources에 근거 도서와 쪽수를 적었다 (예: {\"book_id\": \"how_to_remember\", \"pages\": \"45-52\"})",
        "- [ ] status를 approved로 바꿨다",
        "",
    ]
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="기법별 도서 대조 보고서 생성")
    parser.add_argument("-k", type=int, default=6, help="기법당 근거 청크 수")
    args = parser.parse_args()

    chunks = list(iter_all_chunks())
    if not chunks:
        print("청크가 없습니다. 먼저 python scripts/ingest.py 를 실행하세요.")
        return 1
    index = Index(chunks)
    techniques = load_json(TECHNIQUES_JSON)["techniques"]
    REVIEW_DIR.mkdir(parents=True, exist_ok=True)

    summary = ["# 기법 카드 검토 현황", "", "| 기법 | 상태 | 근거 후보 | 태그된 청크 |", "| --- | --- | --- | --- |"]
    for tech in techniques:
        hits = find_evidence(index, tech, args.k)
        (REVIEW_DIR / f"{tech['id']}.md").write_text(render(tech, hits), encoding="utf-8")
        tagged = sum(1 for c in chunks if tech["id"] in c["tags"])
        summary.append(f"| [{tech['name_ko']}]({tech['id']}.md) | {tech['status']} | {len(hits)} | {tagged} |")
    (REVIEW_DIR / "README.md").write_text("\n".join(summary) + "\n", encoding="utf-8")
    print(f"검토 보고서 {len(techniques)}개 → knowledge/review/ (요약: knowledge/review/README.md)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
