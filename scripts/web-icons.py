"""Icons of the web app, drawn from apps/studio/public/icon.svg. Needs Pillow:
python scripts/web-icons.py
"""

import re
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

PUBLIC = Path(__file__).parent.parent / "apps/studio/public"
svg = (PUBLIC / "icon.svg").read_text(encoding="utf8")
tx, ty, k = map(
    float, re.search(r"translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)", svg).groups()
)
path = re.search(r' d="([^"]+)"', svg).group(1)
ground, ink = re.findall(r'fill="(#[0-9a-f]+)"', svg)
FINE = 8


def outlines(d):
    """The path as polygons; curves in short straight pieces."""
    tokens = re.findall(r"[MLHVCQZ]|-?[\d.]+", d)
    shapes, now, at, i, cmd = [], [], (0.0, 0.0), 0, ""
    while i < len(tokens):
        if tokens[i].isalpha():
            cmd = tokens[i]
            i += 1
            if cmd == "Z":
                shapes.append(now)
                now = []
                continue
        count = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "Q": 4}[cmd]
        n = [float(t) for t in tokens[i : i + count]]
        i += count
        if cmd == "H":
            points = [(n[0], at[1])]
        elif cmd == "V":
            points = [(at[0], n[0])]
        else:
            points = list(zip(n[::2], n[1::2]))
        if cmd in "CQ":
            ctrl, points = [at, *points], []
            for step in range(1, 17):
                row, t = ctrl, step / 16
                while len(row) > 1:
                    row = [
                        (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
                        for a, b in zip(row, row[1:])
                    ]
                points.append(row[0])
        now += points
        at = points[-1]
        if cmd == "M":
            cmd = "L"
    return shapes


def draw(size, corner, scale=1.0):
    full = size * FINE
    u = full / 64
    glyph = Image.new("1", (full, full))
    for shape in outlines(path):
        part = Image.new("1", (full, full))
        points = [
            ((32 + (tx + x * k - 32) * scale) * u, (32 + (ty + y * k - 32) * scale) * u)
            for x, y in shape
        ]
        ImageDraw.Draw(part).polygon(points, fill=1)
        glyph = ImageChops.logical_xor(glyph, part)
    mask = Image.new("L", (full, full))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, full - 1, full - 1), corner * u, fill=255)
    icon = Image.new("RGBA", (full, full), ground)
    icon.paste(ink, mask=glyph.convert("L"))
    icon.putalpha(mask)
    return icon.resize((size, size), Image.LANCZOS)


for size in (192, 512):
    draw(size, 14).save(PUBLIC / f"icon-{size}.png", optimize=True)
# Android cuts these to its own shape and iOS rounds them, so the ground goes to the edge.
draw(512, 0, 0.86).save(PUBLIC / "icon-maskable-512.png", optimize=True)
draw(180, 0, 0.92).convert("RGB").save(PUBLIC / "apple-touch-icon.png", optimize=True)
