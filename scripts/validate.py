"""기법 카드·선택 규칙의 구조 검사. 수정할 때마다 실행한다.

사용법: python scripts/validate.py
"""

import csv
import sys

from kb_common import BOOKS_CSV, RULES_JSON, SUBJECTS_DIR, TECHNIQUES_JSON, load_json

REQUIRED = ["id", "name_ko", "name_en", "principle", "steps", "fits", "not_fits",
            "examples", "hint_strategy", "quality_checks", "keywords", "sources", "status"]
STATUSES = {"draft", "approved"}
SUBJECT_REQUIRED = ["id", "name_ko", "subareas", "typical_targets", "rules", "extra_checks",
                    "pitfalls", "fact_sources", "sources", "status", "version"]
SUBJECT_NONEMPTY = ["rules", "extra_checks", "subareas", "fact_sources"]


def validate():
    errors = []
    data = load_json(TECHNIQUES_JSON)
    target_types = set(data["target_types"])
    techniques = data["techniques"]
    ids = [t.get("id") for t in techniques]
    known = set(ids)

    if len(ids) != len(known):
        errors.append("중복된 기법 id가 있습니다.")

    for t in techniques:
        tid = t.get("id", "?")
        for field in REQUIRED:
            if field not in t:
                errors.append(f"{tid}: '{field}' 필드가 없습니다.")
        if t.get("status") not in STATUSES:
            errors.append(f"{tid}: status는 {STATUSES} 중 하나여야 합니다.")
        for fit in t.get("fits", []):
            if fit not in target_types:
                errors.append(f"{tid}: fits의 '{fit}'는 target_types에 없습니다.")
        if not t.get("examples"):
            errors.append(f"{tid}: 예시가 최소 1개 필요합니다.")
        for ex in t.get("examples", []):
            for field in ("subject", "target", "hook"):
                if not ex.get(field):
                    errors.append(f"{tid}: 예시에 '{field}'가 비어 있습니다.")
        for key in ("hint1", "hint2"):
            if not t.get("hint_strategy", {}).get(key):
                errors.append(f"{tid}: hint_strategy.{key}가 비어 있습니다.")
        for rel in t.get("related", []):
            if rel not in known:
                errors.append(f"{tid}: related의 '{rel}'는 없는 기법입니다.")
        if t.get("status") == "approved" and not t.get("sources"):
            errors.append(f"{tid}: approved인데 sources(도서 대조 근거)가 비어 있습니다.")

    rules = load_json(RULES_JSON)["rules"]
    covered = set()
    for r in rules:
        tt = r["target_type"]
        covered.add(tt)
        if tt not in target_types:
            errors.append(f"규칙: target_type '{tt}'가 target_types에 없습니다.")
        for key in ("primary", "secondary", "finisher"):
            if r.get(key) and r[key] not in known:
                errors.append(f"규칙({tt}): {key} '{r[key]}'는 없는 기법입니다.")
        for s in r.get("support", []):
            if s not in known:
                errors.append(f"규칙({tt}): support '{s}'는 없는 기법입니다.")
    for tt in target_types - covered:
        errors.append(f"규칙: target_type '{tt}'에 대한 규칙이 없습니다.")

    return errors, techniques


def validate_subjects(target_types):
    errors = []
    with open(BOOKS_CSV, encoding="utf-8", newline="") as f:
        book_ids = {row["id"] for row in csv.DictReader(f)}
    subjects = []
    for path in sorted(SUBJECTS_DIR.glob("*.json")):
        s = load_json(path)
        subjects.append(s)
        sid = path.stem
        for field in SUBJECT_REQUIRED:
            if field not in s:
                errors.append(f"과목 {sid}: '{field}' 필드가 없습니다.")
        if s.get("id") != sid:
            errors.append(f"과목 {sid}: id '{s.get('id')}'가 파일 이름과 다릅니다.")
        if s.get("status") not in STATUSES:
            errors.append(f"과목 {sid}: status는 {STATUSES} 중 하나여야 합니다.")
        for field in SUBJECT_NONEMPTY:
            if field in s and not s[field]:
                errors.append(f"과목 {sid}: '{field}'가 비어 있습니다.")
        for tgt in s.get("typical_targets", []):
            for tt in (x.strip() for x in tgt.get("target_type", "").split("또는")):
                if tt not in target_types:
                    errors.append(f"과목 {sid}: typical_targets '{tgt.get('pattern')}'의 유형 '{tt}'는 target_types에 없습니다.")
        for src in s.get("sources", []):
            if src.get("book_id") not in book_ids:
                errors.append(f"과목 {sid}: sources의 book_id '{src.get('book_id')}'는 books.csv에 없습니다.")
        if s.get("status") == "approved" and not s.get("sources"):
            errors.append(f"과목 {sid}: approved인데 sources가 비어 있습니다.")
    return errors, subjects


def main():
    errors, techniques = validate()
    target_types = set(load_json(TECHNIQUES_JSON)["target_types"])
    sub_errors, subjects = validate_subjects(target_types)
    errors += sub_errors
    if errors:
        print(f"오류 {len(errors)}개:")
        for e in errors:
            print(f"  - {e}")
        return 1
    drafts = sum(1 for t in techniques if t["status"] == "draft")
    sub_drafts = sum(1 for s in subjects if s["status"] == "draft")
    print(f"통과: 기법 {len(techniques)}개 (draft {drafts}, approved {len(techniques) - drafts})"
          f" · 과목 {len(subjects)}개 (draft {sub_drafts}, approved {len(subjects) - sub_drafts})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
