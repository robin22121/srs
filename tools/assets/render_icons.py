"""One-off: app/assets/images/src/icon.svg -> app icon PNGs. Run: python -I tools/assets/render_icons.py"""
import re
from pathlib import Path
import pymupdf

IMG = Path(__file__).resolve().parents[2] / "app" / "assets" / "images"
SRC = IMG / "src"
polys = re.findall(r"<polygon [^>]*/>", (SRC / "icon.svg").read_text(encoding="utf-8"))
# polys[0:2] ground, [2:12] trunk+tree, [12] shadow, [13:] star
tree, shadow, star = polys[2:12], polys[12:13], polys[13:]
assert len(polys) == 15 and "380,860" in shadow[0]

# tree+star bbox x230-800 y150-900 (incl. shadow), center (515,525); fit 66% safe zone
T = '<g transform="translate(512 512) scale(0.9) translate(-515 -525)">'


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{body}</svg>'


fg = svg(T + "".join(tree + shadow + star) + "</g>")
# 맞닿은 다각형 사이 이음선이 밝은 줄로 비치지 않게 같은 색 테두리를 더한다
STROKE = ' stroke="#000000" stroke-width="2" stroke-linejoin="round"/>'
mono = svg(T + "".join(re.sub(r'fill="#[0-9A-Fa-f]+"', 'fill="#000000"', p)[:-2] + STROKE for p in tree + star) + "</g>")
bg = svg('<rect width="1024" height="1024" fill="#F5F3EE"/>')
(SRC / "icon-foreground.svg").write_text(fg, encoding="utf-8")
(SRC / "icon-monochrome.svg").write_text(mono, encoding="utf-8")
(SRC / "icon-background.svg").write_text(bg, encoding="utf-8")


def render(svgpath, out, size, alpha=True):
    page = pymupdf.open(svgpath)[0]
    z = size / page.rect.width
    page.get_pixmap(matrix=pymupdf.Matrix(z, z), alpha=alpha).save(IMG / out)


render(SRC / "icon.svg", "icon.png", 1024, alpha=False)
render(SRC / "icon-foreground.svg", "android-icon-foreground.png", 1024)
render(SRC / "icon-background.svg", "android-icon-background.png", 1024, alpha=False)
render(SRC / "icon-monochrome.svg", "android-icon-monochrome.png", 1024)
render(SRC / "icon-foreground.svg", "splash-icon.png", 512)
render(SRC / "icon.svg", "favicon.png", 48, alpha=False)
