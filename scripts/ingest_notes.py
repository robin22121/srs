"""판독 노트(md) → 청크(JSONL) 변환.

사용법:
    python scripts/ingest_notes.py

입력: knowledge/books/<book_id>/notes-*.md (+ 같은 폴더의 verified.csv)
출력: knowledge/chunks/<book_id>.notes.jsonl

청크 단위(노트의 절):
  - "파일별 표" 절: 장(章) 단위로 행을 묶어 청크 하나. 같은 쪽의 중복 촬영 행은 text에 한 번만 넣고 images에는 모두 남긴다.
  - "기법·규칙·절차" 절: 소제목(### 또는 **A. …**) 하나 = 청크 하나. 소제목이 없으면 절 전체가 청크 하나.
  - "판독 불가" 절은 청크로 만들지 않는다.
"""

import csv
import json
import re
import sys

from kb_common import BOOKS_DIR, CHUNKS_DIR, load_tag_keywords, tag_text

IMG_RANGE = re.compile(r"(?:IMG_)?(\d{4})\s*[~\-]\s*(?:IMG_)?(\d{4})")
IMG_PREFIXED = re.compile(r"IMG_(\d{4})")
BARE_4 = re.compile(r"(?<![\d.])(\d{4})(?!\d)")
PAGE_CELL = re.compile(r"^\(?\s*(?:약\s*)?[pP]?(\d{1,3})(?:\s*[~\-\u2013\u2014]\s*[pP]?(\d{1,3}))?(?!\d)(?![단장강])")
PAGE_MENTION = re.compile(r"(\d{2,3})\s*(?:[~\-]\s*(\d{2,3}))?\s*쪽")
HEAD_PAGES = re.compile(r"\bp(\d{1,3})(?:\s*[~\-\u2013\u2014]\s*p?(\d{1,3}))?")
CHAPTER = re.compile(r"(?<!\d)(\d{1,2})\s*[장강]")
BOLD_SUB = re.compile(r"^\*\*([A-Z])\.\s*(.+?)\*\*(.*)$")
FILE_RANGE = re.compile(r"notes-IMG_(\d{4})-(\d{4})")


def fmt_img(n):
    return f"IMG_{n:04d}"


def load_verified(book_dir):
    path = book_dir / "verified.csv"
    if not path.exists():
        return set()
    with open(path, encoding="utf-8-sig") as f:
        return {(r.get("image") or "").strip() for r in csv.DictReader(f)}


def split_sections(lines):
    """## 제목 단위로 (제목, 본문 줄들)을 나눈다. 첫 ## 이전 내용은 버린다."""
    sections, cur = [], None
    for line in lines:
        if line.startswith("## "):
            cur = (line[3:].strip(), [])
            sections.append(cur)
        elif cur is not None:
            cur[1].append(line)
    return sections


def cell_images(cell, lo, hi):
    nums = []
    for a, b in IMG_RANGE.findall(cell):
        a, b = int(a), int(b)
        if lo <= a <= b <= hi and b - a < 40:
            nums.extend(range(a, b + 1))
    nums.extend(int(n) for n in IMG_PREFIXED.findall(cell))
    nums.extend(int(n) for n in BARE_4.findall(cell) if lo <= int(n) <= hi)
    return sorted({n for n in nums if lo <= n <= hi})


def cell_pages(cell):
    """쪽 열에서 (시작, 끝)을 읽는다. 숫자가 없거나 '판독 불가'로 시작하면 None."""
    m = PAGE_CELL.match(cell.strip())
    if not m:
        return None
    start = int(m.group(1))
    end = int(m.group(2)) if m.group(2) else start
    if end < start:
        start, end = end, start
    return start, end


def parse_table(body, lo, hi):
    rows = []
    for line in body:
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 4:
            continue
        cells = cells[:3] + [" | ".join(cells[3:])]
        images = cell_images(cells[0], lo, hi)
        if not images:
            continue  # 머리글·구분선
        rows.append({
            "images": images,
            "pages": cell_pages(cells[1]),
            "page_label": cells[1],
            "title": cells[2],
            "content": cells[3],
        })
    return rows


