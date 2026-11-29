#!/usr/bin/env python3
"""
OPG — procedural art generator.

Generates EVERY PNG in public/assets/art/ from src/assets.manifest.json.
Pure procedural pixel art: PIL + numpy only, no downloads, no source images.

    python3 tools/gen_art.py            # regenerate everything
    python3 tools/gen_art.py tiles.png  # regenerate a subset (substring match)

Style target: chunky readable pixel art at a 32px tile scale, top-down, authored at
FULL DAYLIGHT brightness (the game's lighting pass darkens it at runtime). Implied
light from the upper-left: a 1px lighter top-left rim, a 1px darker bottom-right rim,
and a baked soft contact shadow under every prop.

Everything is deterministic: a single master SEED feeds per-asset derived seeds.

Layout note: rows 0-3 of tiles.png (base ground / water / mud) are fully opaque;
rows 4-7 (the four 16-tile bitmask edge sets) are TRANSITION tiles rendered with a
transparent "outside" region, because WorldRenderer draws them on a separate overlay
layer above the ground layer. An opaque outside would erase the base terrain and make
"PATH-over-anything" / "WATER-over-LAND" impossible.
"""

from __future__ import annotations

import json
import math
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# --------------------------------------------------------------------------- setup

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "public" / "assets" / "art"
MANIFEST = json.loads((ROOT / "src" / "assets.manifest.json").read_text())

SEED = 0xB16B00B5  # master seed — every asset derives its own seed from this
TILE = MANIFEST["tileSize"]

FONT_CHARSET = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_'


def _hex(s: str) -> tuple[int, int, int]:
    s = s.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))


P = {k: _hex(v) for k, v in MANIFEST["palette"].items() if not k.startswith("_")}


# ----------------------------------------------------------------------- colour ops

def C(name: str, a: int = 255) -> tuple[int, int, int, int]:
    r, g, b = P[name]
    return (r, g, b, a)


def rgb(name: str) -> tuple[int, int, int]:
    return P[name]


def mix(c1, c2, t: float):
    """Linear blend of two RGB(A) tuples."""
    n = min(len(c1), len(c2))
    return tuple(int(round(c1[i] + (c2[i] - c1[i]) * t)) for i in range(n))


def sh(c, f: float):
    """Multiply brightness, keeping alpha."""
    out = [max(0, min(255, int(round(v * f)))) for v in c[:3]]
    if len(c) > 3:
        out.append(c[3])
    return tuple(out)


def lift(c, t: float):
    """Blend toward white."""
    return mix(c, (255, 255, 255) + ((c[3],) if len(c) > 3 else ()), t)


def alpha(c, a: int):
    return (c[0], c[1], c[2], a)


# ------------------------------------------------------------------------- canvases

def img(w: int, h: int, fill=(0, 0, 0, 0)) -> Image.Image:
    return Image.new("RGBA", (w, h), fill)


def dr(im: Image.Image) -> ImageDraw.ImageDraw:
    return ImageDraw.Draw(im)


def over(base: Image.Image, top: Image.Image, xy=(0, 0)) -> Image.Image:
    base.alpha_composite(top, tuple(xy))
    return base


