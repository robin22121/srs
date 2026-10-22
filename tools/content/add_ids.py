"""일회성: P1 cards.jsonl 에 note id(en:w:<word>, 공백→_)와 hook id(<noteId>#h<n>)를 붙여 되쓴다.
다른 필드·키 순서·직렬화 형식은 그대로. 이미 id 가 있는 줄은 건드리지 않는다(재실행 안전).
사용법: python -I tools/content/add_ids.py content/english/p1/cards.jsonl
"""
import json
import sys

p = sys.argv[1]
raw = open(p, encoding="utf-8", newline="").read()
bom = raw.startswith("﻿")
nl = "\r\n" if "\r\n" in raw else "\n"
out = []
for line in raw.lstrip("﻿").splitlines():
    if not line.strip():
        continue
    c = json.loads(line)
    if "id" in c:
        out.append(line)
        continue
    nid = "en:w:" + c["word"].strip().lower().replace(" ", "_")
    c["hooks"] = [{"id": f"{nid}#h{i}", **h} for i, h in enumerate(c["hooks"], 1)]
    out.append(json.dumps({"id": nid, **c}, ensure_ascii=False))
open(p, "w", encoding="utf-8", newline="").write(("﻿" if bom else "") + nl.join(out) + nl)
print(len(out), "줄, BOM", bom, "줄바꿈", repr(nl))