def group_duplicates(rows):
    """쪽 범위가 겹치는 행을 한 묶음으로 본다(중복 촬영). 쪽이 없는 행은 각자 묶음."""
    groups = []
    for row in rows:
        target = None
        if row["pages"]:
            for g in groups:
                if g["pages"] and row["pages"][0] <= g["pages"][1] and g["pages"][0] <= row["pages"][1]:
                    target = g
                    break
        if target is None:
            groups.append({"rows": [row], "pages": row["pages"]})
        else:
            target["rows"].append(row)
            target["pages"] = (min(target["pages"][0], row["pages"][0]),
                               max(target["pages"][1], row["pages"][1]))
    return groups


def table_chunks(rows):
    """장 단위 묶음: [(장 번호 또는 None, [행])]. 장을 못 읽은 행은 직전 행의 장에 붙인다."""
    chapters = []
    for row in rows:
        m = CHAPTER.search(row["title"])
        if m:
            num = int(m.group(1))
            if not chapters or chapters[-1][0] != num:
                chapters.append((num, []))
        elif not chapters:
            chapters.append((None, []))
        chapters[-1][1].append(row)
    return chapters


def split_subsections(body):
    """기법·규칙·절차 절을 소제목별로 쪼갠다. 반환: [(제목, 본문)] — 소제목이 없으면 제목 None."""
    subs, cur = [], None
    pre = []
    for line in body:
        if line.startswith("### "):
            cur = [line[4:].strip(), []]
            subs.append(cur)
            continue
        m = BOLD_SUB.match(line.strip())
        if m:
            cur = [f"{m.group(1)}. {m.group(2).strip()}", []]
            subs.append(cur)
            if m.group(3).strip():
                cur[1].append(m.group(3).strip())
            continue
        (cur[1] if cur else pre).append(line)
    if not subs:
        return [(None, "\n".join(pre).strip())]
    result = [(h, "\n".join(b).strip()) for h, b in subs]
    if "\n".join(pre).strip():
        result[0] = (result[0][0], "\n".join(pre).strip() + "\n" + result[0][1])
    return result


def span(values):
    return (min(values), max(values)) if values else None


