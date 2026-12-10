#!/usr/bin/env python3
"""为篮球记分牌生成 PWA 图标。

python3 scripts/gen_basketball_icons.py
输出到 icons/：icon-192/512、maskable-512、apple-touch-icon-180、favicon-32
"""
import os
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
C1 = (255, 156, 66)    # 亮橙
C2 = (233, 78, 22)     # 深橙
LINE = (255, 248, 240)


def gradient(size):
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x * 0.35 + y * 0.65) / (size - 1)
            px[x, y] = tuple(round(C1[i] + (C2[i] - C1[i]) * t) for i in range(3))
    return img


def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def draw_ball(draw, size, scale):
    """在 size 画布中央画出篮球线稿，占画布 scale 比例。"""
    r = size * scale / 2
    cx = cy = size / 2
    w = max(2, int(size * 0.021))

    # 中线（竖）
    draw.line([cx, cy - r, cx, cy + r], fill=LINE, width=w)
    # 中线（横）
    draw.line([cx - r, cy, cx + r, cy], fill=LINE, width=w)

    # 两侧弧形缝线（只画各自靠内的一半椭圆弧）
    rx, ry = r * 0.58, r
    for sx, (a0, a1) in ((-1, (270, 450)), (1, (90, 270))):
        ccx = cx + sx * r * 0.78
        draw.arc([ccx - rx, cy - ry, ccx + rx, cy + ry], start=a0, end=a1, fill=LINE, width=w)


def make(size, radius_ratio, ball_scale, out):
    ss = 4
    s = size * ss
    base = gradient(s)

    # 柔和高光
    hi = Image.new("L", (s, s), 0)
    ImageDraw.Draw(hi).ellipse([-s * 0.4, -s * 0.8, s * 0.9, s * 0.4], fill=26)
    hi = hi.filter(ImageFilter.GaussianBlur(s * 0.16))
    base = Image.composite(Image.new("RGB", (s, s), (255, 255, 255)), base, hi)

    # 线稿画在单独图层，用球体圆做遮罩，保证缝线不跑出圆外
    layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw_ball(ImageDraw.Draw(layer), s, ball_scale)

    r = s * ball_scale / 2
    clip = Image.new("L", (s, s), 0)
    ImageDraw.Draw(clip).ellipse([s / 2 - r, s / 2 - r, s / 2 + r, s / 2 + r], fill=255)
    layer.putalpha(Image.composite(layer.getchannel("A"), Image.new("L", (s, s), 0), clip))

    base = Image.alpha_composite(base.convert("RGBA"), layer)

    # 外圈在遮罩之后画，避免被裁掉一半线宽
    r2 = s * ball_scale / 2
    ImageDraw.Draw(base).ellipse(
        [s / 2 - r2, s / 2 - r2, s / 2 + r2, s / 2 + r2],
        outline=LINE, width=max(2, int(s * 0.021)))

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
    make(192, 0.22, 0.72, os.path.join(OUT, "basketball-192.png"))
    make(512, 0.22, 0.72, os.path.join(OUT, "basketball-512.png"))
    make(512, 0, 0.56, os.path.join(OUT, "basketball-maskable-512.png"))
    make(180, 0, 0.72, os.path.join(OUT, "basketball-apple-180.png"))
    make(32, 0.22, 0.78, os.path.join(OUT, "basketball-favicon-32.png"))
