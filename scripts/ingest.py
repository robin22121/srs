"""도서 PDF → 청크(JSONL) 변환.

사용법:
    python scripts/ingest.py                 # knowledge/books/*.pdf 전부
    python scripts/ingest.py --books-dir DIR  # 다른 폴더의 PDF

출력: knowledge/chunks/<book_id>.jsonl (한 줄 = 청크 하나)
각 청크에는 쪽 번호와 기법 태그가 붙는다. 텍스트 레이어가 없는 쪽은 OCR 필요 목록으로 보고한다.
"""

import argparse
import csv
import json
import re
import sys
from pathlib import Path

import pymupdf

from kb_common import BOOKS_CSV, BOOKS_DIR, CHUNKS_DIR, TECHNIQUES_JSON, load_json

TARGET_CHARS = 900   # 청크 목표 길이(글자)
MIN_PAGE_CHARS = 30  # 이보다 짧으면 텍스트 레이어가 없는 쪽으로 본다

HEADING = re.compile(
    r"^\s*(제\s*\d+\s*[장부절]|\d+\s*장|part\s*\d+|chapter\s*\d+|prologue|epilogue|프롤로그|에필로그|들어가며|나가며)",
    re.IGNORECASE,
)


def load_books():
    """books.csv의 file 열(또는 파일 이름)로 PDF와 도서 id를 잇는다."""
    books = {}
    if BOOKS_CSV.exists():
        with open(BOOKS_CSV, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                key = (row.get("file") or "").strip() or row["id"].strip()
                books[key] = row
    return books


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


def page_paragraphs(page):
    """PDF 텍스트 블록을 문단으로 본다. 블록 첫 줄이 장 제목이면 따로 떼어 낸다.

    반환: (쪽 전체 텍스트, [(kind, text)]) — kind는 "heading" 또는 "body".
    """
    raw = page.get_text("text")
    items = []
    for block in page.get_text("blocks", sort=True):
        if block[6] != 0:  # 이미지 블록
            continue
        lines = [line.strip() for line in block[4].splitlines() if line.strip()]
        if lines and HEADING.match(lines[0]) and len(lines[0]) < 80:
            items.append(("heading", lines[0]))
            lines = lines[1:]
        # 블록 안의 줄바꿈은 대부분 조판 때문이므로 한 문단으로 잇는다.
        if lines:
            items.append(("body", " ".join(lines)))
    return raw, items


def chunk_book(pdf_path, book_id, tag_keywords):
    doc = pymupdf.open(pdf_path)
    chunks, needs_ocr = [], []
    heading = ""
    buf, buf_start, buf_end = [], None, None

    def flush():
        nonlocal buf, buf_start, buf_end
        if buf:
            text = " ".join(buf)
            chunks.append({
                "id": f"{book_id}-{len(chunks) + 1:04d}",
                "book_id": book_id,
                "page_start": buf_start,
                "page_end": buf_end,
                "heading": heading,
                "text": text,
                "tags": tag_text(text, tag_keywords),
            })
        buf, buf_start, buf_end = [], None, None

    for page_index in range(doc.page_count):
        page_no = page_index + 1
        raw, items = page_paragraphs(doc[page_index])
        if len(raw.strip()) < MIN_PAGE_CHARS:
            needs_ocr.append(page_no)
            continue
        for kind, para in items:
            if kind == "heading":
                flush()
                heading = para
                continue
            if buf and sum(len(p) for p in buf) + len(para) > TARGET_CHARS:
                flush()
            if buf_start is None:
                buf_start = page_no
            buf.append(para)
            buf_end = page_no
    flush()
    return chunks, needs_ocr, doc.page_count


def main():
    parser = argparse.ArgumentParser(description="도서 PDF를 청크로 변환")
    parser.add_argument("--books-dir", default=str(BOOKS_DIR))
    args = parser.parse_args()

    books_dir = Path(args.books_dir)
    pdfs = sorted(books_dir.glob("*.pdf"))
    if not pdfs:
        print(f"PDF가 없습니다: {books_dir}")
        print("knowledge/books/ 에 OCR 처리된 PDF를 넣고, books.csv의 file 열에 파일 이름을 적어 주세요.")
        return 1

    books = load_books()
    tag_keywords = load_tag_keywords()
    CHUNKS_DIR.mkdir(parents=True, exist_ok=True)

    for pdf in pdfs:
        row = books.get(pdf.name) or books.get(pdf.stem)
        book_id = row["id"] if row else pdf.stem
        if not row:
            print(f"[경고] books.csv에 {pdf.name} 이(가) 없어 파일 이름({book_id})을 id로 씁니다.")
        chunks, needs_ocr, page_count = chunk_book(pdf, book_id, tag_keywords)
        out = CHUNKS_DIR / f"{book_id}.jsonl"
        with open(out, "w", encoding="utf-8") as f:
            for chunk in chunks:
                f.write(json.dumps(chunk, ensure_ascii=False) + "\n")
        tagged = sum(1 for c in chunks if c["tags"])
        print(f"{pdf.name}: {page_count}쪽 → 청크 {len(chunks)}개 (태그 있음 {tagged}개) → {out.relative_to(CHUNKS_DIR.parent.parent)}")
        if needs_ocr:
            shown = ", ".join(map(str, needs_ocr[:20])) + (" …" if len(needs_ocr) > 20 else "")
            print(f"  텍스트가 없는 쪽 {len(needs_ocr)}개 (OCR 필요): {shown}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
