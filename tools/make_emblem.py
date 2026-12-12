#!/usr/bin/env python3
"""Generate the Anaconda Arena emblem (SVG) and the PWA icons (PNG).

The mark is a coiled anaconda inside a circular seal.  Both outputs are
built from the same geometry so the icon always matches the logo.
"""
import math
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets")
os.makedirs(OUT, exist_ok=True)

CX = CY = 100.0
T = 3.1 * 2 * math.pi
B = math.log(10.0) / T
R0 = 6.0
N = 420
A0 = -math.pi / 2


def spiral():
    pts = []
    for i in range(N):
        t = T * i / (N - 1)
        r = R0 * math.exp(B * t)
        a = A0 + t
        w = 2.0 + 12.6 * (i / (N - 1)) ** 1.15
        pts.append((CX + r * math.cos(a), CY + r * math.sin(a), w))
    return pts


def outline(pts):
    left, right = [], []
    for i, (x, y, w) in enumerate(pts):
        j = min(i + 1, len(pts) - 1)
        k = max(i - 1, 0)
        tx, ty = pts[j][0] - pts[k][0], pts[j][1] - pts[k][1]
        ln = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / ln, tx / ln
        left.append((x + nx * w / 2, y + ny * w / 2))
        right.append((x - nx * w / 2, y - ny * w / 2))
    return left + right[::-1]


def ellipse_pts(cx, cy, rx, ry, angle, n=64):
    ca, sa = math.cos(angle), math.sin(angle)
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        x, y = rx * math.cos(a), ry * math.sin(a)
        out.append((cx + x * ca - y * sa, cy + x * sa + y * ca))
    return out


def head_geometry(pts):
    x, y, w = pts[-1]
    k = len(pts) - 6
    tx, ty = x - pts[k][0], y - pts[k][1]
    ln = math.hypot(tx, ty) or 1.0
    tx, ty = tx / ln, ty / ln
    ang = math.atan2(ty, tx)
    hx, hy = x + tx * 7.0, y + ty * 7.0
    head = ellipse_pts(hx, hy, 15.6, 9.6, ang)
    nx, ny = -ty, tx
    eye_l = (hx + tx * 3.2 + nx * 4.0, hy + ty * 3.2 + ny * 4.0)
    eye_r = (hx + tx * 3.2 - nx * 4.0, hy + ty * 3.2 - ny * 4.0)
    tip = (hx + tx * 14.6, hy + ty * 14.6)
    t1 = (tip[0] + tx * 5 + nx * 4, tip[1] + ty * 5 + ny * 4)
    t2 = (tip[0] + tx * 5 - nx * 4, tip[1] + ty * 5 - ny * 4)
    return head, eye_l, eye_r, (hx, hy), tip, (t1, t2), (nx, ny), (tx, ty)


def stripes(pts):
    out = []
    for i in range(6, len(pts) - 10, 9):
        x, y, w = pts[i]
        j = min(i + 1, len(pts) - 1)
        k = max(i - 1, 0)
        tx, ty = pts[j][0] - pts[k][0], pts[j][1] - pts[k][1]
        ln = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / ln, tx / ln
        h = w * 0.42
        out.append(((x - nx * h, y - ny * h), (x + nx * h, y + ny * h)))
    return out


PTS = spiral()
BODY = outline(PTS)
HEAD, EYE_L, EYE_R, HEAD_C, TIP, TONGUE, NORM, TAN = head_geometry(PTS)
STRIPES = stripes(PTS)