def ingest_book(book_dir, tag_keywords):
    book_id = book_dir.name
    verified = load_verified(book_dir)
    chunks = []
    report = []

    def add(heading, text, images, pages):
        text = text.strip()
        chunks.append({
            "id": f"{book_id}-notes-{len(chunks) + 1:04d}",
            "book_id": book_id,
            "page_start": pages[0] if pages else None,
            "page_end": pages[1] if pages else None,
            "heading": heading,
            "text": text,
            "tags": tag_text(heading + " " + text, tag_keywords),
            "source": "notes",
            "images": [fmt_img(n) for n in images],
            "verified": any(fmt_img(n) in verified for n in images),
        })

    for note in sorted(book_dir.glob("notes-*.md")):
        m = FILE_RANGE.search(note.name)
        lo, hi = (int(m.group(1)), int(m.group(2))) if m else (0, 9999)
        lines = note.read_text(encoding="utf-8").splitlines()
        sections = split_sections(lines)

        rows = []
        for title, body in sections:
            if "파일별" in title:
                rows = parse_table(body, lo, hi)
        if not rows:
            print(f"[경고] {note.name}: 파일별 표를 읽지 못했습니다.")
        img_pages = {}
        for r in rows:
            if r["pages"]:
                for n in r["images"]:
                    img_pages[n] = r["pages"]
        file_images = sorted({n for r in rows for n in r["images"]})
        file_pages = span([p for r in rows if r["pages"] for p in r["pages"]])
        if not file_images:
            if FILE_RANGE.search(note.name):
                file_images = list(range(lo, hi + 1))
                print(f"[경고] {note.name}: 표에서 사진 번호를 읽지 못해 파일명 범위로 채웁니다.")
            else:
                print(f"[경고] {note.name}: 파일 전체의 사진 범위를 정할 수 없어 건너뜁니다.")
                continue
        if file_pages is None:
            print(f"[경고] {note.name}: 파일 전체의 쪽 범위를 정할 수 없습니다(쪽은 null로 둠).")

        n_table = n_tech = 0
        chapter_rows = {c: cr for c, cr in table_chunks(rows) if c is not None}
        for title, body in sections:
            if "판독 불가" in title:
                continue
            if "파일별" in title:
                for chapter, crows in table_chunks(rows):
                    label = f"{chapter}장" if chapter is not None else "표지·목차"
                    lines_out, images = [], []
                    for g in group_duplicates(crows):
                        keep = max(g["rows"], key=lambda r: len(r["content"]))
                        for r in g["rows"]:
                            images.extend(r["images"])
                        page = f"{g['pages'][0]}~{g['pages'][1]}쪽" if g["pages"] else "쪽 미상"
                        lines_out.append(f"[{page}] {keep['title']}: {keep['content']}")
                    images = sorted(set(images))
                    pages = span([p for r in crows if r["pages"] for p in r["pages"]]) or file_pages
                    add(f"{label} 쪽별 요약", "\n".join(lines_out), images, pages)
                    n_table += 1
            elif "기법" in title or "규칙" in title:
                for sub_title, sub_body in split_subsections(body):
                    heading = sub_title or title
                    scan = f"{heading}\n{sub_body}"
                    images = cell_images(scan, lo, hi)
                    pages = span([p for n in images if n in img_pages for p in img_pages[n]])
                    head_pages = span([int(x) for a, b in HEAD_PAGES.findall(heading) for x in (a, b) if x])
                    if head_pages and not images:
                        # 제목에 쪽 범위가 있으면(예: "(p14–p15)") 그 쪽에 걸친 사진만 쓴다.
                        images = sorted(n for n, (a, b) in img_pages.items()
                                        if a <= head_pages[1] and head_pages[0] <= b)
                        pages = head_pages if images else pages
                    if pages is None:
                        mentions = [int(x) for a, b in PAGE_MENTION.findall(scan) for x in (a, b) if x]
                        mentions = [x for x in mentions if 10 <= x <= 400]
                        pages = span(mentions)
                    if not images:
                        # 사진 번호가 없으면 제목에 적힌 장의 표 행을 따른다.
                        cm = CHAPTER.search(heading)
                        crows = chapter_rows.get(int(cm.group(1))) if cm else None
                        if crows:
                            images = sorted({n for r in crows for n in r["images"]})
                            pages = pages or span([p for r in crows if r["pages"] for p in r["pages"]])
                    add(f"{heading}", sub_body, images or file_images, pages or file_pages)
                    n_tech += 1
            else:
                print(f"[경고] {note.name}: 처리하지 않는 절 '{title}'")
        report.append((note.name, n_table, n_tech))
    return book_id, chunks, report


def main():
    tag_keywords = load_tag_keywords()
    book_dirs = [d for d in sorted(BOOKS_DIR.iterdir()) if d.is_dir() and list(d.glob("notes-*.md"))]
    if not book_dirs:
        print(f"판독 노트가 없습니다: {BOOKS_DIR}/<book_id>/notes-*.md")
        return 1
    CHUNKS_DIR.mkdir(parents=True, exist_ok=True)
    for book_dir in book_dirs:
        book_id, chunks, report = ingest_book(book_dir, tag_keywords)
        out = CHUNKS_DIR / f"{book_id}.notes.jsonl"
        with open(out, "w", encoding="utf-8") as f:
            for c in chunks:
                f.write(json.dumps(c, ensure_ascii=False) + "\n")
        for name, n_table, n_tech in report:
            print(f"  {name}: 표 장 단위 {n_table}개 + 기법 소제목 {n_tech}개")
        empty = sum(1 for c in chunks
                    if not c["images"] or c["page_start"] is None or c["page_end"] is None)
        print(f"{book_id}: 청크 {len(chunks)}개, verified {sum(c['verified'] for c in chunks)}개, "
              f"쪽·사진이 빈 청크 {empty}개 → {out.relative_to(CHUNKS_DIR.parent.parent)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
