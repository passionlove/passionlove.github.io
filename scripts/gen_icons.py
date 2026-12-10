#!/usr/bin/env python3
"""Generate PWA icons for the dev toolbox (pure stdlib + Pillow).

Run: python3 scripts/gen_icons.py
Outputs: icons/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon-180.png
"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
FONT = "/System/Library/Fonts/Menlo.ttc"
C1 = (107, 127, 215)   # indigo
C2 = (52, 211, 153)    # mint
GLYPH = "</>"


def gradient(size):
    """Diagonal two-stop gradient."""
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = tuple(round(C1[i] + (C2[i] - C1[i]) * t) for i in range(3))
    return img


def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def make(size, radius_ratio, glyph_ratio, bg="gradient", out=None):
    ss = 4  # supersample for smooth edges
    s = size * ss
    base = gradient(s) if bg == "gradient" else Image.new("RGB", (s, s), bg)

    # soft top-left glow (blurred so no hard edge shows)
    hi = Image.new("L", (s, s), 0)
    ImageDraw.Draw(hi).ellipse([-s * 0.45, -s * 0.85, s * 0.95, s * 0.45], fill=30)
    hi = hi.filter(ImageFilter.GaussianBlur(s * 0.16))
    base = Image.composite(Image.new("RGB", (s, s), (255, 255, 255)), base, hi)

    # glyph
    draw = ImageDraw.Draw(base)
    font = ImageFont.truetype(FONT, int(s * glyph_ratio))
    box = draw.textbbox((0, 0), GLYPH, font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    draw.text(((s - tw) / 2 - box[0], (s - th) / 2 - box[1]), GLYPH, font=font, fill=(255, 255, 255))

    if radius_ratio:
        base = base.convert("RGBA")
        base.putalpha(rounded_mask(s, int(s * radius_ratio)))
        canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        canvas.alpha_composite(base)
        base = canvas
    else:
        base = base.convert("RGBA")

    base.resize((size, size), Image.LANCZOS).save(out)
    print("wrote", out)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    make(192, 0.22, 0.30, out=os.path.join(OUT, "icon-192.png"))
    make(512, 0.22, 0.30, out=os.path.join(OUT, "icon-512.png"))
    # maskable: full-bleed gradient, glyph kept inside the 80% safe zone
    make(512, 0, 0.24, out=os.path.join(OUT, "icon-maskable-512.png"))
    # iOS home-screen icon: square, no transparency, no rounding
    make(180, 0, 0.30, out=os.path.join(OUT, "apple-touch-icon-180.png"))
    make(32, 0.22, 0.34, out=os.path.join(OUT, "favicon-32.png"))
