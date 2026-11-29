#!/usr/bin/env python3
"""
OPG — app icon generator.

Draws the game's mark (an amber gibbous moon over a dark pine ridge, in the
game's own night palette) and writes every icon file the three native shells
need. Nothing is downloaded; everything here is drawn with PIL.

Outputs:
  platforms/electron/build/icon.png                 1024  (electron-builder: mac/linux)
  platforms/electron/build/icon.ico                 multi-size (electron-builder: win)
  platforms/ios/OPG/Assets.xcassets/AppIcon.appiconset/icon-1024.png
  platforms/android/app/src/main/res/mipmap-*/ic_launcher.png
  platforms/android/app/src/main/res/mipmap-*/ic_launcher_round.png

Usage:  python3 tools/gen_icons.py
"""

from __future__ import annotations

import math
import os

from PIL import Image, ImageDraw, ImageFilter

# ---------------------------------------------------------------- palette ----
# Straight out of the game: see docs/DESIGN.md and index.html.
NIGHT_DEEP = (5, 7, 13)
NIGHT_BLUE = (10, 16, 32)
HORIZON = (24, 34, 58)
AMBER = (255, 177, 59)
AMBER_HOT = (255, 214, 150)
BLOOD = (146, 38, 44)
RIDGE = (6, 9, 17)

SS = 4  # supersample factor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def lerp(a: tuple, b: tuple, t: float) -> tuple:
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def pine(draw: ImageDraw.ImageDraw, x: float, base_y: float, h: float, w: float, fill):
    """A simple three-tier conifer silhouette."""
    draw.line([(x, base_y), (x, base_y - h * 0.22)], fill=fill, width=max(1, int(w * 0.13)))
    for i in range(3):
        ty = base_y - h * (0.18 + 0.27 * i)
        tw = w * (1.0 - 0.26 * i)
        draw.polygon([(x, ty - h * 0.42), (x - tw / 2, ty), (x + tw / 2, ty)], fill=fill)