def arr_to_img(a: np.ndarray) -> Image.Image:
    """(h,w,3) or (h,w,4) uint8 -> RGBA image."""
    a = np.asarray(a)
    if a.shape[2] == 3:
        a = np.dstack([a, np.full(a.shape[:2], 255, np.uint8)])
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def white_mask(w: int, h: int, alpha_field: np.ndarray) -> Image.Image:
    """Pure-white image whose alpha is the given 0..1 field."""
    a = np.clip(alpha_field, 0.0, 1.0)
    out = np.zeros((h, w, 4), np.uint8)
    out[..., 0:3] = 255
    out[..., 3] = np.round(a * 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def tint_mask(alpha_field: np.ndarray, color) -> Image.Image:
    h, w = alpha_field.shape
    a = np.clip(alpha_field, 0.0, 1.0)
    out = np.zeros((h, w, 4), np.uint8)
    out[..., 0] = color[0]
    out[..., 1] = color[1]
    out[..., 2] = color[2]
    out[..., 3] = np.round(a * 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


# ---------------------------------------------------------------------------- noise

def _vnoise(w: int, h: int, cx: int, cy: int, rng: np.random.Generator) -> np.ndarray:
    """Periodic (seamlessly tileable) smoothed value noise on a cx x cy lattice."""
    g = rng.random((cy, cx))
    xs = np.arange(w) * (cx / w)
    ys = np.arange(h) * (cy / h)
    x0 = np.floor(xs).astype(int)
    y0 = np.floor(ys).astype(int)
    tx = xs - x0
    ty = ys - y0
    tx = tx * tx * (3 - 2 * tx)
    ty = ty * ty * (3 - 2 * ty)
    x1 = (x0 + 1) % cx
    y1 = (y0 + 1) % cy
    x0 = x0 % cx
    y0 = y0 % cy
    g00 = g[np.ix_(y0, x0)]
    g10 = g[np.ix_(y0, x1)]
    g01 = g[np.ix_(y1, x0)]
    g11 = g[np.ix_(y1, x1)]
    top = g00 + (g10 - g00) * tx[None, :]
    bot = g01 + (g11 - g01) * tx[None, :]
    return top + (bot - top) * ty[:, None]


def fbm(w: int, h: int, cells: float, octaves: int = 3, seed: int = 0,
        persistence: float = 0.5, lacunarity: float = 2.0) -> np.ndarray:
    """Seamlessly tileable fractal value noise, roughly 0..1."""
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    out = np.zeros((h, w))
    amp, tot, c = 1.0, 0.0, float(cells)
    for _ in range(octaves):
        cxi = max(1, int(round(c)))
        cyi = max(1, int(round(c * h / w)))
        out += amp * _vnoise(w, h, cxi, cyi, rng)
        tot += amp
        amp *= persistence
        c *= lacunarity
    return out / tot


def nrm(a: np.ndarray) -> np.ndarray:
    lo, hi = float(a.min()), float(a.max())
    return (a - lo) / (hi - lo + 1e-9)


_BAYER8 = np.array([
    [0, 32, 8, 40, 2, 34, 10, 42],
    [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38],
    [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41],
    [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37],
    [63, 31, 55, 23, 61, 29, 53, 21],
], dtype=np.float64)


def bayer(w: int, h: int) -> np.ndarray:
    t = (_BAYER8 + 0.5) / 64.0
    return np.tile(t, (h // 8 + 1, w // 8 + 1))[:h, :w]


def ramp(field: np.ndarray, colors: list) -> np.ndarray:
    """Map a 0..1 field through a colour ramp with ordered-dither banding."""
    k = len(colors) - 1
    f = np.clip(field, 0.0, 1.0) * k
    i0 = np.floor(f).astype(int)
    t = f - i0
    i0 = np.clip(i0, 0, k)
    b = bayer(field.shape[1], field.shape[0])
    idx = np.clip(i0 + (t > b).astype(int), 0, k)
    return np.array([c[:3] for c in colors], dtype=np.uint8)[idx]


# -------------------------------------------------------------------------- shading

def bevel(im: Image.Image, dark: float = 0.66, light: float = 1.20,
          thresh: int = 70) -> Image.Image:
    """1px darker bottom-right silhouette edge, 1px lighter top-left edge."""
    a = np.array(im).astype(np.int16)
    solid = a[..., 3] > thresh
    if not solid.any():
        return im
    def shifted_empty(dy, dx):
        e = np.ones_like(solid)
        src = ~solid
        ys = slice(max(0, -dy), solid.shape[0] - max(0, dy))
        yd = slice(max(0, dy), solid.shape[0] - max(0, -dy))
        xs = slice(max(0, -dx), solid.shape[1] - max(0, dx))
        xd = slice(max(0, dx), solid.shape[1] - max(0, -dx))
        e[yd, xd] = src[ys, xs]
        return e
    right_e = shifted_empty(0, -1)
    down_e = shifted_empty(-1, 0)
    up_e = shifted_empty(1, 0)
    left_e = shifted_empty(0, 1)
    br = solid & (right_e | down_e)
    tl = solid & (up_e | left_e) & ~br
    f = np.array(im).astype(np.float32)
    f[br, 0:3] *= dark
    f[tl, 0:3] *= light
    return Image.fromarray(np.clip(f, 0, 255).astype(np.uint8), "RGBA")


def outline(im: Image.Image, color=(0, 0, 0, 150), thresh: int = 70) -> Image.Image:
    """Add a 1px outline just outside the silhouette (composited beneath)."""
    a = np.array(im)
    solid = a[..., 3] > thresh
    grown = solid.copy()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        grown |= np.roll(np.roll(solid, dy, 0), dx, 1)
    ring = grown & ~solid
    base = np.zeros_like(a)
    base[ring] = color
    out = Image.fromarray(base, "RGBA")
    out.alpha_composite(im)
    return out


def soft_ellipse(w: int, h: int, cx: float, cy: float, rx: float, ry: float,
                 power: float = 1.6) -> np.ndarray:
    """0..1 field, 1 in the middle of the ellipse falling to 0 at its rim."""
    ys, xs = np.mgrid[0:h, 0:w]
    d = np.sqrt(((xs + 0.5 - cx) / max(rx, 0.001)) ** 2
                + ((ys + 0.5 - cy) / max(ry, 0.001)) ** 2)
    return np.clip(1.0 - d, 0.0, 1.0) ** power


def contact_shadow(w: int, h: int, cx: float, cy: float, rx: float, ry: float,
                   a: float = 0.42, blur: float = 1.4) -> Image.Image:
    """Soft baked ground shadow so props sit on the ground."""
    f = soft_ellipse(w, h, cx, cy, rx, ry, power=1.0) ** 0.75
    s = tint_mask(f * a, (0, 0, 0))
    if blur > 0:
        s = s.filter(ImageFilter.GaussianBlur(blur))
    return s


def grounded(w: int, h: int, sprite: Image.Image, cx: float, cy: float,
             rx: float, ry: float, a: float = 0.42, blur: float = 1.4) -> Image.Image:
    base = contact_shadow(w, h, cx, cy, rx, ry, a, blur)
    base.alpha_composite(sprite)
    return base


def speckle(d: ImageDraw.ImageDraw, rng, n: int, box, colors, size=1):
    x0, y0, x1, y1 = box
    for _ in range(n):
        x = int(rng.integers(x0, max(x0 + 1, x1)))
        y = int(rng.integers(y0, max(y0 + 1, y1)))
        c = colors[int(rng.integers(0, len(colors)))]
        s = size if isinstance(size, int) else int(rng.integers(size[0], size[1] + 1))
        d.rectangle([x, y, x + s - 1, y + s - 1], fill=c)


# ==========================================================================
#  TILESET  (512x256, 16 cols x 8 rows)
# ==========================================================================

GRASS = ["grass_dk", "grass_md", "grass_md", "grass_lt", "grass_hi"]
DIRT = ["dirt_dk", "dirt_md", "dirt_md", "dirt_lt"]
PATH = ["path_dk", "path_md", "path_md", "path_lt"]
SNOW = ["snow_dk", "snow_md", "snow_md", "snow_hi"]
ROCKY = ["rock_dk", "rock_md", "rock_md", "rock_lt", "rock_hi"]
MUD = ["dirt_dk", "dirt_dk", "dirt_md", "path_dk"]


def ground_field(seed: int, cells: float = 6.0, octaves: int = 3,
                 contrast: float = 1.0, size: int = TILE) -> np.ndarray:
    n = nrm(fbm(size, size, cells, octaves, seed))
    return np.clip(0.5 + (n - 0.5) * contrast, 0.0, 1.0)


def ground_rgb(seed: int, names: list, cells: float = 6.0, octaves: int = 3,
               contrast: float = 1.0, size: int = TILE) -> np.ndarray:
    f = ground_field(seed, cells, octaves, contrast, size)
    return ramp(f, [P[n] for n in names])


def tile_grass(i: int) -> Image.Image:
    a = ground_rgb(SEED + 101 + i * 7, GRASS, cells=5.0, octaves=3, contrast=0.82)
    im = arr_to_img(a)
    d = dr(im)
    rng = np.random.default_rng(SEED + 211 + i)
    # a few single-pixel blades so the grass does not read as flat noise
    speckle(d, rng, 10, (0, 0, TILE, TILE), [C("grass_hi"), C("grass_dk")], 1)
    return im


def tile_grass_detail(i: int) -> Image.Image:
    im = tile_grass(i % 8)
    d = dr(im)
    rng = np.random.default_rng(SEED + 331 + i * 13)
    kind = i % 4
    for _ in range(int(rng.integers(2, 5))):
        cx = int(rng.integers(6, TILE - 6))
        cy = int(rng.integers(6, TILE - 6))
        if kind == 0:  # tufts
            for k in range(3):
                x = cx - 2 + k * 2
                hgt = int(rng.integers(3, 6))
                d.line([x, cy, x + (k - 1), cy - hgt], fill=C("grass_hi"))
                d.point((x, cy), fill=C("grass_dk"))
        elif kind == 1:  # tiny flowers
            d.point((cx, cy), fill=C("snow_hi"))
            d.point((cx + 1, cy), fill=C("ui_accent"))
            d.point((cx, cy + 1), fill=C("grass_dk"))
            d.line([cx, cy + 1, cx, cy + 3], fill=C("grass_lt"))
        elif kind == 2:  # pebbles
            r = int(rng.integers(1, 3))
            d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=C("rock_md"))
            d.point((cx - r, cy - r), fill=C("rock_lt"))
            d.point((cx + r, cy + r), fill=C("rock_dk"))
        else:  # twigs
            dx = int(rng.integers(-4, 5))
            d.line([cx, cy, cx + dx, cy + int(rng.integers(2, 5))], fill=C("wood_dk"))
            d.point((cx, cy), fill=C("wood_md"))
    return im


def tile_dirt(i: int) -> Image.Image:
    a = ground_rgb(SEED + 401 + i * 11, DIRT, cells=6.0, octaves=3, contrast=0.95)
    im = arr_to_img(a)
    d = dr(im)
    rng = np.random.default_rng(SEED + 441 + i)
    speckle(d, rng, 14, (0, 0, TILE, TILE), [C("dirt_dk"), C("dirt_lt")], 1)
    # a couple of small clods
    for _ in range(3):
        x, y = int(rng.integers(2, 29)), int(rng.integers(2, 29))
        d.point((x, y), fill=sh(C("dirt_lt"), 1.1))
        d.point((x + 1, y + 1), fill=sh(C("dirt_dk"), 0.9))
    return im


def tile_path(i: int) -> Image.Image:
    a = ground_rgb(SEED + 501 + i * 11, PATH, cells=7.0, octaves=3, contrast=1.05)
    im = arr_to_img(a)
    d = dr(im)
    rng = np.random.default_rng(SEED + 551 + i)
    # gravel: little 1-2px stones with a lit top-left pixel
    for _ in range(26):
        x, y = int(rng.integers(0, TILE)), int(rng.integers(0, TILE))
        s = int(rng.integers(1, 3))
        d.rectangle([x, y, x + s - 1, y + s - 1], fill=C("path_lt"))
        d.point((x, y), fill=C("snow_dk"))
        d.point((x + s - 1, y + s - 1), fill=C("path_dk"))
    return im


def tile_snow(i: int) -> Image.Image:
    a = ground_rgb(SEED + 601 + i * 11, SNOW, cells=4.0, octaves=3, contrast=0.62)
    im = arr_to_img(a)
    d = dr(im)
    rng = np.random.default_rng(SEED + 651 + i)
    speckle(d, rng, 7, (0, 0, TILE, TILE), [C("snow_hi")], 1)
    # wind ripples
    for _ in range(2):
        y = int(rng.integers(3, 29))
        x0 = int(rng.integers(0, 20))
        d.line([x0, y, x0 + int(rng.integers(6, 13)), y + 1], fill=C("snow_dk"))
    return im


def tile_rocky(i: int) -> Image.Image:
    a = ground_rgb(SEED + 701 + i * 11, ROCKY, cells=8.0, octaves=3, contrast=1.15)
    im = arr_to_img(a)
    d = dr(im)
    rng = np.random.default_rng(SEED + 751 + i)
    # angular scree chips
    for _ in range(12):
        x, y = int(rng.integers(1, 30)), int(rng.integers(1, 30))
        w = int(rng.integers(2, 5))
        h = int(rng.integers(2, 4))
        d.polygon([(x, y), (x + w, y + 1), (x + w - 1, y + h), (x - 1, y + h - 1)],
                  fill=C("rock_lt"))
        d.line([(x, y), (x + w, y + 1)], fill=C("rock_hi"))
        d.line([(x + w - 1, y + h), (x - 1, y + h - 1)], fill=C("rock_dk"))
    return im


def tile_mud(i: int) -> Image.Image:
    a = ground_rgb(SEED + 801 + i * 11, MUD, cells=5.0, octaves=3, contrast=1.0)
    im = arr_to_img(a)
    # wet sheen: a faint cool highlight in the low spots
    f = ground_field(SEED + 811 + i, cells=4.0, octaves=2)
    sheen = np.clip((f - 0.62) * 2.4, 0, 1) * 0.35
    over(im, tint_mask(sheen, P["water_lt"]))
    d = dr(im)
    rng = np.random.default_rng(SEED + 851 + i)
    speckle(d, rng, 10, (0, 0, TILE, TILE), [C("dirt_dk"), C("path_dk")], 1)
    return im


def _water(i: int, deep: bool) -> Image.Image:
    """4-frame loop; the phase shift is a whole-pixel roll so tiling is preserved."""
    base = (["water_dk", "water_dk", "water_md", "water_md", "water_lt"] if deep
            else ["water_md", "water_lt", "water_lt", "water_foam"])
    seed = SEED + (901 if deep else 941)
    f1 = nrm(fbm(TILE, TILE, 4.0, 2, seed))
    f2 = nrm(fbm(TILE, TILE, 7.0, 2, seed + 7))
    f1 = np.roll(f1, i * 8, axis=1)
    f2 = np.roll(np.roll(f2, -i * 4, axis=1), i * 2, axis=0)
    f = np.clip(f1 * 0.62 + f2 * 0.38, 0, 1)
    f = np.clip(0.5 + (f - 0.5) * (1.0 if deep else 0.8), 0, 1)
    im = arr_to_img(ramp(f, [P[n] for n in base]))
    d = dr(im)
    # specular glints on the crests, rolled with the wave so they animate
    crest = f > (0.80 if deep else 0.74)
    ys, xs = np.nonzero(crest)
    step = 11 if deep else 7
    for k in range(0, len(xs), step):
        d.point((int(xs[k]), int(ys[k])), fill=C("water_foam"))
    return im


def tile_water_deep(i: int) -> Image.Image:
    return _water(i, True)


def tile_water_shallow(i: int) -> Image.Image:
    return _water(i, False)


# ------------------------------------------------------- bitmask edge (transition) sets

def _sdf_rrect(X, Y, cx, cy, hx, hy, r):
    qx = np.abs(X - cx) - (hx - r)
    qy = np.abs(Y - cy) - (hy - r)
    return (np.hypot(np.maximum(qx, 0), np.maximum(qy, 0))
            + np.minimum(np.maximum(qx, qy), 0) - r)


def edge_coverage(mask: int, seed: int, inset: float = 6.0, taper: float = 4.0,
                  rough: float = 3.4) -> np.ndarray:
    """
    Signed coverage field for the 16-tile bitmask edge sets (N=1,E=2,S=4,W=8).

    Seamlessness invariant: along a *set* edge the material covers exactly the middle
    (32 - 2*taper) pixels with a profile that depends only on that edge's bit, and
    along an *unset* edge it covers nothing. Two neighbours that agree on the shared
    bit therefore agree pixel-for-pixel on the shared boundary. The noise that makes
    the boundary organic is faded to zero within `pad` px of the tile border, so it
    can never break the invariant. Corners taper to a small notch -- which is exactly
    the "soft grass corners" the manifest asks for on the fully-surrounded tile.
    """
    n = TILE
    Y, X = np.mgrid[0:n, 0:n]
    X = X + 0.5
    Y = Y + 0.5
    hx = n / 2 - taper
    f = -_sdf_rrect(X, Y, n / 2, n / 2, n / 2 - inset, n / 2 - inset, 5.0)
    lobes = {
        1: (n / 2, 6.0, hx, 10.0),      # north
        2: (26.0, n / 2, 10.0, hx),     # east
        4: (n / 2, 26.0, hx, 10.0),     # south
        8: (6.0, n / 2, 10.0, hx),      # west
    }
    for bit, (cx, cy, lx, ly) in lobes.items():
        if mask & bit:
            f = np.maximum(f, -_sdf_rrect(X, Y, cx, cy, lx, ly, 3.0))
    # When both edges of a corner are set the diagonal is almost always the same
    # material, so fill the corner: otherwise every interior 4-way junction of a
    # solid region would show a grass hole.
    for (b1, b2), (ccx, ccy) in {
        (1, 8): (5.0, 5.0), (1, 2): (27.0, 5.0),
        (4, 2): (27.0, 27.0), (4, 8): (5.0, 27.0),
    }.items():
        if (mask & b1) and (mask & b2):
            f = np.maximum(f, -_sdf_rrect(X, Y, ccx, ccy, 11.0, 11.0, 2.0))
    pad = 3.0
    edge_d = np.minimum(np.minimum(X, n - X), np.minimum(Y, n - Y))
    w = np.clip(edge_d / pad, 0.0, 1.0) ** 1.3
    nz = nrm(fbm(n, n, 5.0, 2, seed)) - 0.5
    return f + nz * rough * w


def material_tile(kind: str, seed: int) -> np.ndarray:
    if kind == "dirt":
        return np.array(ground_rgb(seed, DIRT, cells=6.0, contrast=0.9))
    if kind == "snow":
        return np.array(ground_rgb(seed, SNOW, cells=4.0, contrast=0.6))
    if kind == "path":
        return np.array(ground_rgb(seed, PATH, cells=7.0, contrast=1.0))
    if kind == "water":
        return np.array(ground_rgb(seed, ["water_dk", "water_dk", "water_md", "water_lt"],
                                   cells=4.5, contrast=0.9))
    raise KeyError(kind)


def edge_tile(kind: str, mask: int) -> Image.Image:
    seed = SEED + {"dirt": 1200, "snow": 1400, "path": 1600, "water": 1800}[kind] + mask * 17
    f = edge_coverage(mask, seed)
    inside = f > 0.0
    # 1px dithered fringe so the boundary is not a hard vector curve
    b = bayer(TILE, TILE)
    fringe = (f > -1.25) & (f <= 0.0) & (b < 0.45)
    cover = inside | fringe

    mat = material_tile(kind, seed + 3)
    out = np.zeros((TILE, TILE, 4), np.uint8)
    out[..., 0:3] = mat
    out[..., 3] = np.where(cover, 255, 0)

    # rim treatment along the inner boundary
    rim = cover & (f <= 1.7)
    if kind == "water":
        foam = cover & (f > 0.2) & (f <= 2.6)
        out[foam, 0:3] = np.array(P["water_foam"], np.uint8)
        out[rim & ~foam, 0:3] = np.array(P["water_lt"], np.uint8)
    elif kind == "snow":
        out[rim, 0:3] = (np.asarray(P["snow_hi"], np.float32) * 0.96).astype(np.uint8)
    else:
        key = "dirt_dk" if kind == "dirt" else "path_dk"
        out[rim, 0:3] = (np.asarray(P[key], np.float32) * 0.9).astype(np.uint8)

    im = Image.fromarray(out, "RGBA")
    if kind in ("dirt", "path"):
        # scattered material grains spilling just outside the edge, tying it to the ground
        d = dr(im)
        rng = np.random.default_rng(seed + 91)
        ys, xs = np.nonzero((f > -4.0) & (f <= -1.0))
        if len(xs):
            for k in rng.choice(len(xs), size=min(18, len(xs)), replace=False):
                x, y = int(xs[k]), int(ys[k])
                if 1 <= x <= TILE - 2 and 1 <= y <= TILE - 2:
                    d.point((x, y), fill=alpha(C("dirt_md" if kind == "dirt" else "path_md"), 215))
    return im


def gen_tiles() -> Image.Image:
    sheet = img(TILE * 16, TILE * 8, (0, 0, 0, 255))
    frames: list[Image.Image] = []
    frames += [tile_grass(i) for i in range(8)]
    frames += [tile_grass_detail(i) for i in range(8)]
    frames += [tile_dirt(i) for i in range(8)]
    frames += [tile_path(i) for i in range(8)]
    frames += [tile_snow(i) for i in range(8)]
    frames += [tile_rocky(i) for i in range(8)]
    frames += [tile_water_deep(i) for i in range(4)]
    frames += [tile_water_shallow(i) for i in range(4)]
    frames += [tile_mud(i) for i in range(8)]
    for kind in ("dirt", "snow", "water", "path"):
        frames += [edge_tile(kind, m) for m in range(16)]
    assert len(frames) == 128, len(frames)
    for i, f in enumerate(frames):
        sheet.paste(f, ((i % 16) * TILE, (i // 16) * TILE))
    return sheet


# ==========================================================================
#  SHAPE HELPERS for props
# ==========================================================================

def blob_mask(w: int, h: int, cx: float, cy: float, rx: float, ry: float,
              seed: int, wobble: float = 0.22, cells: float = 3.0) -> np.ndarray:
    """Organic rounded mask: an ellipse whose radius is modulated by angular noise."""
    ys, xs = np.mgrid[0:h, 0:w]
    dx = (xs + 0.5 - cx) / max(rx, 0.001)
    dy = (ys + 0.5 - cy) / max(ry, 0.001)
    r = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    k = max(3, int(cells))
    coef = rng.random(k) * 2 - 1
    phase = rng.random(k) * math.tau
    mod = np.zeros_like(r)
    for i in range(k):
        mod += coef[i] * np.sin(ang * (i + 2) + phase[i]) / (i + 1.4)
    return r < (1.0 + mod * wobble)


def shade_blob(mask: np.ndarray, base, dark, light, seed: int,
               grain: float = 0.5) -> Image.Image:
    """Give a mask volume: lit upper-left, dark lower-right, noisy mid-tones."""
    h, w = mask.shape
    ys, xs = np.mgrid[0:h, 0:w]
    ny, nx = np.nonzero(mask)
    if len(nx) == 0:
        return img(w, h)
    cx, cy = nx.mean(), ny.mean()
    rr = max(float(np.ptp(nx)), 1.0) / 2.0
    lightf = np.clip(0.5 - ((xs - cx) + (ys - cy)) / (rr * 3.4), 0.0, 1.0)
    n = nrm(fbm(w, h, max(2.0, w / 7.0), 3, seed)) - 0.5
    f = np.clip(lightf + n * grain * 0.6, 0.0, 1.0)
    cols = [dark, dark, base, base, light]
    a = np.zeros((h, w, 4), np.uint8)
    a[..., 0:3] = ramp(f, cols)
    a[..., 3] = np.where(mask, 255, 0)
    return bevel(Image.fromarray(a, "RGBA"))


def pine(w: int, h: int, seed: int, snow: bool = True) -> Image.Image:
    """Top-down-ish layered conifer: stacked branch tiers, trunk at the base."""
    im = img(w, h)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    base_y = int(h * 0.94)
    top_y = int(h * 0.04)
    cx = w // 2
    # trunk
    tw = max(3, w // 11)
    d.rectangle([cx - tw // 2, base_y - int(h * 0.12), cx + tw // 2 + (tw % 2 == 0),
                 base_y], fill=C("wood_dk"))
    d.line([cx - tw // 2, base_y - int(h * 0.12), cx - tw // 2, base_y],
           fill=C("wood_md"))
    tiers = 6
    span = base_y - int(h * 0.09) - top_y
    for t in range(tiers):
        f = t / (tiers - 1)
        y = int(top_y + span * f)
        halfw = (w / 2 - 2) * (0.20 + 0.80 * (f ** 1.15))
        ty = y + max(4, int(span / tiers * 1.35))
        jitter = float(rng.random()) * 1.6 - 0.8
        pts = [(cx + jitter, y)]
        # jagged branch silhouette, left then right
        steps = 7
        for s in range(1, steps + 1):
            u = s / steps
            xx = cx - halfw * u
            yy = y + (ty - y) * (u ** 0.75)
            pts.append((xx, yy - (2 if s % 2 else 0)))
        pts.append((cx, ty + 1))
        for s in range(steps, 0, -1):
            u = s / steps
            xx = cx + halfw * u
            yy = y + (ty - y) * (u ** 0.75)
            pts.append((xx, yy - (2 if s % 2 else 0)))
        col = mix(C("pine_md"), C("pine_dk"), 0.55 - 0.42 * f)
        d.polygon(pts, fill=col)
        # lit left/upper face of the tier
        lit = [(p[0] - 1, p[1] - 2) for p in pts[: steps + 1]]
        lit.append((cx, y + 2))
        d.polygon(lit, fill=mix(C("pine_lt"), C("pine_hi"), 0.35 - 0.3 * f))
        if snow:
            for s in range(1, steps + 1, 2):
                u = s / steps
                xx = int(cx - halfw * u)
                yy = int(y + (ty - y) * (u ** 0.75)) - 2
                d.point((xx, yy), fill=C("snow_hi"))
                d.point((xx + 1, yy), fill=C("snow_md"))
            d.point((cx, y), fill=C("snow_hi"))
    im = bevel(im, dark=0.78, light=1.12)
    return grounded(w, h, im, cx + 1, base_y + 1, w * 0.30, max(3.0, h * 0.035), 0.46, 1.5)


def dead_tree(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    base_y = int(h * 0.95)
    cx = w // 2
    trunk_top = int(h * 0.30)

    def branch(x, y, ang, length, width, depth):
        if depth <= 0 or length < 3:
            return
        ex = x + math.cos(ang) * length
        ey = y - math.sin(ang) * length
        col = mix(C("wood_dk"), C("wood_md"), 0.25 + 0.2 * depth / 4)
        d.line([(x, y), (ex, ey)], fill=col, width=max(1, int(width)))
        d.line([(x - 0.5, y), (ex - 0.5, ey)], fill=mix(col, C("wood_lt"), 0.4),
               width=1)
        n = 2 if depth > 1 else 1
        for i in range(n):
            spread = (0.55 + float(rng.random()) * 0.55) * (1 if i % 2 == 0 else -1)
            branch(ex, ey, ang + spread, length * (0.62 + float(rng.random()) * 0.16),
                   width - 1, depth - 1)

    d.polygon([(cx - 4, base_y), (cx + 4, base_y), (cx + 2, trunk_top),
               (cx - 2, trunk_top)], fill=C("wood_dk"))
    d.line([(cx - 3, base_y), (cx - 1, trunk_top)], fill=C("wood_md"), width=2)
    d.line([(cx + 3, base_y), (cx + 1, trunk_top)], fill=sh(C("wood_dk"), 0.7), width=1)
    for a in (1.9, 1.25, 2.45, 0.75, 2.9):
        branch(cx, trunk_top + 2, a, h * 0.17, 3, 3)
    im = bevel(im, dark=0.82, light=1.15)
    return grounded(w, h, im, cx + 1, base_y, w * 0.22, max(3.0, h * 0.04), 0.40, 1.4)


# ==========================================================================
#  PROPS
# ==========================================================================

def prop_shrub(w: int, h: int, seed: int, berries: bool = False,
               scraggly: bool = False) -> Image.Image:
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    gy = int(h * 0.86)
    cx, cy = w / 2, gy - h * 0.30
    m = blob_mask(w, h, cx, cy, w * 0.44, h * 0.42, seed,
                  0.34 if scraggly else 0.20, 4)
    im = shade_blob(m, C("grass_md"), C("grass_dk"), C("grass_hi"), seed + 1, 0.8)
    d = dr(im)
    ys, xs = np.nonzero(m)
    for _ in range(10 if scraggly else 6):
        k = int(rng.integers(0, len(xs)))
        d.point((int(xs[k]), int(ys[k]) - 1), fill=C("grass_hi"))
    if berries:
        for _ in range(5):
            k = int(rng.integers(0, len(xs)))
            x, y = int(xs[k]), int(ys[k])
            d.point((x, y), fill=C("ui_danger"))
            d.point((x, y - 1), fill=lift(C("ui_danger"), 0.35))
    im = bevel(im, dark=0.74, light=1.14)
    return grounded(w, h, im, cx + 1, gy, w * 0.40, max(2.0, h * 0.09), 0.40, 1.2)


def prop_rock(w: int, h: int, seed: int, mossy: bool = False, angular: bool = False,
              snowcap: bool = False, cracked: bool = False,
              gy_frac: float = 0.82) -> Image.Image:
    gy = int(h * gy_frac)
    cx, cy = w / 2, gy - h * 0.30
    m = blob_mask(w, h, cx, cy, w * 0.46, h * 0.44, seed,
                  0.30 if angular else 0.16, 5 if angular else 3)
    im = shade_blob(m, C("rock_md"), C("rock_dk"), C("rock_hi"), seed + 5, 0.55)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    ys, xs = np.nonzero(m)
    if cracked:
        for _ in range(3):
            k = int(rng.integers(0, len(xs)))
            x, y = int(xs[k]), int(ys[k])
            pts = [(x, y)]
            for _ in range(int(rng.integers(3, 7))):
                x += int(rng.integers(-2, 3))
                y += int(rng.integers(0, 3))
                pts.append((x, y))
            d.line(pts, fill=sh(C("rock_dk"), 0.72))
    if snowcap:
        top = ys.min()
        cap = m & (np.mgrid[0:h, 0:w][0] < top + max(4, h * 0.30))
        nz = nrm(fbm(w, h, 4.0, 2, seed + 9))
        cap = cap & (nz > 0.38)
        a = np.array(im)
        a[cap, 0:3] = np.array(P["snow_md"], np.uint8)
        # lit crest
        a[cap & (np.mgrid[0:h, 0:w][0] < top + max(3, h * 0.18)), 0:3] = \
            np.array(P["snow_hi"], np.uint8)
        im = Image.fromarray(a, "RGBA")
        d = dr(im)
    if mossy:
        nz = nrm(fbm(w, h, 5.0, 2, seed + 13))
        a = np.array(im)
        moss = m & (nz > 0.62)
        a[moss, 0:3] = np.array(P["grass_dk"], np.uint8)
        im = Image.fromarray(a, "RGBA")
    im = bevel(im, dark=0.68, light=1.22)
    return grounded(w, h, im, cx + 1, gy, w * 0.44, max(2.0, h * 0.10), 0.44, 1.3)


def prop_stump(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    gy = int(h * 0.85)
    cx = w / 2
    ry = h * 0.22
    top_y = gy - h * 0.38
    # side of the stump
    d.rectangle([cx - w * 0.36, top_y, cx + w * 0.36, gy], fill=C("wood_dk"))
    d.rectangle([cx - w * 0.36, top_y, cx - w * 0.36 + 3, gy], fill=C("wood_md"))
    # top face with rings
    for i, f in enumerate((1.0, 0.72, 0.46, 0.22)):
        col = [C("wood_lt"), C("wood_hi"), C("wood_md"), C("wood_hi")][i]
        d.ellipse([cx - w * 0.36 * f, top_y - ry * f, cx + w * 0.36 * f, top_y + ry * f],
                  fill=col)
    d.ellipse([cx - w * 0.36, top_y - ry, cx + w * 0.36, top_y + ry],
              outline=C("wood_dk"))
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    for _ in range(6):
        x = int(rng.integers(int(cx - w * 0.3), int(cx + w * 0.3)))
        d.line([x, top_y + ry * 0.4, x, gy - 1], fill=sh(C("wood_dk"), 0.78))
    im = bevel(im)
    return grounded(w, h, im, cx + 1, gy, w * 0.40, max(2.0, h * 0.10), 0.42, 1.2)


def _rail(d, x0, y0, x1, y1, col, hi):
    d.line([(x0, y0), (x1, y1)], fill=col, width=2)
    d.line([(x0, y0 - 1), (x1, y1 - 1)], fill=hi, width=1)


def prop_fence_h(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    gy = int(h * 0.85)
    top = gy - int(h * 0.52)
    # two horizontal rails spanning the full width so copies tile left-right
    _rail(d, 0, top + 2, w - 1, top + 2, C("wood_md"), C("wood_lt"))
    _rail(d, 0, top + 9, w - 1, top + 9, C("wood_md"), C("wood_lt"))
    # posts at both ends (so a run reads as continuous)
    for px in (3, w - 6):
        d.rectangle([px, top - 3, px + 2, gy], fill=C("wood_dk"))
        d.line([px, top - 3, px, gy], fill=C("wood_md"))
    im = bevel(im, dark=0.72, light=1.16)
    return grounded(w, h, im, w / 2, gy + 1, w * 0.46, 3.0, 0.38, 1.1)


def prop_fence_v(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    cx = w // 2
    # a run going up-down: posts stacked, rails drawn as short perspective slats
    d.rectangle([cx - 1, 0, cx + 1, h - 1], fill=C("wood_dk"))
    d.line([cx - 1, 0, cx - 1, h - 1], fill=C("wood_md"))
    for y in range(3, h - 2, 9):
        d.rectangle([cx - 5, y, cx + 5, y + 1], fill=C("wood_md"))
        d.line([cx - 5, y, cx + 5, y], fill=C("wood_lt"))
    im = bevel(im, dark=0.72, light=1.16)
    return grounded(w, h, im, cx + 1, h * 0.85, w * 0.30, 3.0, 0.34, 1.1)


def prop_haystack(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    gy = int(h * 0.88)
    m = blob_mask(w, h, w / 2, gy - h * 0.30, w * 0.46, h * 0.40, seed, 0.14, 3)
    hay = mix(C("ui_accent"), C("wood_lt"), 0.42)
    im = shade_blob(m, hay, sh(hay, 0.62), lift(hay, 0.30), seed + 2, 0.7)
    d = dr(im)
    ys, xs = np.nonzero(m)
    for _ in range(70):
        k = int(rng.integers(0, len(xs)))
        x, y = int(xs[k]), int(ys[k])
        dx = int(rng.integers(-2, 3))
        d.line([x, y, x + dx, y - int(rng.integers(1, 3))],
               fill=lift(hay, 0.25) if (x + y) % 2 else sh(hay, 0.72))
    im = bevel(im, dark=0.72, light=1.16)
    return grounded(w, h, im, w / 2 + 1, gy, w * 0.44, max(2.0, h * 0.10), 0.44, 1.4)


def prop_gravestone(w: int, h: int, seed: int, cross: bool = False) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    gy = int(h * 0.90)
    cx = w / 2
    stone = C("rock_lt")
    if cross:
        a = math.radians(-11.0)
        ca, sa = math.cos(a), math.sin(a)

        def rrect(hw, y0, y1, col):
            pts = []
            for px, py in ((-hw, y0), (hw, y0), (hw, y1), (-hw, y1)):
                pts.append((cx + px * ca - py * sa, gy + px * sa + py * ca))
            d.polygon(pts, fill=col)

        rrect(2.6, -h * 0.80, 0.0, stone)                 # upright
        rrect(1.0, -h * 0.80, 0.0, C("rock_hi"))
        # crossbar, drawn in the same rotated frame
        pts = []
        for px, py in ((-w * 0.40, -h * 0.60), (w * 0.40, -h * 0.60),
                       (w * 0.40, -h * 0.60 + 5), (-w * 0.40, -h * 0.60 + 5)):
            pts.append((cx + px * ca - py * sa, gy + px * sa + py * ca))
        d.polygon(pts, fill=stone)
        d.line([pts[0], pts[1]], fill=C("rock_hi"))
    else:
        top = gy - int(h * 0.80)
        d.rectangle([cx - w * 0.36, top + 6, cx + w * 0.36, gy], fill=stone)
        d.ellipse([cx - w * 0.36, top, cx + w * 0.36, top + 12], fill=stone)
        d.rectangle([cx - w * 0.36, top - 1 + 6, cx - w * 0.36 + 2, gy],
                    fill=C("rock_hi"))
        # engraved marks
        for i in range(3):
            y = int(top + 12 + i * 4)
            d.line([cx - 4, y, cx + 3, y], fill=sh(C("rock_dk"), 0.9))
    a = np.array(im)
    nz = nrm(fbm(w, h, 7.0, 3, seed + 3))
    solid = a[..., 3] > 60
    weather = solid & (nz > 0.84)
    a[weather, 0:3] = np.array(P["grass_dk"], np.uint8)
    im = bevel(Image.fromarray(a, "RGBA"))
    return grounded(w, h, im, cx + 1, gy, w * 0.40, max(2.0, h * 0.07), 0.44, 1.2)


def prop_barrel(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    gy = int(h * 0.90)
    cx = w / 2
    top = gy - int(h * 0.70)
    d.rectangle([cx - w * 0.44, top + 5, cx + w * 0.44, gy - 4], fill=C("wood_md"))
    d.ellipse([cx - w * 0.44, gy - 12, cx + w * 0.44, gy], fill=C("wood_md"))
    for k in range(5):
        x = cx - w * 0.40 + k * (w * 0.80 / 4)
        d.line([x, top + 6, x, gy - 3],
               fill=C("wood_lt") if k < 2 else C("wood_dk"))
    # top lid
    d.ellipse([cx - w * 0.44, top, cx + w * 0.44, top + 12], fill=C("wood_lt"))
    d.ellipse([cx - w * 0.30, top + 3, cx + w * 0.30, top + 9], fill=C("wood_hi"))
    d.ellipse([cx - w * 0.44, top, cx + w * 0.44, top + 12], outline=C("wood_dk"))
    for yy in (top + 13, gy - 7):
        d.rectangle([cx - w * 0.40, yy, cx + w * 0.40, yy + 2], fill=C("metal_md"))
        d.line([cx - w * 0.40, yy, cx + w * 0.40, yy], fill=C("metal_lt"))
    im = bevel(im)
    return grounded(w, h, im, cx + 1, gy, w * 0.42, max(2.0, h * 0.08), 0.44, 1.2)


def prop_logpile(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    gy = int(h * 0.86)
    rows = [(gy - 8, 4), (gy - 15, 3), (gy - 21, 2)]
    for ry, n in rows:
        total = n * 11
        x0 = (w - total) / 2
        for i in range(n):
            x = x0 + i * 11
            d.rectangle([x, ry - 6, x + 10, ry + 2], fill=C("wood_md"))
            d.ellipse([x, ry - 6, x + 9, ry + 2], fill=C("wood_lt"))
            d.ellipse([x + 2, ry - 4, x + 7, ry], fill=C("wood_hi"))
            d.point((x + 4, ry - 2), fill=C("wood_dk"))
            d.line([x, ry + 2, x + 9, ry + 2], fill=C("wood_dk"))
    for _ in range(8):
        d.point((int(rng.integers(2, w - 2)), int(rng.integers(gy - 24, gy))),
                fill=C("wood_dk"))
    im = bevel(im)
    return grounded(w, h, im, w / 2 + 1, gy, w * 0.44, max(2.0, h * 0.10), 0.44, 1.3)


def prop_cart(w: int, h: int, seed: int) -> Image.Image:
    """Top-down broken hand cart: plank bed, two wheels on the long sides, shafts east."""
    im = img(w, h)
    d = dr(im)
    gy = int(h * 0.86)
    bx0, bx1 = 6, w - 20
    by0, by1 = gy - int(h * 0.50), gy - 3

    # wheels first, so the bed overlaps their hubs
    for wy in (by0 - 3, by1 + 3):
        d.ellipse([bx0 + 4, wy - 4, bx0 + 26, wy + 4], fill=C("wood_dk"))
        d.ellipse([bx0 + 6, wy - 3, bx0 + 24, wy + 3], fill=C("wood_md"))
        d.ellipse([bx0 + 12, wy - 2, bx0 + 18, wy + 2], fill=C("metal_dk"))
        d.line([bx0 + 4, wy - 4, bx0 + 26, wy - 4], fill=C("wood_lt"))

    # plank bed, planks running east-west
    d.rectangle([bx0, by0, bx1, by1], fill=C("wood_md"))
    for y in range(by0, by1, 4):
        d.line([bx0, y, bx1, y], fill=C("wood_lt"))
        d.line([bx0, y + 3, bx1, y + 3], fill=C("wood_dk"))
    for x in range(bx0 + 7, bx1, 12):
        d.line([x, by0, x, by1], fill=sh(C("wood_dk"), 0.85))
    d.rectangle([bx0, by0, bx1, by1], outline=C("wood_dk"))
    d.line([bx0, by0, bx1, by0], fill=C("wood_hi"))

    # broken side rail: a plank snapped off near the front
    d.line([bx0 + 2, by0 - 3, bx1 - 14, by0 - 3], fill=C("wood_lt"), width=2)
    d.line([bx1 - 13, by0 - 3, bx1 - 9, by0 + 1], fill=C("wood_md"), width=2)
    d.line([bx0 + 2, by1 + 3, bx1 - 20, by1 + 3], fill=C("wood_dk"), width=2)

    # shafts / handles reaching east
    for sy, col in ((by0 + 4, C("wood_lt")), (by1 - 4, C("wood_md"))):
        d.line([bx1 - 4, sy, w - 3, (sy + gy // 2) // 2 + 4], fill=col, width=3)
    d.rectangle([bx1 - 2, by0 + 2, bx1 + 1, by1 - 2], fill=C("metal_dk"))

    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    for _ in range(7):
        d.point((int(rng.integers(bx0, bx1)), int(rng.integers(by0, by1))),
                fill=C("wood_dk"))
    im = bevel(im)
    return grounded(w, h, im, w / 2 - 2, gy, w * 0.44, max(2.0, h * 0.13), 0.42, 1.6)


def prop_well(w: int, h: int, seed: int) -> Image.Image:
    im = img(w, h)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    gy = int(h * 0.90)
    cx = w / 2
    ring_top = gy - int(h * 0.34)
    # stone ring
    d.ellipse([4, ring_top - 11, w - 5, gy], fill=C("rock_md"))
    d.ellipse([4, ring_top - 11, w - 5, gy - 4], fill=C("rock_lt"))
    d.ellipse([10, ring_top - 6, w - 11, gy - 10], fill=C("night"))
    d.ellipse([12, ring_top - 4, w - 13, gy - 12], fill=sh(C("water_dk"), 0.8))
    # individual stones around the rim
    rcy = (ring_top - 11 + gy) / 2
    rry = (gy - (ring_top - 11)) / 2
    for i in range(14):
        a = i / 14 * math.tau
        x = cx + math.cos(a) * (w / 2 - 5)
        y = rcy + math.sin(a) * (rry - 3)
        d.rectangle([x - 2, y - 2, x + 2, y + 2],
                    fill=C("rock_hi") if i % 3 == 0 else C("rock_md"))
        d.point((x - 2, y - 2), fill=C("snow_dk"))
    # wooden roof above
    rtop = ring_top - int(h * 0.46)
    d.polygon([(cx, rtop - 4), (w - 2, rtop + 12), (2, rtop + 12)], fill=C("wood_md"))
    d.polygon([(cx, rtop - 4), (cx, rtop + 12), (2, rtop + 12)], fill=C("wood_lt"))
    for i in range(4):
        d.line([(cx, rtop - 4 + i * 4), (2 + i * 2, rtop + 12)],
               fill=sh(C("wood_dk"), 1.0))
    d.line([(cx, rtop - 4), (cx, rtop + 12)], fill=C("wood_hi"))
    # posts
    d.rectangle([6, rtop + 10, 8, ring_top - 4], fill=C("wood_dk"))
    d.rectangle([w - 9, rtop + 10, w - 7, ring_top - 4], fill=C("wood_dk"))
    # bucket rope
    d.line([cx, rtop + 11, cx, ring_top - 7], fill=C("bone_dk"))
    im = bevel(im)
    return grounded(w, h, im, cx + 1, gy - 1, w * 0.44, max(2.0, h * 0.07), 0.46, 1.4)


def prop_bridge(w: int, h: int, seed: int, horizontal: bool) -> Image.Image:
    """Plank deck with side rails. Drawn for the horizontal case then rotated."""
    if not horizontal:
        return prop_bridge(h, w, seed, True).rotate(90, expand=True)
    im = img(w, h)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    deck_top = int(h * 0.26)
    deck_bot = int(h * 0.74)
    # drop shadow under the deck onto the water
    over(im, contact_shadow(w, h, w / 2, deck_bot + 3, w * 0.48, h * 0.16, 0.45, 2.0))
    d = dr(im)
    d.rectangle([0, deck_top, w - 1, deck_bot], fill=C("wood_md"))
    # planks run across the span
    for x in range(0, w, 6):
        shade = 1.0 + (float(rng.random()) - 0.5) * 0.22
        d.rectangle([x, deck_top, x + 4, deck_bot], fill=sh(C("wood_md"), shade))
        d.line([x + 5, deck_top, x + 5, deck_bot], fill=C("wood_dk"))
        d.line([x, deck_top, x + 4, deck_top], fill=C("wood_lt"))
    # iron straps
    for y in (deck_top + 4, deck_bot - 4):
        d.line([0, y, w - 1, y], fill=alpha(C("metal_dk"), 150))
    # rails
    for y, bright in ((deck_top - 5, True), (deck_bot + 1, False)):
        d.rectangle([0, y, w - 1, y + 3], fill=C("wood_lt") if bright else C("wood_dk"))
        d.line([0, y, w - 1, y], fill=C("wood_hi") if bright else C("wood_md"))
        for x in range(2, w, 14):
            d.rectangle([x, y - 3, x + 2, y + 4],
                        fill=C("wood_md") if bright else sh(C("wood_dk"), 0.9))
    return bevel(im, dark=0.74, light=1.14)


# ------------------------------------------------------------------- buildings

def _shingles(d, x0, y0, x1, y1, cols, seed, band=5, plank=False):
    """Shaded roof slope: horizontal shingle courses with staggered notches."""
    dk, md, lt = cols
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    y = y0
    row = 0
    while y <= y1:
        y2 = min(y1, y + band - 1)
        base = md if row % 2 == 0 else mix(md, dk, 0.30)
        d.rectangle([x0, y, x1, y2], fill=base)
        d.line([x0, y, x1, y], fill=mix(base, lt, 0.45))
        d.line([x0, y2, x1, y2], fill=mix(base, dk, 0.55))
        step = 9 if not plank else 13
        off = (row * 4) % step
        for x in range(x0 + off, x1, step):
            d.line([x, y, x, y2], fill=mix(base, dk, 0.70))
        y += band
        row += 1


def building(w: int, h: int, seed: int, kind: str) -> Image.Image:
    """
    Top-down roof with a ridge line, a sliver of the south wall carrying a door,
    a chimney with a cast shadow, and an overhang shadow so it reads as tall.
    """
    im = img(w, h)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)

    wall_h = 15 if kind != "barn" else 18
    pad = 4
    rx0, rx1 = pad, w - 1 - pad
    ry0 = 5
    ry1 = h - 1 - wall_h - 6
    ridge = (ry0 + ry1) // 2
    cx = (rx0 + rx1) // 2

    roof_cols = {
        "cabin_a": ("roof_dk", "roof_md", "roof_lt"),
        "cabin_b": ("rock_dk", "rock_md", "rock_lt"),
        "barn": ("wood_dk", "wood_md", "wood_lt"),
        "shed": ("roof_dk", "roof_md", "roof_lt"),
        "church": ("roof_dk", "roof_md", "roof_lt"),
    }[kind]
    rc = tuple(C(c) for c in roof_cols)

    # ground / overhang shadow first
    over(im, contact_shadow(w, h, cx + 3, h - 6, (rx1 - rx0) * 0.50,
                            wall_h * 0.70, 0.52, 2.4))
    d = dr(im)

    # ---- south wall strip (we see it below the roof eave)
    wy0 = ry1 + 1
    wy1 = h - 7
    wall_base = C("wood_md") if kind in ("cabin_a", "barn", "shed") else C("rock_md")
    d.rectangle([rx0 + 3, wy0, rx1 - 3, wy1], fill=wall_base)
    if kind in ("cabin_a", "barn", "shed"):
        for y in range(wy0, wy1, 4):          # log courses
            d.line([rx0 + 3, y, rx1 - 3, y], fill=mix(wall_base, C("wood_lt"), 0.45))
            d.line([rx0 + 3, y + 3, rx1 - 3, y + 3], fill=mix(wall_base, C("wood_dk"), 0.6))
    else:
        for _ in range(42):                    # stonework
            sx = int(rng.integers(rx0 + 4, rx1 - 6))
            sy = int(rng.integers(wy0, max(wy0 + 1, wy1 - 2)))
            d.rectangle([sx, sy, sx + 4, sy + 2],
                        fill=mix(wall_base, C("rock_lt"), float(rng.random()) * 0.7))
    # door(s) on the south face
    if kind == "barn":
        dw = 30
        d.rectangle([cx - dw, wy0 + 1, cx + dw, wy1], fill=C("wood_dk"))
        d.line([cx, wy0 + 1, cx, wy1], fill=C("metal_dk"))
        for x in range(cx - dw, cx + dw, 5):
            d.line([x, wy0 + 2, x, wy1 - 1], fill=sh(C("wood_dk"), 1.25))
        d.rectangle([cx - dw, wy0 + 1, cx + dw, wy1], outline=C("wood_lt"))
        d.line([cx - dw + 2, wy0 + 4, cx + dw - 2, wy0 + 4], fill=C("metal_md"))
    else:
        dw = 7
        d.rectangle([cx - dw, wy0 + 1, cx + dw, wy1], fill=C("wood_dk"))
        d.rectangle([cx - dw, wy0 + 1, cx + dw, wy1], outline=C("wood_lt"))
        d.line([cx - dw + 1, wy0 + 2, cx - dw + 1, wy1 - 1], fill=C("wood_md"))
        d.point((cx + dw - 2, (wy0 + wy1) // 2), fill=C("metal_hi"))
        # a lit window either side
        for sx in (rx0 + 10, rx1 - 16):
            d.rectangle([sx, wy0 + 3, sx + 6, wy1 - 3], fill=C("ui_accent"))
            d.rectangle([sx, wy0 + 3, sx + 6, wy1 - 3], outline=C("wood_dk"))
            d.line([sx + 3, wy0 + 3, sx + 3, wy1 - 3], fill=C("wood_dk"))

    # ---- roof: two slopes meeting at a horizontal ridge
    north = (mix(rc[0], rc[2], 0.3), mix(rc[1], rc[2], 0.55),
             mix(rc[2], C("snow_md"), 0.30))                 # catches the light
    south = (sh(rc[0], 0.70), sh(rc[1], 0.66), sh(rc[2], 0.72))
    _shingles(d, rx0, ry0, rx1, ridge, north, seed + 1, band=5,
              plank=(kind == "barn"))
    _shingles(d, rx0, ridge + 1, rx1, ry1, south, seed + 2, band=5,
              plank=(kind == "barn"))
    d.rectangle([rx0, ry0, rx1, ry1], outline=sh(rc[0], 0.7))
    # ridge beam: a capping timber, not a white pipe
    d.rectangle([rx0, ridge - 2, rx1, ridge + 1], fill=mix(rc[1], rc[2], 0.55))
    d.line([rx0, ridge - 2, rx1, ridge - 2], fill=mix(rc[2], C("snow_md"), 0.45))
    d.line([rx0, ridge + 1, rx1, ridge + 1], fill=sh(rc[0], 0.55))
    for x in range(rx0, rx1, 11):
        d.line([x, ridge - 2, x, ridge + 1], fill=sh(rc[0], 0.75))
    # eaves: lighter north lip, dark south overhang shadow
    d.line([rx0, ry0, rx1, ry0], fill=mix(rc[2], C("snow_hi"), 0.35))
    d.line([rx0, ry1, rx1, ry1], fill=sh(rc[0], 0.50))
    d.line([rx0, ry1 - 1, rx1, ry1 - 1], fill=sh(rc[0], 0.66))
    # patchy snow dusting along the ridge and north eave
    nz = nrm(fbm(w, h, 13.0, 3, seed + 11))
    a = np.array(im)
    ys, xs = np.mgrid[0:h, 0:w]
    band = ((ys >= ry0) & (ys <= ry0 + 2)) | ((ys >= ridge - 2) & (ys <= ridge - 1))
    band &= (xs >= rx0) & (xs <= rx1) & (nz > 0.70)
    a[band, 0:3] = np.array(P["snow_md"], np.uint8)
    im = Image.fromarray(a, "RGBA")
    d = dr(im)

    # ---- chimney
    if kind != "shed":
        chx = rx0 + int((rx1 - rx0) * (0.74 if kind != "church" else 0.80))
        chy = ridge - 7
        d.rectangle([chx + 2, chy + 3, chx + 14, chy + 15],
                    fill=(0, 0, 0, 90))                     # cast shadow
        d.rectangle([chx, chy, chx + 10, chy + 13], fill=C("rock_md"))
        d.rectangle([chx, chy, chx + 2, chy + 13], fill=C("rock_lt"))
        d.rectangle([chx, chy, chx + 10, chy + 3], fill=C("rock_hi"))
        d.rectangle([chx + 3, chy + 1, chx + 7, chy + 3], fill=C("night"))

    # ---- steeple for the church
    if kind == "church":
        sw = 26
        sx0, sx1 = cx - sw, cx + sw
        sy0 = 2
        sy1 = ry0 + 52
        d.polygon([(cx + 6, sy0 + 7), (sx1 + 8, sy1 + 9), (sx0 + 8, sy1 + 9)],
                  fill=(0, 0, 0, 105))
        d.polygon([(cx, sy0), (sx1, sy1), (sx0, sy1)], fill=C("roof_md"))
        d.polygon([(cx, sy0), (cx, sy1), (sx0, sy1)], fill=mix(C("roof_lt"),
                                                               C("rock_lt"), 0.3))
        for i in range(9):
            t = i / 9
            d.line([(cx, sy0 + 4 + i * 5), (sx0 + (cx - sx0) * t, sy1)],
                   fill=sh(C("roof_dk"), 1.1))
            d.line([(cx, sy0 + 4 + i * 5), (sx1 - (sx1 - cx) * t, sy1)],
                   fill=sh(C("roof_dk"), 0.85))
        d.line([(cx, sy0), (cx, sy1)], fill=C("snow_md"))
        d.line([(cx, sy0), (sx0, sy1)], fill=mix(C("roof_lt"), C("snow_hi"), 0.4))
        d.line([(cx, sy0), (sx1, sy1)], fill=sh(C("roof_dk"), 0.7))
        # bell opening + bell
        d.rectangle([cx - 9, sy1 - 15, cx + 9, sy1 - 1], fill=C("night"))
        d.rectangle([cx - 9, sy1 - 15, cx + 9, sy1 - 1], outline=C("wood_lt"))
        d.ellipse([cx - 5, sy1 - 12, cx + 5, sy1 - 3], fill=C("ui_accent"))
        d.ellipse([cx - 4, sy1 - 11, cx, sy1 - 7], fill=lift(C("ui_accent"), 0.5))
        # cross finial
        d.rectangle([cx - 1, sy0 - 1, cx + 1, sy0 + 5], fill=C("metal_hi"))

    # ---- hay loft opening for the barn
    if kind == "barn":
        d.rectangle([cx - 11, ridge - 9, cx + 11, ridge - 1], fill=C("night"))
        d.rectangle([cx - 11, ridge - 9, cx + 11, ridge - 1], outline=C("wood_lt"))
        d.rectangle([cx - 8, ridge - 7, cx + 8, ridge - 3], fill=C("ui_accent"))

    # ---- lean-to for the shed: single slope, no ridge highlight
    if kind == "shed":
        d.rectangle([rx0, ridge - 1, rx1, ridge], fill=sh(rc[1], 0.9))

    return bevel(im, dark=0.80, light=1.10)


# ==========================================================================
#  CHARACTERS  (top-down, all facing EAST / +x; rotated at runtime)
# ==========================================================================

def dirt_mound(size: int, cy: float, rw: float, rh: float, seed: int) -> Image.Image:
    """Soil mound used by the emerge animation; occludes the body's lower half."""
    im = img(size, size)
    m = blob_mask(size, size, size / 2 - 1, cy, rw, rh, seed, 0.26, 4)
    a = np.zeros((size, size, 4), np.uint8)
    f = nrm(fbm(size, size, 5.0, 2, seed + 3))
    a[..., 0:3] = ramp(f, [P["dirt_dk"], P["dirt_md"], P["dirt_md"], P["dirt_lt"]])
    a[..., 3] = np.where(m, 255, 0)
    im = bevel(Image.fromarray(a, "RGBA"), dark=0.70, light=1.20)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    ys, xs = np.nonzero(m)
    for _ in range(min(26, len(xs))):
        k = int(rng.integers(0, len(xs)))
        x, y = int(xs[k]), int(ys[k])
        d.point((x, y), fill=C("dirt_lt") if (x + y) % 3 else C("dirt_dk"))
    # clods flung clear of the mound
    for _ in range(7):
        x = int(rng.integers(3, size - 3))
        y = int(cy + rng.integers(-int(rh) - 3, int(rh) + 3))
        if 0 <= y < size:
            d.rectangle([x, y, x + 1, y + 1], fill=C("dirt_md"))
    return im


def _limb(d, x0, y0, x1, y1, width, col, hi):
    d.line([(x0, y0), (x1, y1)], fill=col, width=width)
    d.line([(x0, y0 - 1), (x1, y1 - 1)], fill=hi, width=1)


def humanoid(size: int, seed: int, *, coat, coat_dk, coat_lt, skin, skin_dk,
             body=(12.0, 13.0), head_r=5.5, head_dx=6.0, arm_len=19.0, arm_w=5,
             arm_span=10.0, bob=0.0, arm_f=(0.0, 0.0), hand=None,
             scarf=None, hair=None, torso_detail=None, big_arm=0.0,
             shoulder_pad=0.0, reveal=None) -> Image.Image:
    """
    One top-down humanoid frame facing EAST: you see the top of the head, the
    shoulders and the tops of both arms reaching forward. `arm_f` is the forward (+x)
    offset of the north and south arm, which is what sells the walk cycle and the
    attack thrust. `reveal` (cx, cy, r) clips the body for the emerge animation.
    """
    im = img(size, size)
    d = dr(im)
    cx, cy = size / 2 - 1.0, size / 2 - 1.0 + bob
    bx, by = body
    hand = hand or skin
    hx = cx + head_dx

    # --- boots poking out behind the coat
    for s in (-1, 1):
        d.ellipse([cx - bx * 1.05, cy + s * by * 0.62 - by * 0.22,
                   cx - bx * 0.42, cy + s * by * 0.62 + by * 0.22], fill=coat_dk)

    # --- arms, under the torso so the shoulder joint is hidden
    for i, s in enumerate((-1, 1)):
        ay = cy + s * arm_span
        extra = big_arm if s > 0 else 0.0
        aw = int(arm_w + extra)
        ex = cx + arm_len + arm_f[i] + extra * 1.3
        acol = mix(coat, coat_dk, 0.30) if s > 0 else mix(coat, coat_lt, 0.18)
        d.line([(cx - bx * 0.1, ay - s * 1.5), (ex, ay)], fill=acol, width=aw)
        d.line([(cx - bx * 0.1, ay - s * 1.5 - 1), (ex, ay - 1)],
               fill=mix(acol, coat_lt, 0.55), width=1)
        hr = 2.6 + extra * 0.4
        d.ellipse([ex - hr, ay - hr, ex + hr, ay + hr], fill=hand)
        d.ellipse([ex - hr, ay - hr, ex + hr * 0.2, ay + hr * 0.2],
                  fill=lift(hand, 0.28))
        d.ellipse([ex - hr, ay - hr, ex + hr, ay + hr], outline=sh(hand, 0.55))

    # --- torso seen from above
    d.ellipse([cx - bx, cy - by, cx + bx * 0.9, cy + by], fill=coat)
    d.ellipse([cx - bx * 0.86, cy - by * 0.88, cx - bx * 0.02, cy - by * 0.18],
              fill=coat_lt)
    d.ellipse([cx + bx * 0.02, cy + by * 0.38, cx + bx * 0.80, cy + by * 0.90],
              fill=coat_dk)
    # back hump: a pack/hood behind the shoulders, for silhouette
    d.ellipse([cx - bx * 1.0, cy - by * 0.46, cx - bx * 0.30, cy + by * 0.46],
              fill=mix(coat, coat_dk, 0.45))
    d.ellipse([cx - bx * 0.96, cy - by * 0.40, cx - bx * 0.48, cy + by * 0.02],
              fill=mix(coat, coat_lt, 0.25))
    d.ellipse([cx - bx, cy - by, cx + bx * 0.9, cy + by], outline=sh(coat_dk, 0.62))

    # --- shoulder caps at the front corners: this is what sells "facing east"
    for s in (-1, 1):
        sxx = cx + bx * 0.18
        syy = cy + s * (by * 0.70 + shoulder_pad)
        rr = bx * 0.40 + shoulder_pad * 0.6
        col = mix(coat, coat_lt, 0.30) if s < 0 else mix(coat, coat_dk, 0.35)
        d.ellipse([sxx - rr, syy - rr, sxx + rr, syy + rr], fill=col)
        d.ellipse([sxx - rr, syy - rr, sxx + rr, syy + rr], outline=sh(coat_dk, 0.62))

    if torso_detail:
        torso_detail(d, cx, cy, bx, by)

    # --- head
    if scarf:
        # a collar crescent behind the head, never a full ring (that reads as a target)
        box = [hx - head_r - 2.2, cy - head_r - 2.0,
               hx + head_r * 0.4, cy + head_r + 2.0]
        d.pieslice(box, 86, 274, fill=scarf)
        d.pieslice(box, 150, 215, fill=lift(scarf, 0.26))
        d.pieslice(box, 86, 274, outline=sh(scarf, 0.58))
    d.ellipse([hx - head_r, cy - head_r, hx + head_r, cy + head_r], fill=skin)
    d.ellipse([hx - head_r, cy - head_r, hx + head_r * 0.1, cy + head_r * 0.15],
              fill=lift(skin, 0.20))
    d.ellipse([hx - head_r * 0.1, cy + head_r * 0.45, hx + head_r, cy + head_r],
              fill=skin_dk)
    if hair:
        d.chord([hx - head_r, cy - head_r, hx + head_r, cy + head_r], 104, 256,
                fill=hair)
        d.chord([hx - head_r, cy - head_r + 1, hx + head_r - 1, cy + head_r * 0.4],
                150, 230, fill=lift(hair, 0.22))
    d.ellipse([hx - head_r, cy - head_r, hx + head_r, cy + head_r],
              outline=sh(skin_dk, 0.60))
    # brow / nose nub so the facing reads at a glance
    d.point((int(hx + head_r - 1), int(cy)), fill=sh(skin_dk, 0.75))

    if reveal is not None:
        rcx, rcy, rr = reveal
        m = blob_mask(size, size, rcx, rcy, rr, rr * 0.92, seed + 55, 0.20, 4)
        a = np.array(im)
        a[~m, 3] = 0
        im = Image.fromarray(a, "RGBA")

    im = bevel(im, dark=0.72, light=1.14)
    return grounded(size, size, im, cx + 2, cy + by * 0.95, bx * 1.05,
                    max(2.5, by * 0.28), 0.38, 1.5)


def _flash(im: Image.Image, color, amount: float) -> Image.Image:
    a = np.array(im).astype(np.float32)
    solid = a[..., 3] > 40
    for i in range(3):
        a[solid, i] = a[solid, i] * (1 - amount) + color[i] * amount
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def _collapse(size: int, seed: int, cols, bones=False) -> Image.Image:
    """A 'die' frame: a flattened heap with a blood pool under it."""
    im = img(size, size)
    cy = size / 2 + 1
    over(im, contact_shadow(size, size, size / 2, cy + 3, size * 0.34,
                            size * 0.16, 0.42, 2.0))
    pool = soft_ellipse(size, size, size / 2, cy + 2, size * 0.30, size * 0.15, 1.1)
    over(im, tint_mask(pool * 0.70, P["blood_dk"]))
    m = blob_mask(size, size, size / 2 - 1, cy, size * 0.30, size * 0.17, seed, 0.30, 5)
    heap = shade_blob(m, cols[1], cols[0], cols[2], seed + 7, 0.9)
    over(im, heap)
    d = dr(im)
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    ys, xs = np.nonzero(m)
    for _ in range(14):
        k = int(rng.integers(0, len(xs)))
        d.point((int(xs[k]), int(ys[k])),
                fill=C("bone_hi") if bones else C("blood"))
    # a sprawled arm
    d.line([size / 2, cy, size * 0.74, cy - size * 0.12], fill=cols[1], width=3)
    d.ellipse([size * 0.74 - 2, cy - size * 0.12 - 2,
               size * 0.74 + 2, cy - size * 0.12 + 2], fill=cols[2])
    return bevel(im, dark=0.72, light=1.14)


def sheet(frames: list[Image.Image], cols: int | None = None) -> Image.Image:
    fw, fh = frames[0].size
    cols = cols or len(frames)
    rows = (len(frames) + cols - 1) // cols
    out = img(fw * cols, fh * rows)
    for i, f in enumerate(frames):
        out.paste(f, ((i % cols) * fw, (i // cols) * fh))
    return out


def gen_player() -> Image.Image:
    S = 48
    base = dict(coat=C("player_md"), coat_dk=C("player_dk"), coat_lt=C("player_lt"),
                skin=C("player_skin"), skin_dk=C("player_skin_dk"),
                body=(12.0, 13.0), head_r=5.5, head_dx=6.0, arm_len=17.0,
                arm_w=5, arm_span=10.0, scarf=C("ui_danger"), hair=C("cloth_dk"))
    walk = [(-2.5, 2.5), (0.0, 0.0), (2.5, -2.5), (0.0, 0.0)]
    bobs = [0.0, -1.0, 0.0, 1.0]
    frames = [humanoid(S, SEED + 2001, bob=0.0, arm_f=(0.0, 0.0), **base)]
    for i in range(4):
        frames.append(humanoid(S, SEED + 2001, bob=bobs[i], arm_f=walk[i], **base))
    hurt = humanoid(S, SEED + 2001, bob=0.0, arm_f=(1.5, 1.5), **base)
    frames.append(_flash(_flash(hurt, (255, 255, 255), 0.42), P["ui_danger"], 0.22))
    return sheet(frames)


def _undead_sheet(S: int, seed: int, cfg: dict, heap_cols, bones: bool,
                  mound=(0.64, 0.40, 0.19)) -> Image.Image:
    """emerge0-3, walk0-3, attack, die for one undead type."""
    frames: list[Image.Image] = []
    mcy, mrw, mrh = S * mound[0], S * mound[1], S * mound[2]
    cx = cy = S / 2 - 1.0
    hx = cx + cfg.get("head_dx", 6.0)
    bx = cfg.get("body", (12.0, 13.0))[0]

    # emerge0: a hand and a forearm clawing out of fresh soil
    f = img(S, S)
    over(f, dirt_mound(S, mcy, mrw, mrh, seed + 11))
    d = dr(f)
    hx0, hy0 = cx + 3, mcy - mrh * 0.4
    _limb(d, hx0 - 5, hy0 + 4, hx0 + 4, hy0 - S * 0.17, 4,
          cfg["coat"], cfg["coat_lt"])
    hand = cfg.get("hand") or cfg["skin"]
    hcy = hy0 - S * 0.17
    d.ellipse([hx0 + 1, hcy - 4, hx0 + 8, hcy + 3], fill=hand)
    d.ellipse([hx0 + 1, hcy - 4, hx0 + 5, hcy], fill=lift(hand, 0.3))
    for k in range(3):
        d.line([hx0 + 3 + k * 2, hcy - 3, hx0 + 4 + k * 2, hcy - 8],
               fill=sh(hand, 0.72), width=1)
    over(f, dirt_mound(S, mcy + 3, mrw * 0.78, mrh * 0.62, seed + 12))
    frames.append(bevel(f, dark=0.76, light=1.14))

    # emerge1-3: the body is progressively uncovered, soil banked around it
    stages = [
        (seed + 13, (hx, cy, cfg.get("head_r", 5.5) * 2.9), (4.0, 4.0), 1.00, 0.58),
        (seed + 15, (cx + 2, cy, bx * 1.55), (5.5, 5.5), 0.86, 0.40),
        (seed + 17, None, (2.0, 2.0), 0.64, 0.22),
    ]
    for sd, rev, af, mscale, lip in stages:
        f = img(S, S)
        over(f, dirt_mound(S, mcy, mrw * mscale, mrh * mscale, sd))
        over(f, humanoid(S, seed, bob=0.0, arm_f=af, reveal=rev, **cfg))
        if lip > 0:
            over(f, dirt_mound(S, mcy + mrh * 0.55, mrw * mscale * 0.74,
                               mrh * lip, sd + 1))
        frames.append(f)

    # walk: lurching shamble -- asymmetric swing, uneven bob
    swing = [(-1.5, 3.5), (1.0, 2.0), (3.5, -1.5), (1.0, 0.5)]
    bobs = [0.0, -1.0, 0.0, 1.0]
    for i in range(4):
        frames.append(humanoid(S, seed, bob=bobs[i], arm_f=swing[i], **cfg))

    frames.append(humanoid(S, seed, bob=-1.0, arm_f=(5.0, 5.0), **cfg))
    frames.append(_collapse(S, seed + 21, heap_cols, bones))
    return sheet(frames)


def gen_zombie() -> Image.Image:
    def guts(d, cx, cy, bx, by):
        for i in range(3):
            y = cy - by * 0.34 + i * 3
            d.line([cx - bx * 0.55, y, cx + bx * 0.25, y], fill=C("cloth_dk"))
        d.line([cx - bx * 0.3, cy - by * 0.55, cx + bx * 0.45, cy + by * 0.15],
               fill=C("blood_dk"), width=2)
        d.ellipse([cx - bx * 0.15, cy + by * 0.1, cx + bx * 0.3, cy + by * 0.5],
                  fill=C("flesh_dk"))
    cfg = dict(coat=C("cloth_md"), coat_dk=C("cloth_dk"), coat_lt=C("cloth_lt"),
               skin=C("flesh_md"), skin_dk=C("flesh_dk"),
               body=(11.0, 12.0), head_r=5.0, head_dx=5.5, arm_len=15.0,
               arm_w=5, arm_span=9.5, hand=C("flesh_lt"), torso_detail=guts)
    return _undead_sheet(44, SEED + 3001, cfg,
                         (C("flesh_dk"), C("flesh_md"), C("flesh_lt")), False)


def gen_skeleton() -> Image.Image:
    def ribcage(d, cx, cy, bx, by):
        d.ellipse([cx - bx * 0.75, cy - by * 0.58, cx + bx * 0.40, cy + by * 0.58],
                  fill=C("bone_md"))
        for i in range(4):
            y = cy - by * 0.42 + i * 3
            d.line([cx - bx * 0.66, y, cx + bx * 0.32, y], fill=C("bone_dk"))
        d.line([cx - bx * 0.18, cy - by * 0.55, cx - bx * 0.18, cy + by * 0.55],
               fill=C("bone_hi"))
        d.polygon([(cx - bx * 0.95, cy - by * 0.45), (cx - bx * 0.45, cy - by * 0.9),
                   (cx - bx * 0.35, cy - by * 0.2)], fill=C("cloth_dk"))
    cfg = dict(coat=C("bone_md"), coat_dk=C("bone_dk"), coat_lt=C("bone_hi"),
               skin=C("bone_hi"), skin_dk=C("bone_dk"),
               body=(9.5, 10.5), head_r=5.0, head_dx=5.5, arm_len=15.0,
               arm_w=3, arm_span=8.5, hand=C("bone_hi"), torso_detail=ribcage)
    return _undead_sheet(42, SEED + 4001, cfg,
                         (C("bone_dk"), C("bone_md"), C("bone_hi")), True)


def gen_brute() -> Image.Image:
    def plating(d, cx, cy, bx, by):
        d.ellipse([cx - bx * 0.88, cy - by * 0.70, cx - bx * 0.34, cy - by * 0.18],
                  fill=sh(C("bone_dk"), 0.92))
        d.ellipse([cx - bx * 0.82, cy - by * 0.64, cx - bx * 0.46, cy - by * 0.36],
                  fill=C("bone_md"))
        for k in range(3):
            d.line([cx - bx * 0.84 + k * 3, cy - by * 0.66,
                    cx - bx * 0.84 + k * 3, cy - by * 0.22], fill=C("bone_dk"))
        for i in range(3):
            d.line([cx - bx * 0.35, cy + by * 0.12 + i * 5,
                    cx + bx * 0.45, cy + by * 0.06 + i * 5],
                   fill=C("blood_dk"), width=2)
    cfg = dict(coat=C("flesh_dk"), coat_dk=sh(C("flesh_dk"), 0.70),
               coat_lt=C("flesh_md"), skin=C("flesh_lt"), skin_dk=C("flesh_md"),
               body=(17.0, 18.0), head_r=7.5, head_dx=8.0, arm_len=19.0,
               arm_w=7, arm_span=14.0, hand=C("flesh_lt"),
               torso_detail=plating, big_arm=4.0, shoulder_pad=1.0)
    return _undead_sheet(64, SEED + 5001, cfg,
                         (sh(C("flesh_dk"), 0.7), C("flesh_dk"), C("flesh_md")),
                         False, mound=(0.66, 0.42, 0.21))


# ==========================================================================
#  OBJECT / FX SPRITESHEETS
# ==========================================================================

def gen_crate() -> Image.Image:
    frames = []
    for state in range(3):
        im = img(32, 32)
        over(im, contact_shadow(32, 32, 17, 28, 13, 4, 0.40, 1.4))
        d = dr(im)
        d.rectangle([2, 2, 29, 28], fill=C("wood_md"))
        # plank grain running east-west
        for y in range(3, 28, 5):
            d.rectangle([3, y, 28, y + 3], fill=sh(C("wood_md"), 1.08))
            d.line([3, y, 28, y], fill=C("wood_lt"))
            d.line([3, y + 4, 28, y + 4], fill=C("wood_dk"))
        # iron banding + corner brackets
        for x in (6, 25):
            d.rectangle([x, 2, x + 1, 28], fill=C("metal_dk"))
            d.line([x, 2, x, 28], fill=C("metal_md"))
        for cxy in ((2, 2), (26, 2), (2, 25), (26, 25)):
            d.rectangle([cxy[0], cxy[1], cxy[0] + 3, cxy[1] + 3], fill=C("metal_dk"))
            d.point(cxy, fill=C("metal_hi"))
        # rope across the lid
        d.line([2, 15, 29, 16], fill=C("bone_dk"), width=2)
        d.line([2, 14, 29, 15], fill=C("bone_md"))
        d.rectangle([2, 2, 29, 28], outline=C("wood_dk"))
        d.line([2, 2, 29, 2], fill=C("wood_hi"))
        rng = np.random.default_rng(SEED + 6001 + state)
        if state >= 1:
            for _ in range(5):
                x = int(rng.integers(5, 26))
                y = int(rng.integers(4, 26))
                d.line([x, y, x + int(rng.integers(-3, 4)), y + int(rng.integers(3, 8))],
                       fill=C("wood_dk"), width=1)
            d.line([8, 4, 11, 27], fill=sh(C("wood_dk"), 0.7), width=2)
        if state == 2:
            d.rectangle([12, 8, 23, 13], fill=C("night"))
            d.rectangle([12, 8, 23, 13], outline=C("wood_dk"))
            d.rectangle([7, 20, 16, 25], fill=C("night"))
            d.rectangle([7, 20, 16, 25], outline=C("wood_dk"))
            for _ in range(10):
                d.point((int(rng.integers(3, 29)), int(rng.integers(3, 29))),
                        fill=C("wood_dk"))
        frames.append(bevel(im, dark=0.74, light=1.16))
    return sheet(frames)


def gen_torch() -> Image.Image:
    frames = []
    for i in range(4):
        W, H = 20, 48
        im = img(W, H)
        over(im, contact_shadow(W, H, 10, H - 3, 7, 3, 0.42, 1.2))
        d = dr(im)
        # post
        d.rectangle([8, 14, 11, H - 2], fill=C("wood_md"))
        d.line([8, 14, 8, H - 2], fill=C("wood_lt"))
        d.line([11, 14, 11, H - 2], fill=C("wood_dk"))
        for y in range(18, H - 4, 6):
            d.point((9, y), fill=C("wood_dk"))
        # iron cradle
        d.rectangle([6, 12, 13, 16], fill=C("metal_md"))
        d.line([6, 12, 13, 12], fill=C("metal_lt"))
        # flame, tip near y=6
        rng = np.random.default_rng(SEED + 6101 + i)
        wob = (i - 1.5) * 0.9
        tip = 6 + abs(i - 1.5) * 0.8
        f_outer = soft_ellipse(W, H, 10 + wob * 0.5, 10.5, 5.2 + abs(wob) * 0.3,
                               6.4 - abs(wob) * 0.3, 1.0)
        over(im, tint_mask(np.clip(f_outer * 1.3, 0, 1) * 0.95, P["fire_dk"]))
        f_mid = soft_ellipse(W, H, 10 + wob * 0.4, 10.0, 3.4, 4.8, 1.0)
        over(im, tint_mask(np.clip(f_mid * 1.4, 0, 1), P["fire_md"]))
        f_core = soft_ellipse(W, H, 10 + wob * 0.3, 10.5, 2.0, 3.0, 1.0)
        over(im, tint_mask(np.clip(f_core * 1.6, 0, 1), P["fire_core"]))
        d = dr(im)
        d.line([10 + wob, tip, 10 + wob * 0.3, 9], fill=C("fire_core"), width=1)
        for _ in range(2):
            d.point((int(10 + rng.integers(-3, 4)), int(tip - rng.integers(0, 4))),
                    fill=C("fire_md"))
        frames.append(im)
    return sheet(frames)


def gen_muzzle_flash() -> Image.Image:
    frames = []
    S = 40
    for i in range(4):
        sc = (1.0, 0.82, 0.58, 0.32)[i]
        ys, xs = np.mgrid[0:S, 0:S]
        dx = xs + 0.5 - 0.0          # origin at the LEFT-CENTRE of the frame
        dy = ys + 0.5 - S / 2
        r = np.hypot(dx, dy)
        ang = np.abs(np.arctan2(dy, dx))
        spread = math.radians(52) * (1.0 + (1 - sc) * 0.5)
        ac = np.clip(1 - (ang / spread) ** 2, 0, 1) ** 1.1
        rad = np.clip(1 - r / (S * 0.95 * sc), 0, 1) ** 1.5
        f = ac * rad
        core = np.exp(-(r / (7.5 * sc)) ** 2)
        im = img(S, S)
        over(im, tint_mask(np.clip(f * 0.95, 0, 1), P["fire_dk"]))
        over(im, tint_mask(np.clip(f ** 1.6 * 1.2, 0, 1), P["fire_md"]))
        over(im, tint_mask(np.clip((f ** 3) * 1.6 + core * 0.9, 0, 1), P["fire_core"]))
        d = dr(im)
        rng = np.random.default_rng(SEED + 6201 + i)
        for k in range(5):
            a = (float(rng.random()) - 0.5) * spread * 1.6
            L = (10 + float(rng.random()) * 18) * sc
            d.line([2, S / 2, 2 + math.cos(a) * L, S / 2 + math.sin(a) * L],
                   fill=C("fire_core", 190))
        frames.append(im)
    return sheet(frames)


def gen_slash() -> Image.Image:
    S = 120
    frames = []
    ys, xs = np.mgrid[0:S, 0:S]
    dx = xs + 0.5 - S / 2
    dy = ys + 0.5 - S / 2
    r = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)
    for i in range(6):
        lead = math.radians(-55 + i * 22.0)
        tail = math.radians(62)
        da = np.angle(np.exp(1j * (lead - ang)))   # positive = behind the leading edge
        inside = (da >= 0) & (da <= tail)
        t = np.clip(da / tail, 0, 1)
        band = np.clip(1 - np.abs((r - 50) / 26), 0, 1) ** 1.0
        a = band * (1 - t) ** 1.25
        a = np.where(inside, a, 0.0)
        im = img(S, S)
        over(im, tint_mask(np.clip(a * 0.85, 0, 1), P["player_lt"]))
        over(im, tint_mask(np.clip((a ** 2.2) * 1.5, 0, 1), P["metal_hi"]))
        # bright leading edge
        edge = np.clip(1 - np.abs(da) / math.radians(5.5), 0, 1) ** 1.5
        edge = np.where(inside | (da > -0.1), edge, 0) * band
        over(im, tint_mask(np.clip(edge * 1.1, 0, 1), (255, 255, 255)))
        frames.append(im)
    return sheet(frames)


def gen_blood_splat() -> Image.Image:
    frames = []
    for i in range(4):
        S = 32
        im = img(S, S)
        seed = SEED + 6301 + i * 31
        rng = np.random.default_rng(seed)
        m = blob_mask(S, S, S / 2, S / 2, S * 0.34, S * 0.30, seed, 0.46, 6)
        a = np.zeros((S, S, 4), np.uint8)
        f = nrm(fbm(S, S, 4.0, 2, seed + 1))
        a[..., 0:3] = ramp(f, [P["blood_dk"], P["blood_dk"], P["blood"]])
        a[..., 3] = np.where(m, 205, 0)
        im = Image.fromarray(a, "RGBA")
        d = dr(im)
        # satellite droplets
        for _ in range(14):
            ang = float(rng.random()) * math.tau
            dist = S * (0.18 + float(rng.random()) * 0.30)
            x = S / 2 + math.cos(ang) * dist
            y = S / 2 + math.sin(ang) * dist
            rr = float(rng.random()) * 1.8 + 0.6
            d.ellipse([x - rr, y - rr, x + rr, y + rr],
                      fill=alpha(C("blood_dk"), 185))
        frames.append(im)
    return sheet(frames)


def gen_light_cone() -> Image.Image:
    """32 rotation steps, rendered per-pixel so the edges stay clean."""
    S = 192
    cx = cy = S / 2
    ys, xs = np.mgrid[0:S, 0:S]
    dx = xs + 0.5 - cx
    dy = ys + 0.5 - cy
    r = np.hypot(dx, dy)
    base_ang = np.arctan2(dy, dx)
    half = math.radians(30.0)          # ~60 degree spread
    R = S / 2
    # gentle falloff: a flashlight beam must stay readable all the way down its length
    rad = np.clip((1.0 - r / R) * 1.18, 0.0, 1.0) ** 0.95
    core = np.exp(-(r / 22.0) ** 2) * 0.90
    frames = []
    bay = bayer(S, S)
    for i in range(32):
        a0 = math.radians(i * (360.0 / 32.0))
        da = np.abs(np.angle(np.exp(1j * (base_ang - a0))))
        t = np.clip(da / half, 0.0, 1.0)
        ang_f = (1.0 - t * t) ** 0.95
        f = np.clip(rad * ang_f, 0.0, 1.0)
        f = np.maximum(f, core)
        # tiny ordered dither to kill 8-bit banding in the long tail
        f = np.clip(f + (bay - 0.5) * (1.4 / 255.0), 0.0, 1.0)
        frames.append(white_mask(S, S, f))
    return sheet(frames, cols=8)


# ==========================================================================
#  UI GLYPHS, PICKUPS, FONTS
# ==========================================================================

def _badge(S: int) -> Image.Image:
    im = img(S, S)
    d = dr(im)
    d.rounded_rectangle([1, 1, S - 2, S - 2], radius=6, fill=alpha(C("ui_panel"), 215))
    d.rounded_rectangle([1, 1, S - 2, S - 2], radius=6, outline=C("ui_edge"))
    d.line([3, 2, S - 4, 2], fill=alpha(C("ui_text"), 70))
    return im


def _icon_handgun(d, x, y, col, hi):
    d.rectangle([x - 8, y - 3, x + 6, y + 1], fill=col)
    d.rectangle([x - 8, y - 3, x + 6, y - 2], fill=hi)
    d.polygon([(x - 4, y + 1), (x + 1, y + 1), (x - 1, y + 8), (x - 6, y + 8)], fill=col)
    d.rectangle([x + 1, y - 1, x + 8, y], fill=hi)


def _icon_shotgun(d, x, y, col, hi):
    d.rectangle([x - 11, y - 2, x + 8, y + 1], fill=col)
    d.rectangle([x - 11, y - 2, x + 8, y - 1], fill=hi)
    d.rectangle([x - 4, y + 1, x + 6, y + 3], fill=col)
    d.polygon([(x + 4, y + 1), (x + 9, y + 1), (x + 11, y + 7), (x + 6, y + 7)],
              fill=col)


def _icon_shovel(d, x, y, col, hi):
    d.line([x - 9, y + 8, x + 3, y - 4], fill=col, width=3)
    d.line([x - 9, y + 7, x + 2, y - 4], fill=hi, width=1)
    d.polygon([(x + 1, y - 3), (x + 9, y - 9), (x + 10, y - 2), (x + 4, y + 3)],
              fill=hi)
    d.polygon([(x + 1, y - 3), (x + 9, y - 9), (x + 10, y - 2), (x + 4, y + 3)],
              outline=col)
    d.line([x - 11, y + 10, x - 7, y + 6], fill=col, width=3)


def _icon_flashlight(d, x, y, col, hi):
    d.rectangle([x - 9, y - 3, x + 1, y + 3], fill=col)
    d.rectangle([x - 9, y - 3, x + 1, y - 2], fill=hi)
    d.polygon([(x + 1, y - 5), (x + 6, y - 7), (x + 6, y + 7), (x + 1, y + 5)],
              fill=hi)
    d.polygon([(x + 7, y - 6), (x + 11, y - 9), (x + 11, y + 9), (x + 7, y + 6)],
              fill=alpha(C("ui_accent"), 150))


def _icon_heart(d, x, y, col, hi):
    d.ellipse([x - 9, y - 7, x - 1, y + 1], fill=col)
    d.ellipse([x + 1, y - 7, x + 9, y + 1], fill=col)
    d.polygon([(x - 9, y - 2), (x + 9, y - 2), (x, y + 9)], fill=col)
    d.ellipse([x - 7, y - 6, x - 3, y - 2], fill=hi)


def _icon_skull(d, x, y, col, hi):
    d.ellipse([x - 8, y - 9, x + 8, y + 4], fill=col)
    d.rectangle([x - 5, y + 3, x + 5, y + 8], fill=col)
    d.ellipse([x - 6, y - 5, x - 1, y + 1], fill=C("ui_bg"))
    d.ellipse([x + 1, y - 5, x + 6, y + 1], fill=C("ui_bg"))
    d.rectangle([x - 2, y + 2, x + 1, y + 5], fill=C("ui_bg"))
    d.arc([x - 8, y - 9, x + 8, y + 4], 190, 260, fill=hi, width=2)


def _icon_ammo(d, x, y, col, hi, shell=False):
    if shell:
        d.rectangle([x - 6, y - 8, x + 6, y + 2], fill=C("ui_danger"))
        d.rectangle([x - 6, y + 2, x + 6, y + 9], fill=col)
        d.rectangle([x - 6, y + 2, x + 6, y + 4], fill=hi)
        d.line([x - 6, y - 8, x + 6, y - 8], fill=lift(C("ui_danger"), 0.4))
    else:
        d.rectangle([x - 9, y - 4, x + 9, y + 8], fill=col)
        d.rectangle([x - 9, y - 4, x + 9, y - 2], fill=hi)
        for k in (-5, 0, 5):
            d.rectangle([x + k - 2, y - 9, x + k + 1, y - 4], fill=hi)
            d.rectangle([x + k - 2, y - 9, x + k + 1, y - 8], fill=C("ui_accent"))


def _icon_gear(d, x, y, col, hi):
    for i in range(8):
        a = i / 8 * math.tau
        px = x + math.cos(a) * 9
        py = y + math.sin(a) * 9
        d.rectangle([px - 2, py - 2, px + 2, py + 2], fill=col)
    d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=col)
    d.ellipse([x - 6, y - 7, x + 3, y + 2], fill=hi)
    d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=C("ui_bg"))


def _icon_sfx(d, x, y, col, hi):
    d.polygon([(x - 9, y - 3), (x - 4, y - 3), (x + 1, y - 9), (x + 1, y + 9),
               (x - 4, y + 3), (x - 9, y + 3)], fill=col)
    d.arc([x + 1, y - 7, x + 9, y + 7], 290, 70, fill=hi, width=2)
    d.arc([x + 3, y - 10, x + 13, y + 10], 295, 65, fill=hi, width=2)


def _icon_music(d, x, y, col, hi):
    d.ellipse([x - 9, y + 2, x - 2, y + 8], fill=col)
    d.ellipse([x + 2, y - 1, x + 9, y + 5], fill=col)
    d.rectangle([x - 3, y - 8, x - 1, y + 6], fill=col)
    d.rectangle([x + 8, y - 10, x + 10, y + 3], fill=col)
    d.rectangle([x - 3, y - 10, x + 10, y - 7], fill=hi)


def _icon_fullscreen(d, x, y, col, hi):
    for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        bx = x + sx * 9
        by = y + sy * 9
        d.line([bx, by, bx - sx * 6, by], fill=col, width=2)
        d.line([bx, by, bx, by - sy * 6], fill=col, width=2)
    d.rectangle([x - 4, y - 3, x + 4, y + 3], fill=alpha(hi, 110))


ICON_DRAW = {
    "heart": lambda d, x, y: _icon_heart(d, x, y, C("ui_danger"), lift(C("ui_danger"), 0.45)),
    "shovel": lambda d, x, y: _icon_shovel(d, x, y, C("wood_lt"), C("metal_hi")),
    "handgun": lambda d, x, y: _icon_handgun(d, x, y, C("metal_md"), C("metal_hi")),
    "shotgun": lambda d, x, y: _icon_shotgun(d, x, y, C("metal_md"), C("metal_hi")),
    "ammo": lambda d, x, y: _icon_ammo(d, x, y, C("metal_md"), C("metal_hi"), False),
    "shell": lambda d, x, y: _icon_ammo(d, x, y, C("metal_lt"), C("metal_hi"), True),
    "flashlight": lambda d, x, y: _icon_flashlight(d, x, y, C("metal_md"), C("metal_hi")),
    "skull": lambda d, x, y: _icon_skull(d, x, y, C("bone_md"), C("bone_hi")),
    "gear": lambda d, x, y: _icon_gear(d, x, y, C("ui_dim"), C("ui_text")),
    "sfx": lambda d, x, y: _icon_sfx(d, x, y, C("ui_text"), C("ui_accent")),
    "music": lambda d, x, y: _icon_music(d, x, y, C("ui_text"), C("ui_accent")),
    "fullscreen": lambda d, x, y: _icon_fullscreen(d, x, y, C("ui_text"), C("ui_accent")),
}


def gen_icons() -> Image.Image:
    names = next(s for s in MANIFEST["spritesheets"] if s["key"] == "icons")["names"]
    frames = []
    for n in names:
        im = img(28, 28)
        d = dr(im)
        ICON_DRAW[n](d, 14, 14)
        frames.append(bevel(im, dark=0.80, light=1.12))
    return sheet(frames)


def gen_pickup() -> Image.Image:
    plan = [
        ("handgun", lambda d, x, y: _icon_handgun(d, x, y, C("metal_md"), C("metal_hi"))),
        ("shotgun", lambda d, x, y: _icon_shotgun(d, x, y, C("metal_md"), C("metal_hi"))),
        ("flashlight", lambda d, x, y: _icon_flashlight(d, x, y, C("metal_lt"), C("metal_hi"))),
        ("ammo_light", lambda d, x, y: _icon_ammo(d, x, y, C("wood_md"), C("wood_lt"), False)),
        ("ammo_shell", lambda d, x, y: _icon_ammo(d, x, y, C("wood_md"), C("wood_lt"), True)),
        ("health", lambda d, x, y: _icon_heart(d, x, y, C("ui_danger"), lift(C("ui_danger"), 0.45))),
    ]
    frames = []
    for name, fn in plan:
        im = _badge(28)
        d = dr(im)
        if name == "health":   # white cross box reads better than a bare heart
            d.rounded_rectangle([5, 7, 22, 21], radius=3, fill=C("snow_hi"))
            d.rectangle([12, 9, 15, 19], fill=C("ui_danger"))
            d.rectangle([7, 12, 20, 16], fill=C("ui_danger"))
            d.rounded_rectangle([5, 7, 22, 21], radius=3, outline=C("metal_dk"))
        else:
            fn(d, 14, 14)
        im = bevel(im, dark=0.84, light=1.10)
        # soft glow so the pickup pops out of the darkness
        g = soft_ellipse(28, 28, 14, 14, 15, 15, 1.9)
        base = tint_mask(g * 0.30, P["ui_accent"])
        base.alpha_composite(im)
        frames.append(base)
    return sheet(frames)


# ------------------------------------------------------------------- bitmap font

GLYPHS: dict[str, tuple[str, ...]] = {
    " ": (".....", ".....", ".....", ".....", ".....", ".....", "....."),
    "!": ("..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."),
    '"': (".#.#.", ".#.#.", ".....", ".....", ".....", ".....", "....."),
    "#": (".#.#.", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", ".#.#."),
    "$": ("..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."),
    "%": ("##..#", "##.#.", "...#.", "..#..", ".#...", "#.##.", "..##."),
    "&": (".##..", "#..#.", "#.#..", ".#...", "#.#.#", "#..#.", ".##.#"),
    "'": ("..#..", "..#..", ".....", ".....", ".....", ".....", "....."),
    "(": ("...#.", "..#..", ".#...", ".#...", ".#...", "..#..", "...#."),
    ")": (".#...", "..#..", "...#.", "...#.", "...#.", "..#..", ".#..."),
    "*": (".....", "..#..", "#.#.#", ".###.", "#.#.#", "..#..", "....."),
    "+": (".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."),
    ",": (".....", ".....", ".....", ".....", "..#..", "..#..", ".#..."),
    "-": (".....", ".....", ".....", "#####", ".....", ".....", "....."),
    ".": (".....", ".....", ".....", ".....", ".....", "..#..", "..#.."),
    "/": ("....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."),
    "0": (".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."),
    "1": ("..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."),
    "2": (".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"),
    "3": ("#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."),
    "4": ("...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."),
    "5": ("#####", "#....", "####.", "....#", "....#", "#...#", ".###."),
    "6": ("..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."),
    "7": ("#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."),
    "8": (".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."),
    "9": (".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."),
    ":": (".....", "..#..", "..#..", ".....", "..#..", "..#..", "....."),
    ";": (".....", "..#..", "..#..", ".....", "..#..", "..#..", ".#..."),
    "<": ("....#", "...#.", "..#..", ".#...", "..#..", "...#.", "....#"),
    "=": (".....", ".....", "#####", ".....", "#####", ".....", "....."),
    ">": ("#....", ".#...", "..#..", "...#.", "..#..", ".#...", "#...."),
    "?": (".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."),
    "@": (".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".###."),
    "A": ("..#..", ".#.#.", "#...#", "#...#", "#####", "#...#", "#...#"),
    "B": ("####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."),
    "C": (".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."),
    "D": ("####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."),
    "E": ("#####", "#....", "#....", "####.", "#....", "#....", "#####"),
    "F": ("#####", "#....", "#....", "####.", "#....", "#....", "#...."),
    "G": (".###.", "#...#", "#....", "#..##", "#...#", "#...#", ".###."),
    "H": ("#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"),
    "I": (".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."),
    "J": ("..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."),
    "K": ("#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"),
    "L": ("#....", "#....", "#....", "#....", "#....", "#....", "#####"),
    "M": ("#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"),
    "N": ("#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"),
    "O": (".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."),
    "P": ("####.", "#...#", "#...#", "####.", "#....", "#....", "#...."),
    "Q": (".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"),
    "R": ("####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"),
    "S": (".####", "#....", "#....", ".###.", "....#", "....#", "####."),
    "T": ("#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."),
    "U": ("#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."),
    "V": ("#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."),
    "W": ("#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"),
    "X": ("#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"),
    "Y": ("#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."),
    "Z": ("#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"),
    "[": ("..###", "..#..", "..#..", "..#..", "..#..", "..#..", "..###"),
    "\\": ("#....", "#....", ".#...", "..#..", "...#.", "....#", "....#"),
    "]": ("###..", "..#..", "..#..", "..#..", "..#..", "..#..", "###.."),
    "^": ("..#..", ".#.#.", "#...#", ".....", ".....", ".....", "....."),
    "_": (".....", ".....", ".....", ".....", ".....", ".....", "#####"),
}


def _glyph_mask(ch: str) -> np.ndarray:
    rows = GLYPHS[ch]
    return np.array([[c == "#" for c in r] for r in rows], bool)


def gen_font_small() -> Image.Image:
    cell = 8
    px = np.zeros((cell * 4, cell * 16, 4), np.uint8)
    for i, ch in enumerate(FONT_CHARSET):
        m = _glyph_mask(ch)
        ox = (i % 16) * cell + 1
        oy = (i // 16) * cell
        sub = px[oy:oy + 7, ox:ox + 5]
        sub[m] = (255, 255, 255, 255)
    return Image.fromarray(px, "RGBA")


def gen_font_big() -> Image.Image:
    cell = 16
    px = np.zeros((cell * 4, cell * 16, 4), np.uint8)
    for i, ch in enumerate(FONT_CHARSET):
        m = _glyph_mask(ch)
        big = np.repeat(np.repeat(m, 2, axis=0), 2, axis=1)   # 10x14
        # 1px darker bevel offset to the bottom-right
        bev = np.zeros_like(big)
        bev[1:, 1:] = big[:-1, :-1]
        bev &= ~big
        ox = (i % 16) * cell + 2
        oy = (i // 16) * cell + 1
        sub = px[oy:oy + 14, ox:ox + 10]
        sub[bev] = (120, 128, 148, 255)
        sub[big] = (255, 255, 255, 255)
    return Image.fromarray(px, "RGBA")


# ==========================================================================
#  SINGLE IMAGES
# ==========================================================================

def gen_shovel() -> Image.Image:
    w, h = 46, 18
    im = img(w, h)
    d = dr(im)
    cy = h // 2
    # handle (left), pointing east
    d.rectangle([2, cy - 2, 28, cy + 1], fill=C("wood_md"))
    d.line([2, cy - 2, 28, cy - 2], fill=C("wood_hi"))
    d.line([2, cy + 1, 28, cy + 1], fill=C("wood_dk"))
    d.rectangle([2, cy - 3, 8, cy + 2], fill=C("cloth_dk"))      # grip wrap
    d.line([2, cy - 3, 8, cy - 3], fill=C("cloth_lt"))
    # ferrule
    d.rectangle([27, cy - 3, 31, cy + 2], fill=C("metal_dk"))
    d.line([27, cy - 3, 31, cy - 3], fill=C("metal_lt"))
    # blade
    d.polygon([(31, cy - 6), (41, cy - 6), (44, cy), (41, cy + 6), (31, cy + 6)],
              fill=C("metal_md"))
    d.polygon([(31, cy - 6), (41, cy - 6), (43, cy - 1), (31, cy - 1)],
              fill=C("metal_lt"))
    d.line([(41, cy - 6), (44, cy)], fill=C("metal_hi"))
    d.line([(31, cy), (43, cy)], fill=C("metal_dk"))
    return bevel(im, dark=0.70, light=1.18)


def gen_handgun() -> Image.Image:
    w, h = 24, 12
    im = img(w, h)
    d = dr(im)
    cy = 5
    d.rectangle([3, cy - 2, 20, cy + 1], fill=C("metal_md"))     # slide
    d.line([3, cy - 2, 20, cy - 2], fill=C("metal_lt"))
    d.rectangle([20, cy - 1, 22, cy], fill=C("metal_dk"))        # muzzle
    d.polygon([(5, cy + 1), (10, cy + 1), (8, cy + 7), (3, cy + 7)],
              fill=C("wood_md"))                                  # grip
    d.line([(5, cy + 1), (3, cy + 7)], fill=C("wood_lt"))
    d.line([11, cy + 2, 13, cy + 4], fill=C("metal_dk"), width=1)
    return bevel(im, dark=0.70, light=1.18)


def gen_shotgun() -> Image.Image:
    w, h = 38, 13
    im = img(w, h)
    d = dr(im)
    cy = 5
    d.rectangle([2, cy - 1, 34, cy + 2], fill=C("metal_md"))     # barrel
    d.line([2, cy - 1, 34, cy - 1], fill=C("metal_lt"))
    d.line([2, cy + 2, 34, cy + 2], fill=C("metal_dk"))
    d.rectangle([34, cy - 1, 36, cy + 2], fill=C("metal_dk"))
    d.rectangle([2, cy - 2, 12, cy + 3], fill=C("wood_md"))      # stock
    d.line([2, cy - 2, 12, cy - 2], fill=C("wood_hi"))
    d.rectangle([16, cy + 2, 24, cy + 5], fill=C("wood_lt"))     # pump
    d.line([16, cy + 2, 24, cy + 2], fill=C("wood_hi"))
    d.polygon([(8, cy + 3), (12, cy + 3), (10, cy + 8), (6, cy + 8)], fill=C("wood_dk"))
    return bevel(im, dark=0.70, light=1.18)


def gen_flashlight_held() -> Image.Image:
    w, h = 20, 10
    im = img(w, h)
    d = dr(im)
    cy = 5
    d.rectangle([2, cy - 2, 12, cy + 1], fill=C("metal_dk"))
    d.line([2, cy - 2, 12, cy - 2], fill=C("metal_lt"))
    d.polygon([(12, cy - 3), (17, cy - 4), (17, cy + 3), (12, cy + 2)],
              fill=C("metal_md"))
    d.line([(17, cy - 4), (17, cy + 3)], fill=C("fire_core"))
    d.rectangle([16, cy - 3, 18, cy + 2], fill=alpha(C("fire_core"), 200))
    return bevel(im, dark=0.72, light=1.18)


def _tracer(w: int, h: int, core, trail) -> Image.Image:
    im = img(w, h)
    ys, xs = np.mgrid[0:h, 0:w]
    t = (xs + 0.5) / w
    cy = h / 2
    prof = np.clip(1 - np.abs((ys + 0.5 - cy) / (h / 2)), 0, 1)
    a = prof * np.clip(t ** 1.3, 0, 1)
    over(im, tint_mask(np.clip(a * 0.95, 0, 1), trail))
    over(im, tint_mask(np.clip((prof ** 2) * (t ** 5) * 1.6, 0, 1), core))
    return im


def gen_bullet() -> Image.Image:
    return _tracer(14, 4, P["fire_core"], P["fire_md"])


def gen_pellet() -> Image.Image:
    return _tracer(7, 4, P["fire_core"], P["fire_md"])


def gen_light_radial() -> Image.Image:
    S = 256
    f = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 1.0)
    f = f ** 1.0
    f = f * f * (3 - 2 * f)          # smoothstep: quadratic-ish, no hard rim
    f = np.clip(f + (bayer(S, S) - 0.5) * (1.6 / 255.0), 0, 1)
    return white_mask(S, S, f)


def gen_light_soft() -> Image.Image:
    S = 128
    f = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 1.0)
    f = f ** 2.1
    f = np.clip(f + (bayer(S, S) - 0.5) * (1.6 / 255.0), 0, 1)
    return white_mask(S, S, f)


def _fog(size: int, cells: float, octaves: int, target: float, seed: int,
         streaks: float = 0.0) -> Image.Image:
    n = nrm(fbm(size, size, cells, octaves, seed, persistence=0.55))
    f = n ** 1.35
    if streaks > 0:
        s = nrm(fbm(size, size, cells * 0.6, 2, seed + 77))
        s = np.clip((s - 0.68) * 3.2, 0, 1)
        f = np.clip(f + s * streaks, 0, 1)
    f = f * (target / max(f.mean(), 1e-6))
    f = np.clip(f, 0, 1)
    # re-tune after the clip so the stated average alpha actually holds
    for _ in range(4):
        f = np.clip(f * (target / max(f.mean(), 1e-6)), 0, 1)
    f = np.clip(f + (bayer(size, size) - 0.5) * (1.8 / 255.0), 0, 1)
    return white_mask(size, size, f)


def gen_fog_a() -> Image.Image:
    return _fog(512, 3.0, 3, 0.33, SEED + 7001)


def gen_fog_b() -> Image.Image:
    return _fog(512, 6.0, 4, 0.26, SEED + 7002)


def gen_fog_c() -> Image.Image:
    return _fog(512, 12.0, 4, 0.18, SEED + 7003, streaks=0.45)


def gen_noise() -> Image.Image:
    S = 256
    n = nrm(fbm(S, S, 32.0, 4, SEED + 7101, persistence=0.62))
    v = np.round(np.clip(n, 0, 1) * 255).astype(np.uint8)
    a = np.dstack([v, v, v, np.full((S, S), 255, np.uint8)])
    return Image.fromarray(a, "RGBA")


def gen_moon() -> Image.Image:
    S = 96
    im = img(S, S)
    halo = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 2.6)
    over(im, tint_mask(halo * 0.42, P["snow_md"]))
    disc = soft_ellipse(S, S, S / 2, S / 2, S * 0.34, S * 0.34, 0.12)
    body = (disc > 0.02)
    n = nrm(fbm(S, S, 6.0, 3, SEED + 7201))
    a = np.array(im)
    cols = ramp(n, [P["snow_dk"], P["snow_md"], P["snow_md"], P["snow_hi"]])
    a[body, 0:3] = cols[body]
    a[body, 3] = 255
    im = Image.fromarray(a, "RGBA")
    d = dr(im)
    rng = np.random.default_rng(SEED + 7202)
    for ci in range(9):
        r = (0.25 + float(rng.random()) * 0.72) * S * 0.28
        ang = (ci / 9 + float(rng.random()) * 0.08) * math.tau
        cx = S / 2 + math.cos(ang) * r
        cy = S / 2 + math.sin(ang) * r
        rr = 2 + float(rng.random()) * 5
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=C("snow_dk"))
        d.arc([cx - rr, cy - rr, cx + rr, cy + rr], 180, 320, fill=C("snow_hi"))
    # terminator shading on the lower-right
    sh_f = np.clip(((np.mgrid[0:S, 0:S][1] + np.mgrid[0:S, 0:S][0]) / (2 * S) - 0.52)
                   * 2.4, 0, 1)
    a = np.array(im).astype(np.float32)
    mask = a[..., 3] > 200
    for i in range(3):
        a[..., i] = np.where(mask, a[..., i] * (1 - sh_f * 0.35), a[..., i])
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def gen_sun() -> Image.Image:
    S = 192
    im = img(S, S)
    halo = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 2.2)
    over(im, tint_mask(halo * 0.55, P["fire_md"]))
    halo2 = soft_ellipse(S, S, S / 2, S / 2, S * 0.36, S * 0.36, 1.4)
    over(im, tint_mask(halo2 * 0.85, P["fire_md"]))
    disc = soft_ellipse(S, S, S / 2, S / 2, S * 0.23, S * 0.23, 0.10)
    over(im, tint_mask((disc > 0.02).astype(float), P["fire_core"]))
    inner = soft_ellipse(S, S, S / 2, S / 2, S * 0.21, S * 0.21, 0.6)
    over(im, tint_mask(inner * 0.75, (255, 255, 255)))
    return im


def gen_panel() -> Image.Image:
    S = 64
    im = img(S, S)
    d = dr(im)
    d.rectangle([0, 0, S - 1, S - 1], fill=alpha(C("ui_panel"), 224))
    d.rectangle([0, 0, S - 1, S - 1], outline=C("ui_edge"), width=2)
    d.rectangle([2, 2, S - 3, S - 3], outline=alpha(C("ui_text"), 46))
    # corner accents live strictly inside the 16px corners so the centre stays flat
    for cx0, cy0, sx, sy in ((2, 2, 1, 1), (S - 3, 2, -1, 1),
                             (2, S - 3, 1, -1), (S - 3, S - 3, -1, -1)):
        d.line([cx0, cy0, cx0 + sx * 6, cy0], fill=C("ui_accent", 150))
        d.line([cx0, cy0, cx0, cy0 + sy * 6], fill=C("ui_accent", 150))
    return im


def gen_vignette() -> Image.Image:
    W, H = 512, 288
    ys, xs = np.mgrid[0:H, 0:W]
    nx = (xs + 0.5) / W * 2 - 1
    ny = (ys + 0.5) / H * 2 - 1
    r = np.sqrt(nx * nx + ny * ny) / math.sqrt(2)
    f = np.clip((r - 0.34) / 0.66, 0, 1) ** 1.7 * 0.85
    f = np.clip(f + (bayer(W, H) - 0.5) * (1.6 / 255.0), 0, 1)
    return tint_mask(f, (0, 0, 0))


def gen_joy_base() -> Image.Image:
    S = 176
    im = img(S, S)
    d = dr(im)
    d.ellipse([2, 2, S - 3, S - 3], fill=alpha(C("ui_bg"), 96))
    d.ellipse([2, 2, S - 3, S - 3], outline=alpha(C("ui_text"), 110), width=3)
    d.ellipse([26, 26, S - 27, S - 27], outline=alpha(C("ui_text"), 64), width=2)
    for i in range(4):
        a = i / 4 * math.tau
        x0 = S / 2 + math.cos(a) * (S / 2 - 16)
        y0 = S / 2 + math.sin(a) * (S / 2 - 16)
        x1 = S / 2 + math.cos(a) * (S / 2 - 6)
        y1 = S / 2 + math.sin(a) * (S / 2 - 6)
        d.line([x0, y0, x1, y1], fill=alpha(C("ui_text"), 150), width=3)
    return im


def gen_joy_thumb() -> Image.Image:
    S = 80
    im = img(S, S)
    g = soft_ellipse(S, S, S / 2, S / 2, S / 2 - 2, S / 2 - 2, 0.9)
    over(im, tint_mask((g > 0.02).astype(float) * 0.34, P["ui_text"]))
    d = dr(im)
    d.ellipse([2, 2, S - 3, S - 3], outline=alpha(C("ui_text"), 200), width=3)
    d.ellipse([14, 12, S - 22, S - 30], fill=alpha(C("ui_text"), 70))
    return im


def gen_crosshair() -> Image.Image:
    S = 36
    im = img(S, S)
    d = dr(im)
    c = C("ui_accent")
    for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        bx = S / 2 + sx * 15
        by = S / 2 + sy * 15
        d.line([bx, by, bx - sx * 8, by], fill=c, width=2)
        d.line([bx, by, bx, by - sy * 8], fill=c, width=2)
    d.rectangle([S / 2 - 1, S / 2 - 1, S / 2, S / 2], fill=C("snow_hi"))
    d.point((S / 2 - 2, S / 2 - 2), fill=alpha(c, 170))
    return im


def gen_btn_round() -> Image.Image:
    S = 72
    im = img(S, S)
    d = dr(im)
    d.ellipse([2, 2, S - 3, S - 3], fill=alpha(C("ui_panel"), 150))
    d.ellipse([2, 2, S - 3, S - 3], outline=alpha(C("ui_text"), 170), width=3)
    d.arc([5, 5, S - 6, S - 6], 170, 330, fill=alpha(C("ui_text"), 70), width=4)
    return im


def gen_ember() -> Image.Image:
    S = 8
    f = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 1.5)
    im = tint_mask(f * 0.9, P["fire_dk"])
    over(im, tint_mask(np.clip(f ** 2.4 * 1.5, 0, 1), P["fire_md"]))
    over(im, tint_mask(np.clip(f ** 5 * 1.8, 0, 1), P["fire_core"]))
    return im


def gen_ground_crack() -> Image.Image:
    S = 48
    im = img(S, S)
    # raised dirt rim first, then the dark hole over it
    rim = soft_ellipse(S, S, S / 2, S / 2, S * 0.46, S * 0.42, 0.9)
    ring = np.clip((rim - 0.08) * 2.0, 0, 1) - np.clip((rim - 0.42) * 2.6, 0, 1)
    over(im, tint_mask(np.clip(ring, 0, 1) * 0.72, P["dirt_md"]))
    hole = blob_mask(S, S, S / 2, S / 2, S * 0.30, S * 0.26, SEED + 7301, 0.30, 5)
    a = np.array(im)
    a[hole, 0:3] = np.array(P["dirt_dk"], np.uint8)
    a[hole, 3] = 195
    im = Image.fromarray(a, "RGBA")
    d = dr(im)
    rng = np.random.default_rng(SEED + 7302)
    for _ in range(9):
        ang = float(rng.random()) * math.tau
        x, y = S / 2, S / 2
        pts = [(x, y)]
        for _ in range(int(rng.integers(3, 7))):
            ang += (float(rng.random()) - 0.5) * 0.9
            x += math.cos(ang) * 3.4
            y += math.sin(ang) * 3.4
            pts.append((x, y))
        d.line(pts, fill=alpha(sh(C("dirt_dk"), 0.55), 190))
    for _ in range(22):
        ang = float(rng.random()) * math.tau
        r = S * (0.22 + float(rng.random()) * 0.22)
        d.point((S / 2 + math.cos(ang) * r, S / 2 + math.sin(ang) * r),
                fill=alpha(C("dirt_lt"), 210))
    return im


# ------------------------------------------------------------------- wordmark

def _blockify(m: Image.Image, b: int) -> Image.Image:
    w, h = m.size
    sm = m.resize((max(1, w // b), max(1, h // b)), Image.BOX)
    sm = sm.point(lambda v: 255 if v > 118 else 0)
    return sm.resize((sm.width * b, sm.height * b), Image.NEAREST)


def _title_letter_mask(ch: str, w: int, h: int, t: int) -> Image.Image:
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    if ch == "O":
        d.ellipse([0, 0, w - 1, h - 1], fill=255)
        d.ellipse([t, t, w - 1 - t, h - 1 - t], fill=0)
    elif ch == "P":
        bh = int(h * 0.62)
        d.ellipse([0, 0, w - 1, bh], fill=255)
        d.ellipse([t, t, w - 1 - t, bh - t], fill=0)
        d.rectangle([0, 0, t - 1, h - 1], fill=255)
    elif ch == "G":
        d.ellipse([0, 0, w - 1, h - 1], fill=255)
        d.ellipse([t, t, w - 1 - t, h - 1 - t], fill=0)
        d.rectangle([int(w * 0.52), int(h * 0.26), w, int(h * 0.48)], fill=0)
        d.rectangle([int(w * 0.44), int(h * 0.48), w - 1 - int(t * 0.25),
                     int(h * 0.48) + t - 6], fill=255)
    return m


def gen_title_opg() -> Image.Image:
    W, H = 760, 220
    im = img(W, H)
    LW, LH, T, B = 185, 150, 46, 5
    gap = 34
    total = LW * 3 + gap * 2
    x0 = (W - total) // 2
    y0 = 10
    rng = np.random.default_rng(SEED + 9001)

    for li, ch in enumerate("OPG"):
        m = _blockify(_title_letter_mask(ch, LW, LH, T), B)
        mk = np.array(m) > 127
        lh, lw = mk.shape
        # chips: knock a few blocks out of the silhouette
        for _ in range(5):
            bx = int(rng.integers(0, lw // B)) * B
            by = int(rng.integers(0, lh // B)) * B
            if mk[by:by + B, bx:bx + B].all():
                # only chip blocks that touch the outline
                nb = mk[max(0, by - B):by + 2 * B, max(0, bx - B):bx + 2 * B]
                if not nb.all():
                    mk[by:by + B, bx:bx + B] = False

        ys, xs = np.mgrid[0:lh, 0:lw]
        # cold steel face: vertical gradient, slightly brighter on the left
        g = np.clip(ys / lh * 1.05 - xs / lw * 0.12, 0, 1)
        face = ramp(1.0 - g, [P["rock_md"], P["rock_lt"], P["rock_hi"],
                              P["metal_hi"], P["snow_hi"]])
        a = np.zeros((lh, lw, 4), np.uint8)
        a[..., 0:3] = face
        a[..., 3] = np.where(mk, 255, 0)
        letter = Image.fromarray(a, "RGBA")

        # warm orange rim-light from below
        arr = np.array(letter).astype(np.float32)
        below_empty = np.zeros_like(mk)
        below_empty[:-B] = ~mk[B:]
        below_empty[-B:] = True
        rim = mk & below_empty
        rim2 = np.zeros_like(mk)
        rim2[B:] = rim[:-B]
        rim2 &= mk
        for i in range(3):
            arr[rim, i] = P["fire_md"][i]
            arr[rim2, i] = arr[rim2, i] * 0.35 + P["fire_dk"][i] * 0.65
        # top-left chisel highlight
        up_empty = np.zeros_like(mk)
        up_empty[B:] = ~mk[:-B]
        up_empty[:B] = True
        left_empty = np.zeros_like(mk)
        left_empty[:, B:] = ~mk[:, :-B]
        left_empty[:, :B] = True
        hi = mk & (up_empty | left_empty) & ~rim & ~rim2
        for i in range(3):
            arr[hi, i] = P["snow_hi"][i]
        letter = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")

        # cracks
        dl = dr(letter)
        for _ in range(3):
            cands = np.nonzero(mk)
            k = int(rng.integers(0, len(cands[0])))
            x, y = int(cands[1][k]), int(cands[0][k])
            pts = [(x, y)]
            ang = float(rng.random()) * math.tau
            for _ in range(4):
                ang += (float(rng.random()) - 0.5) * 1.1
                x += math.cos(ang) * B * 2
                y += math.sin(ang) * B * 2
                pts.append((x, y))
            dl.line(pts, fill=alpha(sh(C("rock_dk"), 0.55), 220), width=B)

        lx = x0 + li * (LW + gap)
        la = np.array(letter)[..., 3]
        # deep shadow behind, then a hard dark outline so the letter cuts out
        shd = tint_mask((la / 255.0) * 0.78, (5, 7, 14))
        shd = shd.filter(ImageFilter.GaussianBlur(1.2))
        over(im, shd, (lx + 8, y0 + 11))
        grown = Image.fromarray(la, "L").filter(ImageFilter.MaxFilter(2 * B + 1))
        over(im, tint_mask(np.array(grown) / 255.0 * 0.95, (10, 13, 22)), (lx, y0))
        over(im, letter, (lx, y0))

    # letterspaced subtitle
    sub = "SURVIVE THE NIGHT"
    sc, extra = 3, 9
    adv = 5 * sc + extra
    tw = len(sub) * adv - extra
    sx = (W - tw) // 2
    sy = 180
    d = dr(im)
    px = np.array(im)
    for i, ch in enumerate(sub):
        gm = _glyph_mask(ch if ch in GLYPHS else " ")
        big = np.repeat(np.repeat(gm, sc, axis=0), sc, axis=1)
        gy, gx = big.shape
        ox = sx + i * adv
        sub_px = px[sy:sy + gy, ox:ox + gx]
        sub_px[big] = (*P["snow_md"], 255)
    im = Image.fromarray(px, "RGBA")
    d = dr(im)
    d.line([sx - 16, sy + 10, sx - 6, sy + 10], fill=alpha(C("ui_accent"), 200), width=2)
    d.line([sx + tw + 6, sy + 10, sx + tw + 16, sy + 10],
           fill=alpha(C("ui_accent"), 200), width=2)
    return im


# ------------------------------------------------------------------ particles

def _shard(S: int, seed: int, cols, long_axis=1.0) -> Image.Image:
    rng = np.random.default_rng(seed)
    im = img(S, S)
    d = dr(im)
    n = 4
    pts = []
    for i in range(n):
        a = i / n * math.tau + float(rng.random()) * 0.5
        r = S * (0.22 + float(rng.random()) * 0.22)
        pts.append((S / 2 + math.cos(a) * r * long_axis, S / 2 + math.sin(a) * r))
    d.polygon(pts, fill=cols[1])
    d.line([pts[0], pts[1]], fill=cols[2])
    d.line([pts[2], pts[3]], fill=cols[0])
    return bevel(im, dark=0.72, light=1.20)


def _soft_dot(S: int, color, power=1.4, a=1.0) -> Image.Image:
    f = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, power)
    return tint_mask(f * a, color)


def gen_p_spark() -> Image.Image:
    im = _soft_dot(8, P["fire_md"], 1.2, 0.85)
    f = soft_ellipse(8, 8, 4, 4, 4, 4, 1.2)
    over(im, tint_mask(np.clip(f ** 3 * 1.8, 0, 1), P["fire_core"]))
    return im


def gen_p_blood() -> Image.Image:
    im = img(8, 8)
    m = blob_mask(8, 8, 4, 4, 2.6, 2.4, SEED + 8001, 0.34, 4)
    a = np.zeros((8, 8, 4), np.uint8)
    a[..., 0:3] = np.array(P["blood"], np.uint8)
    a[m, 0:3] = np.array(P["blood"], np.uint8)
    a[..., 3] = np.where(m, 255, 0)
    return bevel(Image.fromarray(a, "RGBA"), dark=0.65, light=1.30)


def gen_p_bone() -> Image.Image:
    return _shard(8, SEED + 8002, (P["bone_dk"], P["bone_md"], P["bone_hi"]), 1.25)


def gen_p_wood() -> Image.Image:
    return _shard(8, SEED + 8003, (P["wood_dk"], P["wood_md"], P["wood_lt"]), 1.35)


def gen_p_dirt() -> Image.Image:
    return _shard(8, SEED + 8004, (P["dirt_dk"], P["dirt_dk"], P["dirt_md"]), 1.0)


def gen_p_leaf() -> Image.Image:
    im = img(8, 8)
    d = dr(im)
    d.polygon([(1, 4), (4, 1), (7, 4), (4, 7)], fill=C("pine_md"))
    d.line([(1, 4), (7, 4)], fill=C("pine_hi"))
    d.point((5, 5), fill=C("pine_dk"))
    return bevel(im, dark=0.72, light=1.22)


def gen_p_smoke() -> Image.Image:
    S = 28
    f = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 1.9)
    n = nrm(fbm(S, S, 3.0, 2, SEED + 8005))
    f = np.clip(f * (0.65 + n * 0.6), 0, 1)
    return tint_mask(f * 0.72, P["path_md"])


def gen_p_dust() -> Image.Image:
    S = 18
    f = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 2.2)
    return tint_mask(f * 0.48, P["path_lt"])


def gen_p_glow() -> Image.Image:
    S = 16
    f = soft_ellipse(S, S, S / 2, S / 2, S / 2, S / 2, 2.0)
    f = np.clip(f + (bayer(S, S) - 0.5) * (2.0 / 255.0), 0, 1)
    return white_mask(S, S, f)


def gen_p_casing() -> Image.Image:
    im = img(7, 5)
    d = dr(im)
    brass = mix(C("ui_accent"), C("wood_hi"), 0.35)
    d.rectangle([0, 1, 5, 3], fill=brass)
    d.line([0, 1, 5, 1], fill=lift(brass, 0.45))
    d.rectangle([5, 1, 6, 3], fill=C("metal_lt"))
    d.point((0, 3), fill=sh(brass, 0.6))
    return im


# ==========================================================================
#  GENERATORS TABLE
# ==========================================================================

def _dim(key: str) -> tuple[int, int]:
    for group in (MANIFEST["props"], MANIFEST["images"], MANIFEST["particles"]["items"]):
        for e in group:
            if e["key"] == key:
                return e["w"], e["h"]
    raise KeyError(key)


def _key_seed(key: str) -> int:
    """Stable per-asset seed. NOT hash(): Python randomises string hashes per run."""
    return SEED + (zlib.crc32(key.encode()) % 100000)


def _p(key, fn, **kw):
    w, h = _dim(key)
    return lambda: fn(w, h, _key_seed(key), **kw)


PROP_GENERATORS = {
    "tree_pine_a": _p("tree_pine_a", pine, snow=True),
    "tree_pine_b": _p("tree_pine_b", pine, snow=True),
    "tree_pine_c": _p("tree_pine_c", pine, snow=False),
    "tree_dead_a": _p("tree_dead_a", dead_tree),
    "tree_dead_b": _p("tree_dead_b", dead_tree),
    "shrub_a": _p("shrub_a", prop_shrub),
    "shrub_b": _p("shrub_b", prop_shrub, scraggly=True),
    "shrub_c": _p("shrub_c", prop_shrub, berries=True),
    "rock_small_a": _p("rock_small_a", prop_rock),
    "rock_small_b": _p("rock_small_b", prop_rock, angular=True),
    "rock_med_a": _p("rock_med_a", prop_rock, mossy=True),
    "rock_med_b": _p("rock_med_b", prop_rock, angular=True),
    "boulder_a": _p("boulder_a", prop_rock, snowcap=True, cracked=True, gy_frac=0.84),
    "boulder_b": _p("boulder_b", prop_rock, snowcap=True, gy_frac=0.84),
    "stump": _p("stump", prop_stump),
    "fence_h": _p("fence_h", prop_fence_h),
    "fence_v": _p("fence_v", prop_fence_v),
    "haystack": _p("haystack", prop_haystack),
    "gravestone_a": _p("gravestone_a", prop_gravestone),
    "gravestone_b": _p("gravestone_b", prop_gravestone, cross=True),
    "cart": _p("cart", prop_cart),
    "well": _p("well", prop_well),
    "barrel": _p("barrel", prop_barrel),
    "logpile": _p("logpile", prop_logpile),
    "bridge_h": _p("bridge_h", prop_bridge, horizontal=True),
    "bridge_v": _p("bridge_v", prop_bridge, horizontal=False),
    "building_cabin_a": _p("building_cabin_a", building, kind="cabin_a"),
    "building_cabin_b": _p("building_cabin_b", building, kind="cabin_b"),
    "building_barn": _p("building_barn", building, kind="barn"),
    "building_shed": _p("building_shed", building, kind="shed"),
    "building_church": _p("building_church", building, kind="church"),
}

SHEET_GENERATORS = {
    "player": gen_player,
    "zombie": gen_zombie,
    "skeleton": gen_skeleton,
    "brute": gen_brute,
    "crate": gen_crate,
    "torch": gen_torch,
    "muzzle_flash": gen_muzzle_flash,
    "slash": gen_slash,
    "blood_splat": gen_blood_splat,
    "light_cone": gen_light_cone,
    "pickup": gen_pickup,
    "icons": gen_icons,
    "font_small": gen_font_small,
    "font_big": gen_font_big,
}

IMAGE_GENERATORS = {
    "shovel": gen_shovel,
    "handgun": gen_handgun,
    "shotgun": gen_shotgun,
    "flashlight_held": gen_flashlight_held,
    "bullet": gen_bullet,
    "pellet": gen_pellet,
    "light_radial": gen_light_radial,
    "light_soft": gen_light_soft,
    "fog_a": gen_fog_a,
    "fog_b": gen_fog_b,
    "fog_c": gen_fog_c,
    "noise": gen_noise,
    "moon": gen_moon,
    "sun": gen_sun,
    "title_opg": gen_title_opg,
    "panel": gen_panel,
    "vignette": gen_vignette,
    "joy_base": gen_joy_base,
    "joy_thumb": gen_joy_thumb,
    "crosshair": gen_crosshair,
    "btn_round": gen_btn_round,
    "ember": gen_ember,
    "ground_crack": gen_ground_crack,
}

PARTICLE_GENERATORS = {
    "p_spark": gen_p_spark,
    "p_blood": gen_p_blood,
    "p_bone": gen_p_bone,
    "p_wood": gen_p_wood,
    "p_dirt": gen_p_dirt,
    "p_smoke": gen_p_smoke,
    "p_dust": gen_p_dust,
    "p_casing": gen_p_casing,
    "p_leaf": gen_p_leaf,
    "p_glow": gen_p_glow,
}


def build_jobs() -> list[tuple[str, object, tuple[int, int]]]:
    """(filename, callable, expected (w,h)) for every asset the manifest declares."""
    jobs: list[tuple[str, object, tuple[int, int]]] = []
    ts = MANIFEST["tileset"]
    jobs.append((Path(ts["file"]).name, gen_tiles,
                 (ts["tileWidth"] * ts["cols"], ts["tileHeight"] * ts["rows"])))

    for e in MANIFEST["props"]:
        jobs.append((Path(e["file"]).name, PROP_GENERATORS[e["key"]], (e["w"], e["h"])))

    for s in MANIFEST["spritesheets"]:
        cols = s.get("cols") or s["frames"]
        rows = (s["frames"] + cols - 1) // cols
        jobs.append((Path(s["file"]).name, SHEET_GENERATORS[s["key"]],
                     (s["frameWidth"] * cols, s["frameHeight"] * rows)))

    for e in MANIFEST["images"]:
        jobs.append((Path(e["file"]).name, IMAGE_GENERATORS[e["key"]], (e["w"], e["h"])))

    for e in MANIFEST["particles"]["items"]:
        jobs.append((Path(e["file"]).name, PARTICLE_GENERATORS[e["key"]],
                     (e["w"], e["h"])))
    return jobs


def main(argv: list[str]) -> int:
    ART.mkdir(parents=True, exist_ok=True)
    filters = [a for a in argv if not a.startswith("-")]
    jobs = build_jobs()
    if filters:
        jobs = [j for j in jobs if any(f in j[0] for f in filters)]
    total = 0
    bad = 0
    for name, fn, (ew, eh) in jobs:
        im = fn()
        if im.size != (ew, eh):
            print(f"  !! {name}: generated {im.size}, manifest wants {(ew, eh)}")
            bad += 1
        if im.mode != "RGBA":
            im = im.convert("RGBA")
        path = ART / name
        im.save(path, "PNG", optimize=True)
        total += path.stat().st_size
    print(f"gen_art: wrote {len(jobs)} files, {total / 1024:.0f} KiB"
          + (f", {bad} SIZE MISMATCH" if bad else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
