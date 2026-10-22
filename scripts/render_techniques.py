"""techniques.json + selection_rules.json → 사람이 읽는 TECHNIQUES.md.

사용법: python scripts/render_techniques.py
techniques.json이 원본이다. TECHNIQUES.md는 직접 고치지 않는다.
"""

import sys

from kb_common import RULES_JSON, TECH_DIR, TECHNIQUES_JSON, load_json


def main():
    data = load_json(TECHNIQUES_JSON)
    rules = load_json(RULES_JSON)
    names = {t["id"]: t["name_ko"] for t in data["techniques"]}
    types = data["target_types"]

    out = [
        "# 암기법 기법 헌장 (자동 생성 — techniques.json을 고치세요)",
        "",
        f"버전 {data['version']}. {data['note']}",
        "",
        "## 공통 원칙",
        "",
        *[f"- {p}" for p in data["common_principles"]],
        "",
        "## 대상 유형 → 기법 선택 규칙",
        "",
        "| 대상 유형 | 1순위 | 2순위 | 보조 | 마무리 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for r in rules["rules"]:
        support = ", ".join(names[s] for s in r["support"]) or "-"
        finisher = names.get(r["finisher"], "-") if r["finisher"] else "-"
        out.append(f"| {types[r['target_type']]} | {names[r['primary']]} | {names[r['secondary']]} | {support} | {finisher} |")
    out += ["", rules["lapse_policy"], ""]

    for i, t in enumerate(data["techniques"], 1):
        src = ", ".join(f"{s['book_id']} p.{s['pages']}" for s in t["sources"]) or "도서 대조 전"
        out += [
            f"## {i}. {t['name_ko']} ({t['name_en']})",
            "",
            f"`{t['id']}` · 상태: {t['status']} · 근거: {src}",
            "",
            t["principle"],
            "",
            "**절차**",
            "",
            *[f"{n}. {s}" for n, s in enumerate(t["steps"], 1)],
            "",
            f"**잘 맞는 대상:** {', '.join(types[f] for f in t['fits'])}",
            "",
            f"**안 맞는 대상:** {' / '.join(t['not_fits'])}",
            "",
            "**예시**",
            "",
            *[f"- [{e['subject']}] {e['target']} → {e['hook']}" for e in t["examples"]],
            "",
            f"**힌트:** 1) {t['hint_strategy']['hint1']} · 2) {t['hint_strategy']['hint2']}",
            "",
            f"**품질 기준:** {' / '.join(t['quality_checks'])}",
            "",
        ]
        if t.get("pitfalls"):
            out += [f"**주의:** {' / '.join(t['pitfalls'])}", ""]

    path = TECH_DIR / "TECHNIQUES.md"
    path.write_text("\n".join(out), encoding="utf-8")
    print(f"→ {path.relative_to(TECH_DIR.parent.parent)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