def build_icon(size: int = 1024) -> Image.Image:
    """Render the mark at `size` px (square, fully opaque)."""
    s = size * SS
    img = Image.new("RGB", (s, s), NIGHT_DEEP)
    d = ImageDraw.Draw(img)

    # --- sky: vertical gradient, deep black-blue at the top easing to a faint
    #     horizon glow near the ridge line.
    horizon_y = int(s * 0.74)
    for y in range(horizon_y):
        t = y / horizon_y
        # ease-in so most of the sky stays very dark
        c = lerp(NIGHT_DEEP, NIGHT_BLUE, t * t)
        if t > 0.72:
            c = lerp(c, HORIZON, (t - 0.72) / 0.28 * 0.55)
        d.line([(0, y), (s, y)], fill=c)

    # --- stars: a sparse, deterministic scatter (no RNG seeds to drift).
    for i in range(70):
        a = i * 2.39996323  # golden-angle walk => even-looking scatter
        sx = (math.sin(a * 3.1) * 0.5 + 0.5) * s
        sy = (math.cos(a * 1.7) * 0.5 + 0.5) * horizon_y * 0.92
        r = s * (0.0016 + 0.0022 * ((i % 5) / 5.0))
        v = 120 + (i * 37) % 110
        d.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(v, v + 8, min(255, v + 26)))

    # --- moon glow: two stacked blurred discs give a cheap but convincing halo.
    mx, my, mr = s * 0.585, s * 0.315, s * 0.185
    glow = Image.new("RGB", (s, s), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for mult, col in ((1.95, (20, 13, 5)), (1.28, (60, 40, 14))):
        rr = mr * mult
        gd.ellipse([mx - rr, my - rr, mx + rr, my + rr], fill=col)
    glow = glow.filter(ImageFilter.GaussianBlur(s * 0.040))
    img = _screen(img, glow)
    d = ImageDraw.Draw(img)

    # --- the moon itself: a clean amber disc with a hot core offset up-left.
    #     (A crescent loses its shape below ~48 px, so the full disc wins.)
    d.ellipse([mx - mr, my - mr, mx + mr, my + mr], fill=AMBER)
    hr = mr * 0.78
    d.ellipse(
        [mx - hr - mr * 0.13, my - hr - mr * 0.13, mx + hr - mr * 0.13, my + hr - mr * 0.13],
        fill=AMBER_HOT,
    )

    # --- ridge: two silhouette bands with conifers, so the mark reads as a
    #     mountain village at night even at 48 px.
    far = [(0, s)]
    for i in range(0, s + 1, max(1, s // 64)):
        t = i / s
        y = horizon_y - s * 0.035 * math.sin(t * math.pi * 1.6) - s * 0.055 * t
        far.append((i, y))
    far.append((s, s))
    d.polygon(far, fill=lerp(RIDGE, HORIZON, 0.30))
    for px, scale in ((0.07, 0.72), (0.20, 0.95), (0.33, 0.62), (0.86, 0.80)):
        x = s * px
        base = horizon_y - s * 0.035 * math.sin(px * math.pi * 1.6) - s * 0.055 * px + s * 0.01
        pine(d, x, base, s * 0.135 * scale, s * 0.085 * scale, lerp(RIDGE, HORIZON, 0.10))

    near_y = int(s * 0.835)
    pts = []
    for i in range(0, s + 1, max(1, s // 64)):
        t = i / s
        pts.append((i, near_y + s * 0.022 * math.cos(t * math.pi * 2.2)))
    d.polygon([(0, s)] + pts + [(s, s)], fill=RIDGE)
    for px, scale in ((0.12, 1.25), (0.26, 0.9), (0.76, 1.1), (0.91, 0.8)):
        x = s * px
        base = near_y + s * 0.022 * math.cos(px * math.pi * 2.2) + s * 0.012
        pine(d, x, base, s * 0.20 * scale, s * 0.125 * scale, (3, 5, 9))

    # --- a lone lit window in the village + the warm pool it throws.
    wx, wy, ww = s * 0.455, s * 0.885, s * 0.030
    pool = Image.new("RGB", (s, s), (0, 0, 0))
    pd = ImageDraw.Draw(pool)
    pr = s * 0.10
    pd.ellipse([wx - pr, wy - pr * 0.55, wx + pr, wy + pr * 0.55], fill=(96, 58, 18))
    pool = pool.filter(ImageFilter.GaussianBlur(s * 0.028))
    img = _screen(img, pool)
    d = ImageDraw.Draw(img)
    d.rectangle([wx - ww / 2, wy - ww * 0.7, wx + ww / 2, wy + ww * 0.7], fill=AMBER_HOT)

    # --- the blood-red horizon band: the game's "survive until dawn" promise,
    #     screened in softly so it glows instead of looking like a drawn line.
    band = Image.new("RGB", (s, s), (0, 0, 0))
    ImageDraw.Draw(band).rectangle(
        [0, horizon_y - s * 0.030, s, horizon_y - s * 0.004], fill=lerp(BLOOD, AMBER, 0.30)
    )
    img = _screen(img, band.filter(ImageFilter.GaussianBlur(s * 0.016)))

    return img.resize((size, size), Image.LANCZOS)


def _screen(base: Image.Image, light: Image.Image) -> Image.Image:
    """Screen-blend `light` over `base` (additive-ish, never clips to white)."""
    from PIL import ImageChops

    return ImageChops.screen(base.convert("RGB"), light.convert("RGB"))


def rounded(img: Image.Image, radius_frac: float) -> Image.Image:
    """Mask `img` to a rounded square with a transparent surround."""
    size = img.size[0]
    mask = Image.new("L", (size * 2, size * 2), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size * 2 - 1, size * 2 - 1], radius=int(size * 2 * radius_frac), fill=255
    )
    mask = mask.resize((size, size), Image.LANCZOS)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def circular(img: Image.Image) -> Image.Image:
    size = img.size[0]
    mask = Image.new("L", (size * 2, size * 2), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size * 2 - 1, size * 2 - 1], fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def write(path: str, img: Image.Image) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)
    print("  wrote", os.path.relpath(path, ROOT))


def main() -> None:
    print("OPG icons:")
    master = build_icon(1024)

    # Electron / electron-builder. A square 1024 png is converted to .icns and
    # .png targets automatically; Windows gets a real multi-size .ico.
    eb = os.path.join(ROOT, "platforms", "electron", "build")
    write(os.path.join(eb, "icon.png"), master)
    master.save(
        os.path.join(eb, "icon.ico"),
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print("  wrote platforms/electron/build/icon.ico")

    # iOS: Xcode 14+ accepts a single 1024 universal icon. Must be opaque, no alpha.
    write(
        os.path.join(
            ROOT, "platforms", "ios", "OPG", "Assets.xcassets", "AppIcon.appiconset", "icon-1024.png"
        ),
        master,
    )

    # Android launcher icons (legacy density buckets + round variant).
    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    res = os.path.join(ROOT, "platforms", "android", "app", "src", "main", "res")
    for name, px in densities.items():
        small = master.resize((px, px), Image.LANCZOS)
        write(os.path.join(res, f"mipmap-{name}", "ic_launcher.png"), rounded(small, 0.18))
        write(os.path.join(res, f"mipmap-{name}", "ic_launcher_round.png"), circular(small))
    # Adaptive icon (API 26+): a 108dp foreground over the flat night colour.
    # The legacy icons above are what older launchers fall back to.
    for name, px in {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}.items():
        write(os.path.join(res, f"mipmap-{name}", "ic_launcher_foreground.png"), _adaptive_fg(px))
    print("done.")


def _adaptive_fg(size: int) -> Image.Image:
    """Adaptive-icon foreground: the mark inset into the 66% safe zone."""
    inner = int(size * 0.62)
    fg = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mark = circular(build_icon(inner))
    fg.paste(mark, ((size - inner) // 2, (size - inner) // 2), mark)
    return fg


if __name__ == "__main__":
    main()