def svg():
    body_d = "M " + " L ".join(f"{x:.1f},{y:.1f}" for x, y in BODY) + " Z"
    head_ang = math.degrees(math.atan2(TAN[1], TAN[0]))
    ticks = []
    for i in range(72):
        a = 2 * math.pi * i / 72
        r1, r2 = 86.0, 90.0
        ticks.append(
            f'<line x1="{CX + r1 * math.cos(a):.1f}" y1="{CY + r1 * math.sin(a):.1f}"'
            f' x2="{CX + r2 * math.cos(a):.1f}" y2="{CY + r2 * math.sin(a):.1f}"'
            f' stroke="#2fe08a" stroke-opacity="0.28" stroke-width="1"/>'
        )
    stripes_svg = "\n    ".join(
        f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}"'
        f' stroke="#eafff5" stroke-opacity="0.10" stroke-width="1.6"/>' for a, b in STRIPES
    )
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200" role="img" aria-label="Anaconda Arena">
  <defs>
    <radialGradient id="bg" cx="50%" cy="42%" r="62%">
      <stop offset="0" stop-color="#0e2b25"/>
      <stop offset="0.62" stop-color="#07141a"/>
      <stop offset="1" stop-color="#040a0f"/>
    </radialGradient>
    <linearGradient id="skin" x1="18%" y1="8%" x2="82%" y2="92%">
      <stop offset="0" stop-color="#7dffc4"/>
      <stop offset="0.42" stop-color="#18bd6d"/>
      <stop offset="1" stop-color="#04502f"/>
    </linearGradient>
    <linearGradient id="seal" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0" stop-color="#45d6ff"/>
      <stop offset="0.55" stop-color="#2fe08a"/>
      <stop offset="1" stop-color="#0e7f9c"/>
    </linearGradient>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="2.6" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>

  <circle cx="100" cy="100" r="98" fill="url(#bg)"/>
  <circle cx="100" cy="100" r="94" fill="none" stroke="url(#seal)" stroke-width="3"/>
  <circle cx="100" cy="100" r="84" fill="none" stroke="#2fe08a" stroke-opacity="0.16" stroke-width="1"/>
  {chr(10).join('    ' + t for t in ticks)}

  <g filter="url(#soft)">
    <path d="{body_d}" fill="url(#skin)"/>
    {stripes_svg}
    <polygon points="{' '.join(f'{x:.1f},{y:.1f}' for x, y in HEAD)}" fill="url(#skin)"/>
  </g>

  <circle cx="{EYE_L[0]:.1f}" cy="{EYE_L[1]:.1f}" r="2.9" fill="#04140f"/>
  <circle cx="{EYE_R[0]:.1f}" cy="{EYE_R[1]:.1f}" r="2.9" fill="#04140f"/>
  <circle cx="{EYE_L[0] - 0.7:.1f}" cy="{EYE_L[1] - 0.8:.1f}" r="0.9" fill="#b9ffe0"/>
  <circle cx="{EYE_R[0] - 0.7:.1f}" cy="{EYE_R[1] - 0.8:.1f}" r="0.9" fill="#b9ffe0"/>
  <path d="M {TIP[0]:.1f},{TIP[1]:.1f} L {TONGUE[0][0]:.1f},{TONGUE[0][1]:.1f} M {TIP[0]:.1f},{TIP[1]:.1f} L {TONGUE[1][0]:.1f},{TONGUE[1][1]:.1f}"
        stroke="#ff5470" stroke-width="1.6" stroke-linecap="round" fill="none"/>
</svg>
'''


def render(size, scale=1.0, bleed=False):
    ss = 4
    S = size * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    k = S / 200.0

    def P(pt):
        return ((pt[0] - 100) * scale * k + S / 2, (pt[1] - 100) * scale * k + S / 2)

    bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bgd = ImageDraw.Draw(bg)
    R = 98 * scale * k
    for i in range(int(R), 0, -1):
        f = i / R
        col = (
            int(14 * (1 - f) + 4 * f),
            int(43 * (1 - f) + 10 * f),
            int(37 * (1 - f) + 15 * f),
            255,
        )
        bgd.ellipse([S / 2 - i, S / 2 - i, S / 2 + i, S / 2 + i], fill=col)
    if bleed:
        img.paste(bg, (0, 0), bg)
    else:
        img.paste(bg, (0, 0), bg)

    d = ImageDraw.Draw(img)
    d.ellipse([P((100 - 94, 100 - 94))[0], P((100 - 94, 100 - 94))[1],
               P((100 + 94, 100 + 94))[0], P((100 + 94, 100 + 94))[1]],
              outline=(60, 200, 200, 235), width=max(2, int(3 * scale * k)))

    # body with a diagonal gradient through a mask
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    md.polygon([P(p) for p in BODY], fill=255)
    md.polygon([P(p) for p in HEAD], fill=255)

    grad = Image.new("RGBA", (S, S))
    gd = ImageDraw.Draw(grad)
    for y in range(S):
        for_x = y / S
        r = int(122 * (1 - for_x) + 6 * for_x)
        g = int(255 * (1 - for_x) + 82 * for_x)
        b = int(192 * (1 - for_x) + 51 * for_x)
        gd.line([(0, y), (S, y)], fill=(r, g, b, 255))
    img.paste(grad, (0, 0), mask)

    for a, b in STRIPES:
        d.line([P(a), P(b)], fill=(234, 255, 245, 40), width=max(1, int(1.6 * scale * k)))

    for eye in (EYE_L, EYE_R):
        cx, cy = P(eye)
        rr = 2.5 * scale * k
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(4, 20, 15, 255))

    tip = P(TIP)
    for t in TONGUE:
        d.line([tip, P(t)], fill=(255, 84, 112, 255), width=max(1, int(1.6 * scale * k)))

    return img.resize((size, size), Image.LANCZOS)


with open(os.path.join(OUT, "emblem.svg"), "w", encoding="utf-8") as f:
    f.write(svg())

render(192).save(os.path.join(OUT, "icon-192.png"))
render(512).save(os.path.join(OUT, "icon-512.png"))
render(512, scale=0.78, bleed=True).save(os.path.join(OUT, "icon-512-maskable.png"))
render(180).save(os.path.join(OUT, "icon-180.png"))
print("wrote emblem.svg and icons to", os.path.abspath(OUT))
