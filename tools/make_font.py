"""Builds media/bags.woff: the status bar bag at six fill levels. Needs: pip install fonttools"""
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

LEVELS = 6  # 0, 20, 40, 60, 80, 100 percent


def rounded(pen, pts, radius, reverse=False):
    pts = list(reversed(pts)) if reverse else pts
    n = len(pts)

    def toward(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = (dx * dx + dy * dy) ** 0.5
        k = min(radius, length / 2) / length
        return round(a[0] + dx * k), round(a[1] + dy * k)

    for i, p in enumerate(pts):
        start, end = toward(p, pts[i - 1]), toward(p, pts[(i + 1) % n])
        pen.moveTo(start) if i == 0 else pen.lineTo(start)
        pen.qCurveTo((round(p[0]), round(p[1])), end)
    pen.closePath()


def body(inset):
    """Bag outline, clockwise from top left, y up."""
    i = inset
    return [(200 + i, 850 - i), (800 - i, 850 - i), (800 - i, 230 + i * .55), (610 - i * .3, 110 + i), (390 + i * .3, 110 + i), (200 + i, 230 + i * .55)]


def liquid(level):
    pts = body(135)
    top, shoulder, bottom = pts[0][1], pts[2][1], pts[3][1]
    y = bottom + (top - bottom) * level
    if y >= shoulder:
        return [(pts[0][0], y), (pts[1][0], y), *pts[2:]]
    k = (y - bottom) / (shoulder - bottom)
    right = pts[3][0] + (pts[2][0] - pts[3][0]) * k
    return [(1000 - right, y), (right, y), pts[3], pts[4]]


def glyph(step):
    pen = TTGlyphPen(None)
    rounded(pen, body(0), 95)
    rounded(pen, body(75), 50, reverse=True)
    rounded(pen, [(420, 960), (580, 960), (580, 850), (420, 850)], 25)
    rounded(pen, [(445, 110), (555, 110), (555, -20), (445, -20)], 20)
    if step:
        rounded(pen, liquid(step / (LEVELS - 1)), 25)
    return pen.glyph()


names = [f"bag{i}" for i in range(LEVELS)]
fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder([".notdef", *names])
fb.setupCharacterMap({0xE001 + i: n for i, n in enumerate(names)})
fb.setupGlyf({".notdef": TTGlyphPen(None).glyph(), **{n: glyph(i) for i, n in enumerate(names)}})
fb.setupHorizontalMetrics({n: (1000, 0) for n in [".notdef", *names]})
fb.setupHorizontalHeader(ascent=960, descent=-40)
fb.setupNameTable({"familyName": "quotadrip", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=960, sTypoDescender=-40, usWinAscent=960, usWinDescent=40)
fb.setupPost()
fb.font.flavor = "woff"
fb.save(Path(__file__).parent.parent / "media" / "bags.woff")
