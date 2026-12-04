"""knowledge/subjects/*.json → 사람이 읽는 SUBJECTS.md.

사용법: python scripts/render_subjects.py
과목 JSON이 원본이다. SUBJECTS.md는 직접 고치지 않는다.
"""

import sys

from kb_common import SUBJECTS_DIR, TECHNIQUES_JSON, load_json


def main():
    types = load_json(TECHNIQUES_JSON)["target_types"]

    def type_names(spec):
        return " 또는 ".join(types.get(x.strip(), x.strip()) for x in spec.split("또는"))

    out = ["<!-- 자동 생성 — 직접 고치지 않는다 (원본: subjects/<과목>.json, scripts/render_subjects.py) -->", "",
           "# 과목별 암기 베이스", ""]
    for path in sorted(SUBJECTS_DIR.glob("*.json")):
        s = load_json(path)
        out += [
            f"## {s['name_ko']}",
            "",
            f"`{s['id']}` · 상태: {s['status']} · 버전 {s['version']}",
            "",
            f"**세부 영역:** {', '.join(s['subareas'])}",
            "",
            "**흔한 대상과 유형**",
            "",
            "| 대상 | 유형 | 고르는 법 |",
            "| --- | --- | --- |",
            *[f"| {t['pattern']} | {type_names(t['target_type'])} | {t.get('how_to_decide', '-')} |"
              for t in s["typical_targets"]],
            "",
            "**과목 규칙**",
            "",
            *[f"- {r}" for r in s["rules"]],
            "",
            "**추가 검사**",
            "",
            *[f"- {r}" for r in s["extra_checks"]],
            "",
            "**함정**",
            "",
            *[f"- {r}" for r in s["pitfalls"]],
            "",
            "**사실 확인 출처**",
            "",
            *[f"- {r}" for r in s["fact_sources"]],
            "",
        ]
        src = ", ".join(f"{x['book_id']} p.{x['pages']}" for x in s["sources"]) or "도서 대조 전"
        out.append(f"**근거:** {src}")
        if s.get("unverified_basis"):
            out.append(f"\n**미확인 근거:** {s['unverified_basis']}")
        out.append("")

    path = SUBJECTS_DIR / "SUBJECTS.md"
    path.write_text("\n".join(out), encoding="utf-8")
    print(f"→ {path.relative_to(SUBJECTS_DIR.parent.parent)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
