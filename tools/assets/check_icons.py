import pymupdf
from pathlib import Path

d = Path(__file__).resolve().parents[2] / "app" / "assets" / "images"
for n in ["icon", "android-icon-foreground", "android-icon-background", "android-icon-monochrome", "splash-icon", "favicon"]:
    p = pymupdf.Pixmap(str(d / (n + ".png")))
    s = p.samples
    a = [s[i] for i in range(p.n - 1, len(s), p.n)] if p.alpha else None
    # opaque bbox
    bbox = ""
    if a:
        xs = [i % p.width for i, v in enumerate(a) if v > 0]
        ys = [i // p.width for i, v in enumerate(a) if v > 0]
        bbox = (min(xs), min(ys), max(xs), max(ys))
    print(n, p.width, p.height, "alpha" if p.alpha else "noalpha", (min(a), max(a)) if a else "", bbox, "px0", tuple(s[: p.n]))
