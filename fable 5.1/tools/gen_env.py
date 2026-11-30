#!/usr/bin/env python3
"""
OPG environment texture generator (tiles, props, buildings, lights, fog, menu).

Deterministic (fixed seeds) and idempotent. Run from the project folder:

    python3 tools/gen_env.py

Writes PNGs into public/assets/textures/ at the exact sizes listed in
src/config.js (TEX manifest). Only numpy + Pillow are used.

Conventions: every image is built as a float32 RGBA array (H, W, 4) with
straight (non-premultiplied) alpha in 0..1. Textures are "daylight" coloured;
the game's lightmap darkens them at runtime.
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'public', 'assets', 'textures'))
SS = 4  # supersampling factor for vector masks

# Expected output sizes (mirrors TEX in src/config.js for the env subset).
MANIFEST = {
    'tiles': (384, 192),
    'tree_pine_1': (128, 128), 'tree_pine_2': (128, 128), 'tree_pine_3': (112, 112),
    'tree_oak': (128, 128), 'tree_dead': (96, 96),
    'shrub_1': (48, 48), 'shrub_2': (56, 48), 'shrub_berry': (48, 48),
    'rock_small': (36, 32), 'rock_med': (64, 56), 'boulder_1': (112, 96), 'boulder_2': (128, 104),
    'stump': (40, 40), 'log': (80, 28),
    'house_1': (240, 192), 'house_2': (288, 240), 'house_3': (192, 192),
    'barn': (336, 256), 'chapel': (240, 288),
    'well': (80, 80), 'cart': (96, 64), 'fence_h': (96, 20), 'fence_v': (20, 96),
    'hay': (64, 56), 'barrel': (40, 40), 'crate': (44, 44), 'gravestone': (32, 40),
    'mound': (56, 40), 'torch': (28, 28), 'torch_flame': (96, 32),
    'light_radial': (256, 256), 'light_cone': (768, 512),
    'fog_1': (1024, 1024), 'fog_2': (1024, 1024),
    'menu_bg': (1440, 900), 'vignette': (1440, 900),
}

# ---------------------------------------------------------------------------
# basic math / colour helpers
# ---------------------------------------------------------------------------

def clamp01(a):
    return np.clip(a, 0.0, 1.0)


def smoothstep(e0, e1, x):
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def col(r, g, b):
    return np.array([r, g, b], np.float32)


def hexc(h):
    h = h.lstrip('#')
    return col(int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def grid(w, h):
    ys, xs = np.mgrid[0:h, 0:w]
    return xs.astype(np.float32) + 0.5, ys.astype(np.float32) + 0.5


def norm01(a):
    lo, hi = float(a.min()), float(a.max())
    if hi - lo < 1e-9:
        return np.zeros_like(a)
    return (a - lo) / (hi - lo)


def rng_for(seed):
    return np.random.default_rng(seed)

# ---------------------------------------------------------------------------
# noise
# ---------------------------------------------------------------------------

def value_noise(w, h, fx, fy, rng):
    """Periodic value noise with fx x fy lattice cells spanning w x h px.
    Tiles seamlessly in both axes."""
    fx = max(1, int(fx))
    fy = max(1, int(fy))
    lat = rng.random((fy, fx)).astype(np.float32)
    xs = (np.arange(w, dtype=np.float32) + 0.5) * fx / w
    ys = (np.arange(h, dtype=np.float32) + 0.5) * fy / h
    x0 = np.floor(xs).astype(int)
    y0 = np.floor(ys).astype(int)
    tx = xs - x0
    ty = ys - y0
    tx = tx * tx * tx * (tx * (tx * 6 - 15) + 10)
    ty = ty * ty * ty * (ty * (ty * 6 - 15) + 10)
    x0 %= fx
    y0 %= fy
    x1 = (x0 + 1) % fx
    y1 = (y0 + 1) % fy
    a = lat[np.ix_(y0, x0)]
    b = lat[np.ix_(y0, x1)]
    c = lat[np.ix_(y1, x0)]
    d = lat[np.ix_(y1, x1)]
    tx = tx[None, :]
    ty = ty[:, None]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


def fbm(w, h, fx, fy, octaves, rng, gain=0.5, lac=2.0):
    """Tileable multi-octave noise normalised to roughly 0..1."""
    out = np.zeros((h, w), np.float32)
    amp = 1.0
    tot = 0.0
    for _ in range(octaves):
        out += amp * value_noise(w, h, min(fx, w), min(fy, h), rng)
        tot += amp
        amp *= gain
        fx *= lac
        fy *= lac
    return out / tot


def ridged(w, h, fx, fy, octaves, rng):
    """Turbulence-style noise: sharp creases (good for cracks / wisps)."""
    out = np.zeros((h, w), np.float32)
    amp = 1.0
    tot = 0.0
    for _ in range(octaves):
        n = value_noise(w, h, min(fx, w), min(fy, h), rng)
        out += amp * (1.0 - np.abs(n * 2 - 1))
        tot += amp
        amp *= 0.5
        fx *= 2
        fy *= 2
    return out / tot

# ---------------------------------------------------------------------------
# blur (separable box blur x3 ~ gaussian), optional wrap
# ---------------------------------------------------------------------------

def _box1d(a, r, axis, wrap):
    if r <= 0:
        return a
    n = a.shape[axis]
    if wrap:
        pad = [(0, 0), (0, 0)]
        pad[axis] = (r, r)
        p = np.pad(a, pad, mode='wrap')
    else:
        pad = [(0, 0), (0, 0)]
        pad[axis] = (r, r)
        p = np.pad(a, pad, mode='edge')
    c = np.cumsum(p, axis=axis, dtype=np.float64)
    zero_shape = list(c.shape)
    zero_shape[axis] = 1
    c = np.concatenate([np.zeros(zero_shape), c], axis=axis)
    if axis == 0:
        out = c[2 * r + 1:2 * r + 1 + n, :] - c[0:n, :]
    else:
        out = c[:, 2 * r + 1:2 * r + 1 + n] - c[:, 0:n]
    return (out / (2 * r + 1)).astype(np.float32)


def blur(a, radius, wrap=False, passes=3):
    """Approximate gaussian blur of a 2D or 3D (H,W,C) float array."""
    if radius <= 0:
        return a
    r = max(1, int(round(radius / math.sqrt(passes) * 1.2)))
    if a.ndim == 3:
        return np.stack([blur(a[..., i], radius, wrap, passes) for i in range(a.shape[2])], axis=2)
    out = a.astype(np.float32)
    for _ in range(passes):
        out = _box1d(out, r, 0, wrap)
        out = _box1d(out, r, 1, wrap)
    return out

# ---------------------------------------------------------------------------
# layers & compositing (straight alpha)
# ---------------------------------------------------------------------------

def layer(w, h):
    return np.zeros((h, w, 4), np.float32)


def solid(w, h, rgb, alpha):
    """RGBA layer with constant/array rgb and alpha mask."""
    L = np.zeros((h, w, 4), np.float32)
    rgb = np.asarray(rgb, np.float32)
    if rgb.ndim == 1:
        L[..., :3] = rgb[None, None, :]
    else:
        L[..., :3] = rgb
    L[..., 3] = clamp01(alpha)
    return L


def over(dst, src):
    """src-over composite, returns new array."""
    sa = src[..., 3:4]
    da = dst[..., 3:4]
    oa = sa + da * (1 - sa)
    rgb = src[..., :3] * sa + dst[..., :3] * da * (1 - sa)
    safe = np.where(oa > 1e-6, oa, 1.0)
    out = np.concatenate([rgb / safe, oa], axis=2)
    out[..., :3] = np.where(oa > 1e-6, out[..., :3], 0.0)
    return out.astype(np.float32)


def paint(dst, mask, rgb, alpha=1.0):
    """Paint rgb (3-vector or HxWx3) through mask onto dst (in place semantics via return)."""
    h, w = mask.shape
    return over(dst, solid(w, h, rgb, mask * alpha))


def multiply_rgb(L, factor, mask=None):
    """Multiply colour channels by factor (scalar / HxW / HxWx3), optionally inside mask."""
    f = np.asarray(factor, np.float32)
    if f.ndim == 2:
        f = f[..., None]
    if mask is None:
        L[..., :3] = clamp01(L[..., :3] * f)
    else:
        m = mask[..., None]
        L[..., :3] = clamp01(L[..., :3] * (1 - m) + L[..., :3] * f * m)
    return L


def shade(L, mask, amount):
    """Add amount (HxW, -1..1) to colour channels where mask (soft)."""
    L[..., :3] = clamp01(L[..., :3] + (amount * mask)[..., None])
    return L


def drop_shadow(L, dx=3, dy=4, radius=3, alpha=0.35):
    """Composite L over its own blurred, offset shadow."""
    h, w = L.shape[:2]
    a = L[..., 3]
    sh = np.zeros_like(a)
    sx0, sy0 = max(0, dx), max(0, dy)
    sh[sy0:h, sx0:w] = a[0:h - sy0, 0:w - sx0] if dx >= 0 and dy >= 0 else a[:, :]
    sh = blur(sh, radius) * alpha
    shadow = solid(w, h, col(0.02, 0.02, 0.05), sh)
    return over(shadow, L)


def to_image(L):
    a = np.clip(L, 0, 1)
    return Image.fromarray((a * 255 + 0.5).astype(np.uint8), 'RGBA')


def save(name, L):
    w, h = MANIFEST[name]
    assert L.shape[1] == w and L.shape[0] == h, f'{name}: got {L.shape[1]}x{L.shape[0]} expected {w}x{h}'
    to_image(L).save(os.path.join(OUT, name + '.png'))
    print(f'  {name + ".png":22s} {w:5d}x{h:<5d}')

# ---------------------------------------------------------------------------
# masks (anti-aliased via supersampling or analytic)
# ---------------------------------------------------------------------------

def poly_mask(w, h, pts, ss=SS):
    im = Image.new('L', (w * ss, h * ss), 0)
    d = ImageDraw.Draw(im)
    d.polygon([(x * ss, y * ss) for x, y in pts], fill=255)
    im = im.resize((w, h), Image.BOX)
    return np.asarray(im, np.float32) / 255.0


def polys_mask(w, h, polys, ss=SS):
    im = Image.new('L', (w * ss, h * ss), 0)
    d = ImageDraw.Draw(im)
    for pts in polys:
        d.polygon([(x * ss, y * ss) for x, y in pts], fill=255)
    im = im.resize((w, h), Image.BOX)
    return np.asarray(im, np.float32) / 255.0


def ellipse_mask(w, h, cx, cy, rx, ry, soft=1.0):
    X, Y = grid(w, h)
    d = np.sqrt(((X - cx) / rx) ** 2 + ((Y - cy) / ry) ** 2)
    # convert normalised distance to approx pixels for the soft edge
    rr = (rx + ry) * 0.5
    return smoothstep(soft / rr, -soft / rr, d - 1.0)


def rect_mask(w, h, x0, y0, x1, y1, ss=SS):
    im = Image.new('L', (w * ss, h * ss), 0)
    d = ImageDraw.Draw(im)
    d.rectangle([x0 * ss, y0 * ss, x1 * ss - 1, y1 * ss - 1], fill=255)
    im = im.resize((w, h), Image.BOX)
    return np.asarray(im, np.float32) / 255.0


def rrect_mask(w, h, x0, y0, x1, y1, r, ss=SS):
    im = Image.new('L', (w * ss, h * ss), 0)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([x0 * ss, y0 * ss, x1 * ss - 1, y1 * ss - 1], radius=r * ss, fill=255)
    im = im.resize((w, h), Image.BOX)
    return np.asarray(im, np.float32) / 255.0


def lines_mask(w, h, segs, width, ss=SS):
    """segs: list of ((x0,y0),(x1,y1)) or polylines [(x,y),...]."""
    im = Image.new('L', (w * ss, h * ss), 0)
    d = ImageDraw.Draw(im)
    for s in segs:
        pts = [(x * ss, y * ss) for x, y in s]
        d.line(pts, fill=255, width=max(1, int(round(width * ss))), joint='curve')
    im = im.resize((w, h), Image.BOX)
    return np.asarray(im, np.float32) / 255.0


def blob_mask(w, h, cx, cy, r, rng, wob=0.18, n=14, lobes=3):
    """Irregular blob polygon: radius modulated by random harmonics."""
    ang = np.linspace(0, 2 * math.pi, n, endpoint=False)
    rad = np.full(n, r, np.float32)
    for k in range(1, lobes + 1):
        ph = rng.random() * 2 * math.pi
        rad += r * wob / k * np.sin(k * ang + ph)
    rad += r * wob * 0.3 * (rng.random(n) - 0.5)
    pts = [(cx + rr * math.cos(a), cy + rr * math.sin(a)) for a, rr in zip(ang, rad)]
    return poly_mask(w, h, pts)


def star_mask(w, h, cx, cy, r_out, r_in, n, rng, jitter=0.12, rot=0.0):
    pts = []
    for i in range(n * 2):
        a = rot + i * math.pi / n
        r = r_out if i % 2 == 0 else r_in
        r *= 1 + (rng.random() - 0.5) * 2 * jitter
        a += (rng.random() - 0.5) * jitter * math.pi / n
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return poly_mask(w, h, pts)

# ---------------------------------------------------------------------------
# shading helpers
# ---------------------------------------------------------------------------

LIGHT_DIR = np.array([-0.55, -0.6, 0.58])
LIGHT_DIR = LIGHT_DIR / np.linalg.norm(LIGHT_DIR)


def height_shade(hmap, strength=1.0, ambient=0.55):
    """Lambert shading from a height field; returns multiplicative factor ~0.4..1.3."""
    gy, gx = np.gradient(hmap)
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(hmap)
    n = np.sqrt(nx * nx + ny * ny + nz * nz)
    dot = (nx * LIGHT_DIR[0] + ny * LIGHT_DIR[1] + nz * LIGHT_DIR[2]) / n
    dot = np.clip(dot, 0, 1)
    return ambient + (1.25 - ambient) * dot


def dome(mask, radius, power=0.6):
    """Smooth height field from a mask (blurred & clipped)."""
    h = blur(mask, radius)
    h = clamp01(h / max(1e-6, float(h.max())))
    return h ** power


def dir_shade(w, h, cx, cy, r, k=0.35):
    """Simple top-left light gradient around a centre: factor map."""
    X, Y = grid(w, h)
    return 1.0 + k * (-(X - cx) - (Y - cy)) / (r * 1.4142)


def tint_noise(w, h, fx, octaves, rng, amp):
    """Multiplicative noise factor around 1."""
    n = fbm(w, h, fx, fx, octaves, rng)
    return 1.0 + (n - 0.5) * 2 * amp


def wrapdist(X, Y, cx, cy, W, H):
    dx = (X - cx + W / 2) % W - W / 2
    dy = (Y - cy + H / 2) % H - H / 2
    return dx, dy

# ---------------------------------------------------------------------------
# TILES
# ---------------------------------------------------------------------------

TS = 48


def tile_base(rgb, rng, low_rng=None, amp_low=0.06, amp_high=0.08, f_low=2, f_high=6):
    """Opaque tile layer: base colour with shared low-freq + own high-freq variation."""
    lr = low_rng if low_rng is not None else rng
    low = fbm(TS, TS, f_low, f_low, 2, lr)
    high = fbm(TS, TS, f_high, f_high, 3, rng)
    f = 1 + (low - 0.5) * 2 * amp_low + (high - 0.5) * 2 * amp_high
    L = solid(TS, TS, rgb, np.ones((TS, TS), np.float32))
    L[..., :3] = clamp01(L[..., :3] * f[..., None])
    return L


def stamp_wrapped(L, draw_fn, ss=SS):
    """Draw with PIL at ss scale, replicating at 3x3 wrap offsets, composite onto tile L."""
    im = Image.new('RGBA', (TS * ss, TS * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for ox in (-TS, 0, TS):
        for oy in (-TS, 0, TS):
            draw_fn(d, ox * ss, oy * ss, ss)
    im = im.resize((TS, TS), Image.BOX)
    src = np.asarray(im, np.float32) / 255.0
    return over(L, src)


def c255(rgb, a=1.0):
    return tuple(int(round(float(v) * 255)) for v in rgb) + (int(round(a * 255)),)


def grass_tile(rng, low_rng, base, blade_n=46, blade_light=(0.08, 0.10, 0.05), dark_n=26, flowers=False):
    L = tile_base(base, rng, low_rng, amp_low=0.05, amp_high=0.07, f_low=2, f_high=8)
    # fine clump texture
    n = fbm(TS, TS, 12, 12, 2, rng)
    L[..., :3] = clamp01(L[..., :3] * (1 + (n - 0.5) * 0.16)[..., None])
    pts = rng.random((blade_n, 4))
    dark_pts = rng.random((dark_n, 3))

    def draw(d, ox, oy, ss):
        # dark soil specks / shadows under blades
        for px, py, s in dark_pts:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            r = (0.8 + s * 0.9) * ss
            d.ellipse([x - r, y - r * 0.6, x + r, y + r * 0.6], fill=c255(base * 0.72, 0.8))
        # light blades
        for px, py, ang, ln in pts:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            a = -math.pi / 2 + (ang - 0.5) * 1.3
            l = (2.2 + ln * 2.6) * ss
            x2 = x + math.cos(a) * l
            y2 = y + math.sin(a) * l
            c = clamp01(base + np.array(blade_light) * (0.7 + ln * 0.8))
            d.line([x, y, x2, y2], fill=c255(c, 0.9), width=max(1, int(0.9 * ss)))
    L = stamp_wrapped(L, draw)
    if flowers:
        fl = rng.random((7, 3))
        cols = [col(0.95, 0.93, 0.80), col(0.95, 0.80, 0.35), col(0.80, 0.65, 0.90), col(0.95, 0.55, 0.55)]

        def drawf(d, ox, oy, ss):
            for i, (px, py, s) in enumerate(fl):
                x = ox + px * TS * ss
                y = oy + py * TS * ss
                r = (1.1 + s * 0.6) * ss
                c = cols[i % len(cols)]
                d.ellipse([x - r, y - r, x + r, y + r], fill=c255(c, 0.95))
                d.ellipse([x - r * 0.4, y - r * 0.4, x + r * 0.4, y + r * 0.4], fill=c255(c * 0.6, 0.9))
        L = stamp_wrapped(L, drawf)
    return L


def dirt_tile(rng, base, pebbles=18, amp=0.09):
    L = tile_base(base, rng, None, amp_low=0.07, amp_high=amp, f_low=2, f_high=6)
    n = fbm(TS, TS, 16, 16, 1, rng)
    L[..., :3] = clamp01(L[..., :3] * (1 + (n - 0.5) * 0.12)[..., None])
    pts = rng.random((pebbles, 4))

    def draw(d, ox, oy, ss):
        for px, py, s, t in pts:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            r = (0.9 + s * 1.3) * ss
            c = base * (0.75 + t * 0.55)
            d.ellipse([x - r, y - r * 0.8, x + r, y + r * 0.8], fill=c255(c, 0.9))
            d.ellipse([x - r * 0.6, y - r * 0.7, x + r * 0.2, y - r * 0.1], fill=c255(clamp01(c * 1.25), 0.7))
    return stamp_wrapped(L, draw)


def mud_tile(rng):
    base = col(0.30, 0.24, 0.17)
    L = tile_base(base, rng, None, amp_low=0.08, amp_high=0.08, f_low=2, f_high=5)
    # wet sheen puddles (low-freq)
    p = fbm(TS, TS, 3, 3, 2, rng)
    pud = smoothstep(0.55, 0.72, p)
    sheen = col(0.36, 0.34, 0.33)
    L = paint(L, pud * 0.75, sheen)
    # highlight on puddle upper-left
    X, Y = grid(TS, TS)
    hl = pud * smoothstep(0.62, 0.9, fbm(TS, TS, 3, 3, 1, rng)) * 0.35
    L = paint(L, hl, col(0.55, 0.55, 0.58))
    # cracks / ridges
    r = ridged(TS, TS, 5, 5, 2, rng)
    L = paint(L, smoothstep(0.78, 0.95, r) * (1 - pud) * 0.5, base * 0.6)
    return L


def cobble_tile(rng, mortar, stone_base, cell=12, jitter=0.25, soft=0.8):
    L = tile_base(mortar, rng, None, amp_low=0.05, amp_high=0.06, f_low=2, f_high=6)
    X, Y = grid(TS, TS)
    n = TS // cell
    # jittered grid of stones, offset rows
    for j in range(n):
        for i in range(n):
            cx = (i + 0.5 + (0.5 if j % 2 else 0) + (rng.random() - 0.5) * jitter) * cell
            cy = (j + 0.5 + (rng.random() - 0.5) * jitter) * cell
            rx = cell * (0.40 + rng.random() * 0.1)
            ry = cell * (0.34 + rng.random() * 0.1)
            dx, dy = wrapdist(X, Y, cx % TS, cy % TS, TS, TS)
            ang = rng.random() * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            u = (dx * ca + dy * sa) / rx
            v = (-dx * sa + dy * ca) / ry
            d = np.sqrt(u * u + v * v)
            # slightly squarish stones
            d = d * (1 + 0.08 * np.cos(4 * np.arctan2(v, u)))
            m = smoothstep(soft / rx, -soft / rx, d - 1.0)
            tint = 0.82 + rng.random() * 0.36
            c = stone_base * tint * (1 + (rng.random() - 0.5) * np.array([0.08, 0.04, -0.06]))
            sh = 1 + 0.30 * (-(dx) - (dy)) / (rx + ry)       # top-left light
            sh = sh * (1 - 0.25 * smoothstep(0.55, 1.0, d))   # darker rim
            rgb = clamp01(c[None, None, :] * sh[..., None])
            L = paint(L, m, rgb)
    # subtle grime noise
    g = fbm(TS, TS, 10, 10, 2, rng)
    L[..., :3] = clamp01(L[..., :3] * (1 + (g - 0.5) * 0.12)[..., None])
    return L


def gravel_tile(rng):
    base = col(0.46, 0.44, 0.40)
    L = tile_base(base * 0.85, rng, None, amp_low=0.05, amp_high=0.08)
    X, Y = grid(TS, TS)
    for _ in range(70):
        cx, cy = rng.random() * TS, rng.random() * TS
        r = 1.2 + rng.random() * 2.2
        dx, dy = wrapdist(X, Y, cx, cy, TS, TS)
        d = np.sqrt(dx * dx + dy * dy * 1.3)
        m = smoothstep(0.7, -0.5, d - r)
        t = 0.75 + rng.random() * 0.55
        c = base * t * (1 + (rng.random() - 0.5) * np.array([0.10, 0.04, -0.08]))
        sh = 1 + 0.35 * (-(dx) - dy) / (r * 1.5)
        L = paint(L, m, clamp01(c[None, None, :] * sh[..., None]))
    return L


def rocky_tile(rng):
    L = dirt_tile(rng, col(0.42, 0.38, 0.30), pebbles=10)
    # patches of dark grass
    g = fbm(TS, TS, 3, 3, 2, rng)
    L = paint(L, smoothstep(0.5, 0.7, g) * 0.8, col(0.30, 0.38, 0.24))
    X, Y = grid(TS, TS)
    rock = col(0.47, 0.46, 0.43)
    placed = [(8, 12, 8.0, 0.0), (33, 31, 9.0, 0.7), (40, 6, 5.0, 2.0), (16, 38, 5.5, 1.2), (27, 17, 3.5, 0.4), (44, 44, 3.0, 2.5)]
    for (cx, cy, r, rot) in placed:
        cx += (rng.random() - 0.5) * 4
        cy += (rng.random() - 0.5) * 4
        dx, dy = wrapdist(X, Y, cx, cy, TS, TS)
        # slightly elongated, rotated, irregular outline
        ca, sa = math.cos(rot), math.sin(rot)
        u = dx * ca + dy * sa
        v = (-dx * sa + dy * ca) * 1.3
        ang = np.arctan2(v, u)
        rr = r * (1 + 0.14 * np.sin(2 * ang + rng.random() * 6) + 0.09 * np.sin(3 * ang + rng.random() * 6) + 0.05 * np.sin(6 * ang + rng.random() * 6))
        d = np.sqrt(u * u + v * v)
        m = smoothstep(0.7, -0.5, d - rr)
        # soft contact shadow, lower-right only
        su = (dx - 1.4) * ca + (dy - 1.8) * sa
        sv = (-(dx - 1.4) * sa + (dy - 1.8) * ca) * 1.3
        sm = smoothstep(2.5, -0.3, np.sqrt(su * su + sv * sv) - rr) * (1 - m)
        L = paint(L, sm * 0.4, col(0.06, 0.05, 0.05))
        t = 0.85 + rng.random() * 0.3
        # low relief: gentle top-left light, subtle rim, strong surface texture
        sh = 1 + 0.16 * (-(dx) - dy) / (r * 1.5)
        sh *= 1 - 0.18 * smoothstep(0.6, 1.0, d / rr)
        n = fbm(TS, TS, 9, 9, 3, rng)
        rgb = clamp01((rock * t)[None, None, :] * (sh * (1 + (n - 0.5) * 0.4))[..., None])
        L = paint(L, m, rgb)
        # dark edge line so it reads as a separate stone
        edge = m * smoothstep(-1.6, 0.2, d - rr)
        L = paint(L, edge * 0.55, rock * 0.45)
        # crack & lichen
        cr = smoothstep(0.86, 0.95, ridged(TS, TS, 4, 4, 2, rng)) * m
        L = paint(L, cr * 0.5, rock * 0.4)
        li = smoothstep(0.74, 0.88, fbm(TS, TS, 8, 8, 2, rng)) * m * 0.45
        L = paint(L, li, col(0.58, 0.60, 0.36))
    return L


def snow_tile(rng, patchy=False, under=None):
    base = col(0.90, 0.92, 0.96)
    L = tile_base(base, rng, None, amp_low=0.03, amp_high=0.02, f_low=2, f_high=5)
    # soft drifts: smooth, low-contrast lumps (blurred so no lattice pattern shows)
    hm = blur(fbm(TS, TS, 4, 4, 4, rng), 2, wrap=True)
    sh = height_shade(hm * 2.5, strength=1.0, ambient=0.88)
    L[..., :3] = clamp01(L[..., :3] * sh[..., None])
    # blue shadow tint in low areas, fine grain
    L[..., :3] = clamp01(L[..., :3] * (1 - (1 - norm01(hm)) * 0.10)[..., None] * np.array([0.96, 0.975, 1.03]))
    g = fbm(TS, TS, 24, 24, 1, rng)
    L[..., :3] = clamp01(L[..., :3] * (1 + (g - 0.5) * 0.05)[..., None])
    # sparkles
    sp = rng.random((9, 2))

    def draw(d, ox, oy, ss):
        for px, py in sp:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            d.ellipse([x - 0.6 * ss, y - 0.6 * ss, x + 0.6 * ss, y + 0.6 * ss], fill=(255, 255, 255, 230))
    L = stamp_wrapped(L, draw)
    if patchy and under is not None:
        m = blur(fbm(TS, TS, 3, 3, 3, rng), 2, wrap=True)
        hole = smoothstep(0.50, 0.60, m)
        # bluish shade where the snow thins out around the hole
        rim = smoothstep(0.40, 0.50, m) * (1 - hole)
        L = paint(L, rim * 0.3, col(0.76, 0.80, 0.90))
        # frosted ground showing through (lightened toward the snow colour)
        ground = under.copy()
        ground[..., :3] = clamp01(lerp(ground[..., :3], col(0.82, 0.86, 0.90)[None, None, :], 0.38))
        L = over(L, np.concatenate([ground[..., :3], hole[..., None]], axis=2))
        # a few snow flecks still lying on the exposed grass
        fl = smoothstep(0.62, 0.72, fbm(TS, TS, 12, 12, 2, rng)) * hole * 0.5
        L = paint(L, fl, col(0.88, 0.90, 0.95))
    return L


def sand_tile(rng):
    base = col(0.70, 0.63, 0.47)
    L = tile_base(base, rng, None, amp_low=0.05, amp_high=0.05, f_low=2, f_high=12)
    X, Y = grid(TS, TS)
    n = fbm(TS, TS, 3, 3, 2, rng)
    ripple = np.sin((Y + n * 12) * 2 * math.pi * 3 / TS)
    L[..., :3] = clamp01(L[..., :3] * (1 + ripple * 0.05)[..., None])
    sp = rng.random((20, 3))

    def draw(d, ox, oy, ss):
        for px, py, s in sp:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            r = (0.5 + s * 0.8) * ss
            c = base * (0.75 if s < 0.5 else 1.2)
            d.ellipse([x - r, y - r, x + r, y + r], fill=c255(clamp01(c), 0.85))
    return stamp_wrapped(L, draw)


def water_tiles(rng_seed):
    """Returns [A, B, C, DEEP]."""
    rng = rng_for(rng_seed)
    deep = col(0.10, 0.22, 0.34)
    mid = col(0.18, 0.37, 0.50)
    X, Y = grid(TS, TS)
    # three anisotropic noise fields (streaks along x) cross-faded so the 3 frames loop
    fields = [fbm(TS, TS, 2, 5, 3, rng) for _ in range(3)]
    ridges = [ridged(TS, TS, 2, 5, 2, rng) for _ in range(3)]
    depthn = fbm(TS, TS, 2, 2, 2, rng)
    frames = []
    for f in range(3):
        ph = f * 2 * math.pi / 3
        wts = [0.5 + 0.5 * math.cos(ph - k * 2 * math.pi / 3) for k in range(3)]
        shift = f * (TS // 3)
        a = sum(wt * np.roll(fl, shift, axis=1) for wt, fl in zip(wts, fields)) / sum(wts)
        r = sum(wt * np.roll(rr, shift, axis=1) for wt, rr in zip(wts, ridges)) / sum(wts)
        base = lerp(deep, mid, depthn[..., None] * 0.5 + 0.35)
        L = solid(TS, TS, base, np.ones((TS, TS), np.float32))
        wave = (a - 0.5) * 2
        L[..., :3] = clamp01(L[..., :3] * (1 + wave * 0.16)[..., None])
        # ripple lines: thin crests from a sine warped by the noise (periodic: 4 waves per tile)
        crest = np.sin((Y + (a - 0.5) * 10) * 2 * math.pi * 4 / TS + np.sin(X * 2 * math.pi / TS) * 1.2)
        line = smoothstep(0.70, 0.95, crest)
        L = paint(L, line * 0.35, col(0.50, 0.72, 0.80))
        # sharp highlight streaks from ridged noise
        hl = smoothstep(0.80, 0.92, r) * smoothstep(0.35, 0.65, a)
        L = paint(L, hl * 0.75, col(0.78, 0.92, 0.95))
        L = paint(L, smoothstep(0.90, 0.97, r) * 0.6, col(0.95, 0.98, 1.0))
        # darker troughs
        L = paint(L, smoothstep(0.35, 0.15, a) * 0.3, deep * 0.8)
        frames.append(L)
    # deep water
    L = solid(TS, TS, deep * 0.85, np.ones((TS, TS), np.float32))
    L[..., :3] = clamp01(L[..., :3] * (1 + (fields[0] - 0.5) * 0.12)[..., None])
    L = paint(L, smoothstep(0.70, 0.82, fields[0]) * 0.25, col(0.3, 0.45, 0.55))
    L = paint(L, smoothstep(0.86, 0.94, ridges[0]) * 0.3, col(0.4, 0.55, 0.65))
    frames.append(L)
    return frames


def plank_tex(w, h, rng, along='x', plank=8, base=col(0.52, 0.38, 0.24), gap=1):
    """Wooden planks texture (opaque RGB array). Planks run along `along`."""
    if along == 'y':
        t = plank_tex(h, w, rng, 'x', plank, base, gap)
        return np.transpose(t, (1, 0, 2))
    X, Y = grid(w, h)
    grain = fbm(w, h, max(1, w // 12), max(1, h // 3) * 2, 3, rng)
    rgb = np.empty((h, w, 3), np.float32)
    row = (Y // plank).astype(int)
    tint = rng.random(int(row.max()) + 1) * 0.3 + 0.85
    tr = tint[row]
    rgb[:] = base[None, None, :] * (tr * (1 + (grain - 0.5) * 0.35))[..., None]
    # grain lines
    gl = fbm(w, h, max(1, w // 6), max(1, h // 2) * 3, 2, rng)
    rgb *= (1 - smoothstep(0.62, 0.8, gl) * 0.25)[..., None]
    # gaps between planks (dark line) + highlight on top edge of each plank
    yy = Y % plank
    gapm = (yy < gap).astype(np.float32)
    rgb *= (1 - gapm * 0.55)[..., None]
    rgb *= (1 + ((yy >= gap) & (yy < gap + 1)).astype(np.float32) * 0.12)[..., None]
    return clamp01(rgb)


def bridge_tile(rng, horizontal=True):
    wood = col(0.50, 0.37, 0.23)
    planks = plank_tex(TS, TS, rng, 'y' if horizontal else 'x', plank=8, base=wood)
    L = solid(TS, TS, planks, np.ones((TS, TS), np.float32))
    # planks run along x => plank boundaries are vertical? Spec: "planks running horizontally with
    # side rails hint" -> planks along x, rails on top/bottom edges.
    X, Y = grid(TS, TS)
    coord = Y if horizontal else X
    rail = col(0.36, 0.26, 0.16)
    m_rail = ((coord < 4) | (coord > TS - 4)).astype(np.float32)
    L = paint(L, m_rail, rail)
    m_hl = ((coord >= 1) & (coord < 2)) | ((coord > TS - 4) & (coord < TS - 3))
    L = paint(L, m_hl.astype(np.float32) * 0.5, col(0.65, 0.5, 0.33))
    # shadow under rail onto planks
    m_sh = smoothstep(7, 4, coord) * 0.4 + smoothstep(TS - 7, TS - 4, coord) * 0.4
    L = paint(L, m_sh, col(0.05, 0.03, 0.02))
    # nails at plank ends
    other = X if horizontal else Y
    pl = (coord // 8) if False else None
    nails = ((other % TS > 6) & (other % TS < 8)) | ((other > TS - 8) & (other < TS - 6))
    rows = (((Y if horizontal else X) % 8) > 3.5) & (((Y if horizontal else X) % 8) < 5.5)
    L = paint(L, (nails & rows).astype(np.float32) * 0.8, col(0.25, 0.22, 0.2))
    return L


def cliff_tile(rng):
    base = col(0.30, 0.31, 0.34)
    L = tile_base(base, rng, None, amp_low=0.08, amp_high=0.06, f_low=2, f_high=4)
    # hard-edged facets: quantised noise levels, each facet with its own flat tint
    f = fbm(TS, TS, 3, 3, 3, rng) * 0.7 + fbm(TS, TS, 5, 2, 2, rng) * 0.3
    lvl = np.floor(norm01(f) * 4.999)
    tint = 0.85 + 0.40 * ((lvl * 0.618 + 0.21) % 1.0)
    fine = fbm(TS, TS, 12, 12, 3, rng)
    L[..., :3] = clamp01(L[..., :3] * (tint * (1 + (fine - 0.5) * 0.25))[..., None])
    # facet boundaries = dark cracks, with a lit edge on their top-left side
    edge = ((lvl != np.roll(lvl, 1, axis=0)) | (lvl != np.roll(lvl, 1, axis=1))).astype(np.float32)
    L = paint(L, edge * 0.6, col(0.10, 0.10, 0.12))
    hl = np.clip(np.roll(np.roll(edge, -1, axis=0), -1, axis=1) - edge, 0, 1)
    L = paint(L, hl * 0.3, col(0.58, 0.59, 0.63))
    # extra fine cracks
    r = ridged(TS, TS, 4, 4, 3, rng)
    cr = smoothstep(0.84, 0.95, r)
    L = paint(L, cr * 0.7, col(0.09, 0.09, 0.11))
    # overall top-left light across the tile's lumps
    hm = blur(fbm(TS, TS, 2, 2, 2, rng), 2, wrap=True)
    L[..., :3] = clamp01(L[..., :3] * height_shade(hm * 8, 1.0, 0.7)[..., None])
    # a little moss in crevices
    mo = smoothstep(0.75, 0.9, fbm(TS, TS, 4, 4, 2, rng)) * smoothstep(0.6, 0.8, r)
    L = paint(L, mo * 0.5, col(0.30, 0.40, 0.24))
    return L


def grave_dirt_tile(rng):
    base = col(0.27, 0.20, 0.14)
    L = tile_base(base, rng, None, amp_low=0.10, amp_high=0.10, f_low=3, f_high=8)
    hm = fbm(TS, TS, 6, 6, 3, rng)
    sh = height_shade(hm * 5.0, strength=1.0, ambient=0.55)
    L[..., :3] = clamp01(L[..., :3] * sh[..., None])
    pts = rng.random((30, 3))

    def draw(d, ox, oy, ss):
        for px, py, s in pts:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            r = (1.0 + s * 1.6) * ss
            d.ellipse([x - r, y - r * 0.7, x + r, y + r * 0.7], fill=c255(base * 0.55, 0.85))
            d.ellipse([x - r * 0.9, y - r * 0.9, x + r * 0.3, y - r * 0.2], fill=c255(base * 1.35, 0.8))
    return stamp_wrapped(L, draw)


def needles_tile(rng):
    base = col(0.40, 0.31, 0.20)
    L = tile_base(base, rng, None, amp_low=0.08, amp_high=0.08, f_low=2, f_high=6)
    needles = rng.random((120, 4))
    greens = rng.random((6, 3))

    def draw(d, ox, oy, ss):
        for px, py, ang, s in needles:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            a = ang * math.pi
            l = (3 + s * 4) * ss
            c = base * (0.55 + s * 0.9) * np.array([1.08, 0.95, 0.8])
            d.line([x - math.cos(a) * l / 2, y - math.sin(a) * l / 2, x + math.cos(a) * l / 2, y + math.sin(a) * l / 2],
                   fill=c255(clamp01(c), 0.9), width=max(1, int(0.7 * ss)))
        for px, py, s in greens:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            r = (1.0 + s) * ss
            d.ellipse([x - r, y - r, x + r, y + r], fill=c255(col(0.30, 0.40, 0.22), 0.8))
    L = stamp_wrapped(L, draw)
    # a couple of pine cones
    cones = rng.random((2, 2))

    def drawc(d, ox, oy, ss):
        for px, py in cones:
            x = ox + px * TS * ss
            y = oy + py * TS * ss
            d.ellipse([x - 2 * ss, y - 3 * ss, x + 2 * ss, y + 3 * ss], fill=c255(col(0.28, 0.18, 0.10), 1))
            d.ellipse([x - 1.2 * ss, y - 2 * ss, x + 0.6 * ss, y - 0.2 * ss], fill=c255(col(0.45, 0.32, 0.2), 1))
    return stamp_wrapped(L, drawc)


def gen_tiles():
    sheet = layer(TS * 8, TS * 4)
    tiles = {}
    low = 101  # shared low-frequency seed for the grass family
    g_base = col(0.34, 0.46, 0.27)
    tiles[0] = grass_tile(rng_for(1), rng_for(low), g_base)
    tiles[1] = grass_tile(rng_for(2), rng_for(low), g_base, blade_n=40)
    tiles[2] = grass_tile(rng_for(3), rng_for(low), g_base, blade_n=52)
    tiles[3] = grass_tile(rng_for(4), rng_for(low), g_base, flowers=True)
    tiles[4] = grass_tile(rng_for(5), rng_for(low), g_base * 0.78, blade_light=(0.06, 0.08, 0.04))
    tiles[5] = dirt_tile(rng_for(6), col(0.46, 0.36, 0.24))
    tiles[6] = dirt_tile(rng_for(7), col(0.43, 0.35, 0.25), pebbles=26, amp=0.11)
    tiles[7] = mud_tile(rng_for(8))
    tiles[8] = cobble_tile(rng_for(9), col(0.30, 0.28, 0.25), col(0.56, 0.54, 0.50))
    tiles[9] = cobble_tile(rng_for(10), col(0.29, 0.27, 0.24), col(0.58, 0.54, 0.48), cell=12, jitter=0.35)
    tiles[10] = gravel_tile(rng_for(11))
    tiles[11] = rocky_tile(rng_for(12))
    tiles[12] = snow_tile(rng_for(13))
    tiles[13] = snow_tile(rng_for(14), patchy=True, under=tiles[0])
    tiles[14] = sand_tile(rng_for(15))
    wa, wb, wc, wd = water_tiles(16)
    tiles[15], tiles[16], tiles[17], tiles[18] = wa, wb, wc, wd
    tiles[19] = bridge_tile(rng_for(17), horizontal=True)
    tiles[20] = bridge_tile(rng_for(18), horizontal=False)
    tiles[21] = cliff_tile(rng_for(19))
    tiles[22] = grave_dirt_tile(rng_for(20))
    tiles[23] = needles_tile(rng_for(21))
    for i in range(24, 32):
        tiles[i] = tiles[0]
    for i, t in tiles.items():
        r, c = divmod(i, 8)
        sheet[r * TS:(r + 1) * TS, c * TS:(c + 1) * TS] = t
    save('tiles', sheet)
    return tiles

# ---------------------------------------------------------------------------
# TREES & SHRUBS
# ---------------------------------------------------------------------------

def pine(w, h, seed, base_col, tiers=5, snow=0.0, r_scale=1.0):
    rng = rng_for(seed)
    L = layer(w, h)
    cx, cy = w / 2, h / 2
    R = (w / 2 - 10) * r_scale
    X, Y = grid(w, h)
    # trunk / branch skeleton beneath (visible through gaps)
    n_br = 9
    segs = []
    for i in range(n_br):
        a = i * 2 * math.pi / n_br + rng.random() * 0.4
        segs.append([(cx, cy), (cx + math.cos(a) * R * 0.80, cy + math.sin(a) * R * 0.80)])
    br = lines_mask(w, h, segs, 2.2)
    L = paint(L, br, col(0.30, 0.22, 0.14))
    L = paint(L, ellipse_mask(w, h, cx, cy, 5, 5), col(0.28, 0.2, 0.12))
    leaf_n = fbm(w, h, 10, 10, 3, rng)
    erode = fbm(w, h, 18, 18, 2, rng)
    dark_rings = fbm(w, h, 6, 6, 2, rng)
    for k in range(tiers):
        t = k / max(1, tiers - 1)
        r_out = R * (1.0 - 0.78 * t) + (2 if k == tiers - 1 else 0)
        r_in = r_out * (0.74 + 0.1 * t)
        npts = max(6, 15 - 2 * k)
        rot = rng.random() * math.pi
        tcx, tcy = cx - t * 1.5, cy - t * 2.5
        m = star_mask(w, h, tcx, tcy, r_out, r_in, npts, rng, jitter=0.22, rot=rot)
        d = np.sqrt((X - tcx) ** 2 + (Y - tcy) ** 2) / max(1, r_out)
        # ragged needle edge: erode the rim with noise
        m = m * smoothstep(0.15, 0.45, erode + (1 - d) * 1.1)
        # shadow of this tier onto the one below
        if k > 0:
            sh = np.zeros_like(m)
            sh[3:, 2:] = m[:-3, :-2]
            sh = blur(sh, 2) * 0.5
            L = paint(L, sh * (L[..., 3] > 0.01), col(0.03, 0.05, 0.03))
        c = base_col * (0.82 + 0.30 * t)
        lit = 1 + 0.28 * (-(X - tcx) - (Y - tcy)) / (r_out * 1.4)
        lit *= 1 + (leaf_n - 0.5) * 0.30
        # darken toward the tier rim (underside of the branches)
        lit *= 1 - 0.28 * smoothstep(0.5, 1.0, d)
        # soft branch structure: radial light/dark bands
        ang = np.arctan2(Y - tcy, X - tcx)
        lit *= 1 + 0.13 * np.sin(ang * npts + rot * npts) * smoothstep(0.2, 0.7, d)
        rgb = clamp01(c[None, None, :] * lit[..., None])
        L = paint(L, m, rgb)
        # needle speckle
        sp = smoothstep(0.64, 0.82, fbm(w, h, 26, 26, 2, rng)) * m
        L = paint(L, sp * 0.30, clamp01(c * 1.28))
        dk = smoothstep(0.28, 0.12, fbm(w, h, 22, 22, 2, rng)) * m
        L = paint(L, dk * 0.35, c * 0.55)
        if snow > 0:
            # light snow dusting on the lit (upper-left) branch tips
            sn = fbm(w, h, 14, 14, 2, rng)
            side = smoothstep(-0.1, 0.8, (-(X - tcx) - (Y - tcy)) / (r_out * 1.4))
            snm = m * smoothstep(0.58, 0.72, sn) * side * smoothstep(0.4, 0.8, d) * snow
            L = paint(L, snm * 0.85, col(0.90, 0.93, 0.97))
            L = paint(L, m * smoothstep(0.72, 0.8, sn) * side * smoothstep(0.5, 0.85, d) * snow * 0.6, col(1.0, 1.0, 1.0))
    # apex highlight
    L = paint(L, ellipse_mask(w, h, cx - 1, cy - 2, 3.0, 3.0) * 0.7, clamp01(base_col * 1.4))
    return drop_shadow(L, 5, 7, 5, 0.40)


def oak(w, h, seed):
    rng = rng_for(seed)
    L = layer(w, h)
    cx, cy = w / 2, h / 2
    R = w / 2 - 12
    X, Y = grid(w, h)
    base = col(0.36, 0.50, 0.25)
    # branches beneath
    segs = []
    for i in range(7):
        a = i * 2 * math.pi / 7 + rng.random() * 0.5
        mid = (cx + math.cos(a) * R * 0.5, cy + math.sin(a) * R * 0.5)
        end = (cx + math.cos(a + 0.3) * R * 0.9, cy + math.sin(a + 0.3) * R * 0.9)
        segs.append([(cx, cy), mid, end])
        segs.append([mid, (cx + math.cos(a - 0.5) * R * 0.85, cy + math.sin(a - 0.5) * R * 0.85)])
    L = paint(L, lines_mask(w, h, segs, 3.0), col(0.32, 0.23, 0.14))
    L = paint(L, ellipse_mask(w, h, cx, cy, 8, 8), col(0.28, 0.20, 0.12))
    # lobes: ring of overlapping blobs, drawn back-to-front (bottom-right first)
    lobes = []
    n = 9
    for i in range(n):
        a = i * 2 * math.pi / n + rng.random() * 0.3
        rr = R * (0.52 + rng.random() * 0.12)
        lobes.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr, R * (0.42 + rng.random() * 0.1)))
    lobes.append((cx - 4, cy - 5, R * 0.55))
    lobes.sort(key=lambda l: -(l[0] + l[1]))  # back (bottom-right) first
    leaf = fbm(w, h, 14, 14, 3, rng)
    canopy = np.zeros((h, w), np.float32)
    for (lx, ly, lr) in lobes:
        m = blob_mask(w, h, lx, ly, lr, rng, wob=0.16, n=18, lobes=4)
        canopy = np.maximum(canopy, m)
        # tiny shadow of lobe on the ones beneath
        sh = np.zeros_like(m)
        sh[3:, 3:] = m[:-3, :-3]
        L = paint(L, blur(sh, 2) * 0.35 * (L[..., 3] > 0.5), col(0.03, 0.05, 0.02))
        hm = dome(m, 6, 0.5) * m
        shd = height_shade(hm * 10, 1.0, 0.55)
        lit = shd * (1 + (leaf - 0.5) * 0.35)
        # overall canopy light from top-left
        lit *= 1 + 0.18 * (-(X - cx) - (Y - cy)) / (R * 1.4)
        rgb = clamp01(base[None, None, :] * lit[..., None])
        L = paint(L, m, rgb)
        L = paint(L, smoothstep(0.6, 0.8, fbm(w, h, 26, 26, 2, rng)) * m * 0.35, clamp01(base * 1.35))
    # leaf gaps showing branches: cut small holes
    holes = smoothstep(0.80, 0.90, fbm(w, h, 9, 9, 2, rng)) * canopy
    L[..., 3] *= 1 - holes * 0.85
    # restore branch colours in holes a bit (dark interior)
    L = over(solid(w, h, col(0.20, 0.16, 0.10), holes * canopy * 0.9), L)
    # darker underside rim on bottom-right
    rim = canopy * smoothstep(0.55, 1.0, np.sqrt((X - cx) ** 2 + (Y - cy) ** 2) / R) * smoothstep(-0.2, 0.8, ((X - cx) + (Y - cy)) / (R * 1.4))
    L = paint(L, rim * 0.35, col(0.08, 0.12, 0.05))
    return drop_shadow(L, 5, 7, 6, 0.40)


def dead_tree(w, h, seed):
    rng = rng_for(seed)
    L = layer(w, h)
    cx, cy = w / 2, h / 2
    segs = []
    widths = []

    def branch(x, y, a, length, wd, depth):
        x2 = x + math.cos(a) * length
        y2 = y + math.sin(a) * length
        segs.append(([(x, y), (x2, y2)], wd))
        if depth <= 0 or length < 5:
            return
        nb = 2 if rng.random() < 0.8 else 1
        for _ in range(nb):
            branch(x2, y2, a + (rng.random() - 0.5) * 1.4, length * (0.55 + rng.random() * 0.25), wd * 0.62, depth - 1)
    for i in range(6):
        a = i * 2 * math.pi / 6 + (rng.random() - 0.5) * 0.6
        branch(cx, cy, a, 14 + rng.random() * 10, 4.2, 3)
    bark = col(0.42, 0.37, 0.32)
    # shadow-ish dark underlay for grounding, lit highlight on top-left of each segment
    for pts, wd in segs:
        m = lines_mask(w, h, [pts], wd)
        L = paint(L, m, bark * 0.75)
        hp = [(x - 0.6, y - 0.7) for x, y in pts]
        L = paint(L, lines_mask(w, h, [hp], max(0.8, wd * 0.45)) * m, clamp01(bark * 1.15))
    # trunk top (cut / broken)
    L = paint(L, ellipse_mask(w, h, cx, cy, 7, 7), bark * 0.7)
    L = paint(L, ellipse_mask(w, h, cx, cy, 5.2, 5.2), col(0.55, 0.47, 0.36))
    L = paint(L, ellipse_mask(w, h, cx, cy, 2.5, 2.5), col(0.35, 0.28, 0.2))
    # knots
    for _ in range(3):
        a = rng.random() * 6.28
        r = 14 + rng.random() * 18
        L = paint(L, ellipse_mask(w, h, cx + math.cos(a) * r, cy + math.sin(a) * r, 2, 2) * 0.7, bark * 0.5)
    return drop_shadow(L, 4, 6, 4, 0.38)


def shrub(w, h, seed, base, lobes=7, berries=False, spread=0.55):
    rng = rng_for(seed)
    L = layer(w, h)
    cx, cy = w / 2, h / 2 - 1
    R = min(w, h) / 2 - 5
    X, Y = grid(w, h)
    leaf = fbm(w, h, 8, 8, 2, rng)
    pts = [(cx + (rng.random() - 0.5) * 2 * R * spread * (w / h), cy + (rng.random() - 0.5) * 2 * R * spread, R * (0.42 + rng.random() * 0.2)) for _ in range(lobes)]
    pts.sort(key=lambda p: -(p[0] + p[1]))
    cover = np.zeros((h, w), np.float32)
    for (lx, ly, lr) in pts:
        m = blob_mask(w, h, lx, ly, lr, rng, wob=0.2, n=14, lobes=3)
        cover = np.maximum(cover, m)
        hm = dome(m, 3, 0.5) * m
        lit = height_shade(hm * 8, 1.0, 0.55) * (1 + (leaf - 0.5) * 0.3)
        L = paint(L, m, clamp01(base[None, None, :] * lit[..., None]))
    L = paint(L, smoothstep(0.65, 0.85, fbm(w, h, 16, 16, 2, rng)) * cover * 0.4, clamp01(base * 1.3))
    L = paint(L, smoothstep(0.3, 0.15, fbm(w, h, 12, 12, 2, rng)) * cover * 0.4, base * 0.6)
    if berries:
        for _ in range(9):
            a = rng.random() * 6.28
            r = rng.random() * R * 0.7
            bx, by = cx + math.cos(a) * r, cy + math.sin(a) * r
            L = paint(L, ellipse_mask(w, h, bx, by, 1.8, 1.8), col(0.75, 0.12, 0.14))
            L = paint(L, ellipse_mask(w, h, bx - 0.5, by - 0.5, 0.7, 0.7) * 0.8, col(1.0, 0.7, 0.7))
    return drop_shadow(L, 2, 3, 2, 0.35)

# ---------------------------------------------------------------------------
# ROCKS, STUMP, LOG
# ---------------------------------------------------------------------------

def rock(w, h, seed, lichen=True, facets=True):
    rng = rng_for(seed)
    L = layer(w, h)
    cx, cy = w / 2 - 1, h / 2 - 2
    rx, ry = w / 2 - 5, h / 2 - 5
    X, Y = grid(w, h)
    # irregular outline
    ang = np.linspace(0, 2 * math.pi, 22, endpoint=False)
    rad = 1 + 0.10 * np.sin(2 * ang + rng.random() * 6) + 0.07 * np.sin(3 * ang + rng.random() * 6) + 0.05 * (rng.random(22) - 0.5)
    pts = [(cx + rx * r * math.cos(a), cy + ry * r * math.sin(a)) for a, r in zip(ang, rad)]
    m = poly_mask(w, h, pts)
    base = col(0.50, 0.50, 0.49)
    hm = dome(m, max(3, int(min(rx, ry) * 0.35)), 0.55)
    if facets:
        fac = fbm(w, h, 3, 3, 2, rng)
        fac = np.floor(fac * 4) / 4  # stepped plateaus = facets
        hm = hm * (0.75 + 0.5 * fac)
        hm = blur(hm, 1)
    shd = height_shade(hm * min(rx, ry) * 0.5, 1.0, 0.45)
    tex = 1 + (fbm(w, h, 8, 8, 3, rng) - 0.5) * 0.25
    rgb = clamp01(base[None, None, :] * (shd * tex)[..., None])
    L = paint(L, m, rgb)
    # cracks
    cr = smoothstep(0.84, 0.95, ridged(w, h, 3, 3, 3, rng)) * m
    L = paint(L, cr * 0.6, col(0.18, 0.18, 0.2))
    # dark outline edge
    edge = m - smoothstep(0.0, 1.0, blur(m, 1) * 1.0)
    inner = m * (1 - np.minimum(1, blur(m, 1.5) ** 4))
    L = paint(L, clamp01(inner) * 0.5, col(0.2, 0.2, 0.22))
    if lichen:
        li = smoothstep(0.70, 0.86, fbm(w, h, 6, 6, 2, rng)) * m * smoothstep(0.3, 0.6, hm)
        L = paint(L, li * 0.7, col(0.62, 0.66, 0.38))
        li2 = smoothstep(0.78, 0.9, fbm(w, h, 7, 7, 2, rng)) * m
        L = paint(L, li2 * 0.5, col(0.78, 0.80, 0.70))
    return drop_shadow(L, 3, 4, 3, 0.40)


def stump(w, h, seed):
    rng = rng_for(seed)
    L = layer(w, h)
    cx, cy = w / 2 - 1, h / 2 - 1
    X, Y = grid(w, h)
    outer = blob_mask(w, h, cx, cy, 15, rng, wob=0.08, n=20, lobes=3)
    bark = col(0.36, 0.26, 0.16)
    shd = dir_shade(w, h, cx, cy, 15, 0.35)
    L = paint(L, outer, clamp01(bark[None, None, :] * shd[..., None]))
    # bark texture (radial streaks)
    ang = np.arctan2(Y - cy, X - cx)
    streak = 0.5 + 0.5 * np.sin(ang * 18 + fbm(w, h, 6, 6, 2, rng) * 6)
    L = paint(L, outer * streak * 0.3, bark * 0.6)
    face = ellipse_mask(w, h, cx, cy, 11.5, 11.5)
    wood = col(0.72, 0.58, 0.38)
    d = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2)
    rings = 0.5 + 0.5 * np.sin(d * 2.2 + fbm(w, h, 4, 4, 2, rng) * 2.5)
    rgb = wood[None, None, :] * (1 - rings * 0.22)[..., None] * (1 + (fbm(w, h, 10, 10, 2, rng) - 0.5) * 0.1)[..., None]
    L = paint(L, face, clamp01(rgb))
    # crack
    L = paint(L, lines_mask(w, h, [[(cx, cy), (cx + 7, cy + 6), (cx + 10, cy + 10)]], 1.2) * face, col(0.35, 0.25, 0.15))
    L = paint(L, ellipse_mask(w, h, cx, cy, 1.5, 1.5), col(0.45, 0.33, 0.2))
    # rim highlight top-left
    rim = face - ellipse_mask(w, h, cx + 0.8, cy + 0.8, 11.0, 11.0)
    L = paint(L, clamp01(rim) * 0.6, clamp01(wood * 1.2))
    return drop_shadow(L, 2, 3, 2, 0.4)


def log_prop(w, h, seed):
    rng = rng_for(seed)
    L = layer(w, h)
    X, Y = grid(w, h)
    cy = h / 2 - 1
    ry = 9.5
    body = rrect_mask(w, h, 4, cy - ry, w - 8, cy + ry, 6)
    bark = col(0.40, 0.29, 0.18)
    cyl = np.cos(np.clip((Y - cy) / ry, -1, 1) * math.pi / 2)
    lit = 0.55 + 0.7 * np.clip(cyl, 0, 1) * (1 - 0.3 * smoothstep(-0.2, 1, (Y - cy) / ry))
    grain = 1 + (fbm(w, h, 10, 3, 3, rng) - 0.5) * 0.4
    rgb = clamp01(bark[None, None, :] * (lit * grain)[..., None])
    L = paint(L, body, rgb)
    # bark grooves along x
    gr = smoothstep(0.6, 0.75, fbm(w, h, 12, 4, 2, rng)) * body
    L = paint(L, gr * 0.45, bark * 0.5)
    # knots
    for kx in (26, 52):
        L = paint(L, ellipse_mask(w, h, kx, cy - 3, 3, 2.2) * body, bark * 0.6)
        L = paint(L, ellipse_mask(w, h, kx, cy - 3, 1.5, 1.0) * body, bark * 0.4)
    # cut end on the right
    end = ellipse_mask(w, h, w - 9, cy, 3.5, ry - 0.5)
    wood = col(0.70, 0.56, 0.36)
    rings = 0.5 + 0.5 * np.sin(np.sqrt(((X - (w - 9)) / 3.5) ** 2 + ((Y - cy) / (ry - 0.5)) ** 2) * 9)
    L = paint(L, end, clamp01(wood[None, None, :] * (1 - rings * 0.2)[..., None]))
    # broken end on the left (jagged darker)
    L = paint(L, poly_mask(w, h, [(4, cy - 6), (9, cy - 9), (7, cy - 2), (10, cy + 3), (6, cy + 8), (4, cy + 6)]) * body, bark * 0.55)
    return drop_shadow(L, 3, 4, 3, 0.38)

# ---------------------------------------------------------------------------
# BUILDINGS
# ---------------------------------------------------------------------------

def shingle_tex(w, h, rng, base, row_h=9, along='x', wobble=0.06):
    """Shingle rows (RGB). Rows run along `along`; the dark shadow line is on the
    row's trailing edge. Caller flips as needed."""
    if along == 'y':
        return np.transpose(shingle_tex(h, w, rng, base, row_h, 'x', wobble), (1, 0, 2))
    X, Y = grid(w, h)
    row = (Y // row_h).astype(int)
    sw = row_h * 1.6
    off = (row % 2) * sw / 2
    colidx = ((X + off) // sw).astype(int)
    nrow = int(row.max()) + 1
    ncol = int(colidx.max()) + 2
    tints = rng.random((nrow, ncol)).astype(np.float32) * 0.28 + 0.86
    hue = (rng.random((nrow, ncol)).astype(np.float32) - 0.5) * 0.06
    tr = tints[row, colidx]
    hr = hue[row, colidx]
    rgb = np.empty((h, w, 3), np.float32)
    rgb[..., 0] = base[0] * tr * (1 + hr)
    rgb[..., 1] = base[1] * tr
    rgb[..., 2] = base[2] * tr * (1 - hr)
    yy = Y % row_h
    xx = (X + off) % sw
    # bottom edge of each shingle: dark line, then shadow fading downward onto the next row
    edge = (yy >= row_h - 1).astype(np.float32)
    shadow_next = smoothstep(2.5, 0, yy) * 0.35
    gapx = (xx < 1).astype(np.float32) * 0.5
    rgb *= (1 - edge * 0.55 - shadow_next - gapx)[..., None]
    rgb *= (1 + ((yy >= 1) & (yy < 2)).astype(np.float32) * 0.08)[..., None]
    # weathering noise
    rgb *= (1 + (fbm(w, h, max(1, w // 10), max(1, h // 10), 2, rng) - 0.5) * 0.2)[..., None]
    return clamp01(rgb)


def thatch_tex(w, h, rng, base, direction):
    """Straw texture streaked along direction (dx,dy)."""
    X, Y = grid(w, h)
    dx, dy = direction
    along = X * dx + Y * dy
    across = -X * dy + Y * dx
    n = fbm(w, h, max(1, int(w / 6)), max(1, int(h / 6)), 2, rng)
    streak = 0.5 + 0.5 * np.sin(across * 2.0 + n * 7.0)
    streak2 = 0.5 + 0.5 * np.sin(across * 0.7 + n * 4.0 + along * 0.05)
    f = 0.78 + 0.3 * streak * 0.6 + 0.2 * streak2
    f *= 1 + (fbm(w, h, 12, 12, 3, rng) - 0.5) * 0.25
    rgb = base[None, None, :] * f[..., None]
    return clamp01(rgb)


def snow_ridge(L, mask_line, rng, amount=1.0, width=4):
    """Crisp, lumpy snow piled along a line mask: the blurred line is thresholded
    at a noise-varying level so the edge wobbles instead of smearing."""
    h, w = mask_line.shape
    b = blur(mask_line, width * 1.5)
    b = b / max(1e-6, float(b.max()))
    n = fbm(w, h, max(2, w // 14), max(2, h // 14), 3, rng)
    n2 = fbm(w, h, max(2, w // 5), max(2, h // 5), 2, rng)
    th = 0.22 + 0.5 * n + 0.18 * n2
    m = smoothstep(th - 0.06, th + 0.06, b) * amount
    m *= smoothstep(0.25, 0.4, n + 0.3)  # occasional bare gaps
    snow = col(0.93, 0.95, 0.99)
    # shadow on the lower-right of the pile
    sh = np.zeros_like(m)
    sh[2:, 1:] = m[:-2, :-1]
    L = paint(L, clamp01(sh - m) * 0.45, col(0.08, 0.10, 0.18))
    L = paint(L, m, snow)
    # blue-ish shade on the pile's lower-right flank
    flank = clamp01(m - np.roll(np.roll(m, 1, axis=0), 1, axis=1))
    L = paint(L, flank * 0.5, col(0.72, 0.78, 0.92))
    L = paint(L, m * smoothstep(0.55, 0.85, n2) * 0.5, col(1.0, 1.0, 1.0))
    return L


def snow_patches(L, area, side, rng, amount=1.0):
    """Crisp snow patches inside `area`, weighted by `side` (0..1)."""
    h, w = area.shape
    n = fbm(w, h, max(2, w // 26), max(2, h // 26), 4, rng, gain=0.45)
    v = n * (0.45 + 0.55 * side)
    pm = area * smoothstep(0.575, 0.61, v) * amount
    sh = np.zeros_like(pm)
    sh[2:, 2:] = pm[:-2, :-2]
    L = paint(L, clamp01(sh - pm) * 0.4, col(0.08, 0.10, 0.18))
    L = paint(L, pm, col(0.92, 0.94, 0.98))
    flank = clamp01(pm - np.roll(np.roll(pm, 1, axis=0), 1, axis=1))
    L = paint(L, flank * 0.5, col(0.72, 0.78, 0.92))
    L = paint(L, area * smoothstep(0.65, 0.69, v) * amount * 0.6, col(1.0, 1.0, 1.0))
    return L


def gable_roof(L, x0, y0, x1, y1, axis, base, rng, row_h=9, ridge_col=None, snow=0.9, snow_patches=True,
               overhang_shadow=True, ridge_pos=0.5):
    """Draw a gable roof covering rect. axis='x' => ridge runs along x."""
    h, w = L.shape[:2]
    X, Y = grid(w, h)
    rect = rect_mask(w, h, x0, y0, x1, y1)
    rw, rh = int(x1 - x0), int(y1 - y0)
    tex = np.zeros((h, w, 3), np.float32)
    if axis == 'x':
        ridge = y0 + (y1 - y0) * ridge_pos
        # north slope: rows run along x, trailing edge toward north (flip vertical)
        n_h = int(round(ridge - y0))
        s_h = rh - n_h
        north = shingle_tex(rw, n_h, rng, base, row_h, 'x')[::-1]
        south = shingle_tex(rw, s_h, rng, base, row_h, 'x')
        tex[int(y0):int(y0) + n_h, int(x0):int(x1)] = north
        tex[int(y0) + n_h:int(y1), int(x0):int(x1)] = south
        slope = np.where(Y < ridge, 1.08, 0.86)
        ridge_line = rect * smoothstep(1.5, 0.0, np.abs(Y - ridge))
        # slope shading gradient toward the eaves
        grad = np.where(Y < ridge, 1 - 0.10 * smoothstep(0, 1, (ridge - Y) / max(1, n_h)), 1 - 0.08 * smoothstep(0, 1, (Y - ridge) / max(1, s_h)))
    else:
        ridge = x0 + (x1 - x0) * ridge_pos
        w_w = int(round(ridge - x0))
        e_w = rw - w_w
        west = shingle_tex(w_w, rh, rng, base, row_h, 'y')[:, ::-1]
        east = shingle_tex(e_w, rh, rng, base, row_h, 'y')
        tex[int(y0):int(y1), int(x0):int(x0) + w_w] = west
        tex[int(y0):int(y1), int(x0) + w_w:int(x1)] = east
        slope = np.where(X < ridge, 1.06, 0.88)
        ridge_line = rect * smoothstep(1.5, 0.0, np.abs(X - ridge))
        grad = np.where(X < ridge, 1 - 0.10 * smoothstep(0, 1, (ridge - X) / max(1, w_w)), 1 - 0.08 * smoothstep(0, 1, (X - ridge) / max(1, e_w)))
    tex = clamp01(tex * (slope * grad)[..., None])
    L = paint(L, rect, tex)
    # ridge cap
    rc = ridge_col if ridge_col is not None else base * 0.7
    cap = rect * smoothstep(2.6, 1.4, np.abs((Y if axis == 'x' else X) - ridge))
    L = paint(L, cap, rc)
    # eaves edge: thin darker rim
    inner = rect_mask(w, h, x0 + 2, y0 + 2, x1 - 2, y1 - 2)
    L = paint(L, clamp01(rect - inner) * 0.5, base * 0.55)
    if snow > 0:
        if snow_patches:
            # u: 0 at the ridge, 1 at the north/west eave, negative on the south/east slope
            if axis == 'x':
                u = np.where(Y < ridge, (ridge - Y) / max(1, n_h), (ridge - Y) / max(1, s_h))
            else:
                u = np.where(X < ridge, (ridge - X) / max(1, w_w), (ridge - X) / max(1, e_w))
            side = smoothstep(1.3, 0.0, np.abs(u)) * np.where(u >= 0, 1.0, 0.45)
            L = snow_patches_fn(L, rect, side, rng, snow)
        L = snow_ridge(L, ridge_line, rng, snow, 4)
    return L


snow_patches_fn = snow_patches


def wall_strip(L, x0, y0, x1, y1, rng, wall_col, door=None, windows=(), plank=True, trim=None):
    """South-facing wall strip below a roof: planks/plaster, eaves shadow, door & windows."""
    h, w = L.shape[:2]
    X, Y = grid(w, h)
    m = rect_mask(w, h, x0, y0, x1, y1)
    if plank:
        tex = plank_tex(int(x1 - x0), int(y1 - y0), rng, 'x', plank=6, base=wall_col)
    else:
        n = fbm(int(x1 - x0), int(y1 - y0), 6, 2, 3, rng)
        tex = clamp01(wall_col[None, None, :] * (1 + (n - 0.5) * 0.18)[..., None])
    full = np.zeros((h, w, 3), np.float32)
    full[int(y0):int(y1), int(x0):int(x1)] = tex
    L = paint(L, m, full)
    # eaves shadow at the top of the wall
    sh = m * smoothstep(9, 0, Y - y0) * 0.55
    L = paint(L, sh, col(0.03, 0.03, 0.05))
    # base/foundation line
    L = paint(L, m * (Y > y1 - 2.5).astype(np.float32) * 0.6, col(0.25, 0.23, 0.2))
    if trim is not None:
        L = paint(L, m * ((X < x0 + 2) | (X > x1 - 2)).astype(np.float32), trim)
    for (wx, ww) in windows:
        wy0, wy1 = y0 + 5, y1 - 6
        fm = rect_mask(w, h, wx - 1.5, wy0 - 1.5, wx + ww + 1.5, wy1 + 1.5)
        L = paint(L, fm, col(0.62, 0.55, 0.42))
        gm = rect_mask(w, h, wx, wy0, wx + ww, wy1)
        L = paint(L, gm, col(0.30, 0.38, 0.50))
        # window pane cross
        cm = (gm * (((np.abs(X - (wx + ww / 2)) < 0.8) | (np.abs(Y - (wy0 + wy1) / 2) < 0.8)).astype(np.float32)))
        L = paint(L, cm, col(0.6, 0.53, 0.4))
        # glint
        L = paint(L, rect_mask(w, h, wx + 1, wy0 + 1, wx + ww / 2 - 1, (wy0 + wy1) / 2 - 1) * 0.35, col(0.75, 0.85, 0.95))
    if door is not None:
        dx, dw = door
        dy0, dy1 = y0 + 6, y1 - 1
        fm = rect_mask(w, h, dx - 2, dy0 - 2, dx + dw + 2, dy1)
        L = paint(L, fm, col(0.30, 0.22, 0.14))
        dm = rect_mask(w, h, dx, dy0, dx + dw, dy1)
        door_tex = plank_tex(int(dw), int(dy1 - dy0), rng, 'y', plank=4, base=col(0.40, 0.27, 0.15))
        full = np.zeros((h, w, 3), np.float32)
        full[int(dy0):int(dy1), int(dx):int(dx + dw)] = door_tex
        L = paint(L, dm, full)
        L = paint(L, ellipse_mask(w, h, dx + dw - 3, (dy0 + dy1) / 2, 1.2, 1.2), col(0.75, 0.65, 0.3))
    return L


def chimney(L, x, y, size, rng):
    h, w = L.shape[:2]
    # shadow on the roof
    sh = rect_mask(w, h, x + 3, y + 4, x + size + 5, y + size + 6)
    L = paint(L, blur(sh, 2) * 0.45, col(0.02, 0.02, 0.04))
    m = rect_mask(w, h, x, y, x + size, y + size)
    stone = col(0.50, 0.46, 0.42)
    n = fbm(w, h, 20, 20, 2, rng)
    L = paint(L, m, clamp01(stone[None, None, :] * (1 + (n - 0.5) * 0.3)[..., None]))
    # mortar lines
    X, Y = grid(w, h)
    lines = m * (((X - x) % 5 < 1) | ((Y - y) % 4 < 1)).astype(np.float32)
    L = paint(L, lines * 0.5, stone * 0.6)
    # top rim and dark hole
    L = paint(L, m * smoothstep(1.5, 0.5, np.minimum(np.minimum(X - x, x + size - X), np.minimum(Y - y, y + size - Y))), stone * 1.15)
    L = paint(L, rect_mask(w, h, x + 3, y + 3, x + size - 3, y + size - 3), col(0.08, 0.07, 0.07))
    L = paint(L, rect_mask(w, h, x + 4, y + 4, x + size - 4, y + size - 4) * 0.5, col(0.0, 0.0, 0.0))
    return L


def house_1():
    w, h = MANIFEST['house_1']
    rng = rng_for(301)
    L = layer(w, h)
    slate = col(0.42, 0.45, 0.52)
    # wall first (roof overhangs it)
    L = wall_strip(L, 24, 150, 216, 182, rng, col(0.66, 0.58, 0.46), door=(100, 22), windows=[(44, 18), (166, 18)], plank=True)
    L = gable_roof(L, 12, 14, 228, 158, 'x', slate, rng, row_h=9, snow=0.95)
    L = chimney(L, 170, 34, 22, rng)
    # roof shadow onto wall strip
    sh = rect_mask(w, h, 12, 158, 228, 166)
    L = paint(L, blur(sh, 3) * 0.5 * (L[..., 3] > 0.5), col(0.02, 0.02, 0.04))
    return drop_shadow(L, 6, 9, 6, 0.42)


def house_2():
    w, h = MANIFEST['house_2']
    rng = rng_for(302)
    L = layer(w, h)
    slate = col(0.38, 0.33, 0.33)  # darker brownish slate
    # L-shape: main wing ridge along x (top), second wing ridge along y (right side) going south
    # walls
    L = wall_strip(L, 26, 136, 176, 168, rng, col(0.60, 0.56, 0.50), door=(90, 22), windows=[(44, 18), (134, 16)], plank=False, trim=col(0.4, 0.3, 0.2))
    L = wall_strip(L, 180, 196, 262, 230, rng, col(0.60, 0.56, 0.50), door=None, windows=[(206, 20)], plank=False, trim=col(0.4, 0.3, 0.2))
    # second wing (drawn first, main wing overlaps)
    L = gable_roof(L, 170, 60, 276, 204, 'y', slate, rng, row_h=9, snow=0.9)
    # main wing
    L = gable_roof(L, 14, 16, 230, 144, 'x', slate, rng, row_h=9, snow=0.95)
    # eaves shadow of main wing onto second wing (the overlap)
    sh = rect_mask(w, h, 170, 144, 232, 152)
    L = paint(L, blur(sh, 3) * 0.5 * (L[..., 3] > 0.5), col(0.02, 0.02, 0.04))
    L = chimney(L, 60, 40, 24, rng)
    for (x0, y0, x1, y1) in [(14, 144, 176, 152), (180, 204, 276, 212)]:
        sh = rect_mask(w, h, x0, y0, x1, y1)
        L = paint(L, blur(sh, 3) * 0.5 * (L[..., 3] > 0.5), col(0.02, 0.02, 0.04))
    return drop_shadow(L, 6, 9, 6, 0.42)


def house_3():
    w, h = MANIFEST['house_3']
    rng = rng_for(303)
    L = layer(w, h)
    X, Y = grid(w, h)
    L = wall_strip(L, 30, 150, 162, 180, rng, col(0.58, 0.50, 0.40), door=(82, 20), windows=[(46, 14)], plank=True)
    x0, y0, x1, y1 = 14, 14, 178, 158
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 - 6
    straw = col(0.64, 0.52, 0.30)
    faces = [
        ([(x0, y0), (x1, y0), (cx, cy)], (0, -1), 1.10),   # north
        ([(x0, y0), (cx, cy), (x0, y1)], (-1, 0), 1.0),    # west
        ([(x1, y0), (x1, y1), (cx, cy)], (1, 0), 0.86),    # east
        ([(x0, y1), (cx, cy), (x1, y1)], (0, 1), 0.78),    # south
    ]
    for pts, d, lit in faces:
        m = poly_mask(w, h, pts)
        tex = thatch_tex(w, h, rng, straw, d) * lit
        # darker toward the eaves
        dist = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2)
        tex *= (1 - 0.15 * smoothstep(20, 80, dist))[..., None]
        L = paint(L, m, clamp01(tex))
        # individual straw strokes running down the slope
        segs_l, segs_d = [], []
        for _ in range(220):
            px, py = x0 + rng.random() * (x1 - x0), y0 + rng.random() * (y1 - y0)
            ln = 4 + rng.random() * 9
            jx, jy = (rng.random() - 0.5) * 0.5, (rng.random() - 0.5) * 0.5
            seg = [(px, py), (px + (d[0] + jx) * ln, py + (d[1] + jy) * ln)]
            (segs_l if rng.random() < 0.55 else segs_d).append(seg)
        L = paint(L, lines_mask(w, h, segs_l, 1.0) * m * 0.85, clamp01(straw * 1.3 * lit))
        L = paint(L, lines_mask(w, h, segs_d, 1.0) * m * 0.8, straw * 0.55 * lit)
        # layered thatch courses: soft bands parallel to the eaves
        along = (X - cx) * d[0] + (Y - cy) * d[1]
        band = smoothstep(0.75, 1.0, 0.5 + 0.5 * np.sin(along * 2 * math.pi / 14))
        L = paint(L, band * m * 0.25, straw * 0.55)
    # hip lines (ridges from the peak to corners): dark seam with a light edge
    ridges = [[(cx, cy), (x0, y0)], [(cx, cy), (x1, y0)], [(cx, cy), (x0, y1)], [(cx, cy), (x1, y1)]]
    rm = lines_mask(w, h, ridges, 2.5)
    L = paint(L, lines_mask(w, h, ridges, 4.0) * 0.4, straw * 0.5)
    L = paint(L, rm * 0.7, straw * 0.75)
    # straw fringe at the eaves
    rect = rect_mask(w, h, x0, y0, x1, y1)
    edge = rect - rect_mask(w, h, x0 + 3, y0 + 3, x1 - 3, y1 - 3)
    L = paint(L, clamp01(edge) * 0.6, straw * 0.6)
    # snow: patches on the north/west faces, a cap on the peak, light dusting on the hips
    north_west = smoothstep(0.5, -0.5, ((X - cx) + (Y - cy)) / 80)
    L = snow_patches(L, rect, north_west, rng, 0.55)
    cap = blob_mask(w, h, cx, cy - 1, 8, rng, wob=0.18, n=18, lobes=4)
    L = paint(L, cap, col(0.93, 0.95, 0.99))
    L = paint(L, clamp01(cap - np.roll(np.roll(cap, 1, axis=0), 1, axis=1)) * 0.5, col(0.72, 0.78, 0.92))
    # small chimney pipe
    L = paint(L, ellipse_mask(w, h, cx + 30, cy - 10, 5, 5), col(0.3, 0.3, 0.32))
    L = paint(L, ellipse_mask(w, h, cx + 30, cy - 10, 3, 3), col(0.08, 0.08, 0.08))
    sh = rect_mask(w, h, x0, 158, x1, 166)
    L = paint(L, blur(sh, 3) * 0.5 * (L[..., 3] > 0.5), col(0.02, 0.02, 0.04))
    return drop_shadow(L, 6, 9, 6, 0.42)


def barn():
    w, h = MANIFEST['barn']
    rng = rng_for(304)
    L = layer(w, h)
    X, Y = grid(w, h)
    red = col(0.55, 0.26, 0.18)
    # wall: red boards with big double door and white trim
    L = wall_strip(L, 28, 200, 308, 246, rng, red * 0.95, door=None, windows=[], plank=True, trim=col(0.85, 0.82, 0.75))
    # double door
    dx0, dx1, dy0, dy1 = 128, 208, 206, 245
    L = paint(L, rect_mask(w, h, dx0 - 3, dy0 - 3, dx1 + 3, dy1), col(0.85, 0.82, 0.75))
    door_tex = plank_tex(dx1 - dx0, dy1 - dy0, rng, 'y', plank=6, base=col(0.42, 0.20, 0.14))
    full = np.zeros((h, w, 3), np.float32)
    full[dy0:dy1, dx0:dx1] = door_tex
    L = paint(L, rect_mask(w, h, dx0, dy0, dx1, dy1), full)
    xm = (dx0 + dx1) / 2
    cross = lines_mask(w, h, [[(dx0, dy0), (xm, dy1)], [(xm, dy0), (dx0, dy1)], [(xm, dy0), (dx1, dy1)], [(dx1, dy0), (xm, dy1)],
                              [(xm, dy0), (xm, dy1)]], 3)
    L = paint(L, cross * rect_mask(w, h, dx0, dy0, dx1, dy1), col(0.85, 0.82, 0.75))
    # roof: red-brown, long rows (metal/plank sheets) -> use shingle rows but larger
    roof = col(0.50, 0.24, 0.17)
    L = gable_roof(L, 12, 16, 324, 210, 'x', roof, rng, row_h=14, ridge_col=col(0.42, 0.30, 0.18), snow=0.9)
    # ridge beam (timber) along the ridge
    ridge_y = 16 + (210 - 16) * 0.5
    beam = rect_mask(w, h, 8, ridge_y - 4, 328, ridge_y + 4)
    beam_tex = plank_tex(w, h, rng, 'x', plank=8, base=col(0.48, 0.36, 0.22))
    L = paint(L, beam, beam_tex)
    L = paint(L, rect_mask(w, h, 8, ridge_y + 2, 328, ridge_y + 4) * 0.6, col(0.2, 0.14, 0.08))
    L = paint(L, rect_mask(w, h, 8, ridge_y - 4, 328, ridge_y - 3) * 0.5, col(0.75, 0.6, 0.4))
    L = snow_ridge(L, rect_mask(w, h, 8, ridge_y - 2, 328, ridge_y + 1), rng, 0.9, 3)
    # vertical seams on the roof sheets
    seams = (((X - 12) % 24) < 1).astype(np.float32) * rect_mask(w, h, 12, 16, 324, 210)
    L = paint(L, seams * 0.35, roof * 0.6)
    # hay loft hatch on the south slope
    L = paint(L, rect_mask(w, h, 150, 150, 186, 180), col(0.30, 0.18, 0.10))
    L = paint(L, rect_mask(w, h, 153, 153, 183, 177), plank_tex(w, h, rng, 'y', plank=5, base=col(0.46, 0.33, 0.2)))
    sh = rect_mask(w, h, 12, 210, 324, 220)
    L = paint(L, blur(sh, 3) * 0.5 * (L[..., 3] > 0.5), col(0.02, 0.02, 0.04))
    return drop_shadow(L, 7, 10, 7, 0.42)


def chapel():
    w, h = MANIFEST['chapel']
    rng = rng_for(305)
    L = layer(w, h)
    X, Y = grid(w, h)
    stone = col(0.66, 0.63, 0.58)
    slate = col(0.36, 0.40, 0.48)
    # south wall with arched door
    L = wall_strip(L, 48, 236, 192, 276, rng, stone, door=None, windows=[(70, 12), (152, 12)], plank=False, trim=stone * 0.7)
    # arched door
    dcx, dw = 120, 26
    arch = np.maximum(rect_mask(w, h, dcx - dw / 2, 252, dcx + dw / 2, 276), ellipse_mask(w, h, dcx, 252, dw / 2, 10))
    L = paint(L, np.maximum(rect_mask(w, h, dcx - dw / 2 - 3, 252, dcx + dw / 2 + 3, 276), ellipse_mask(w, h, dcx, 252, dw / 2 + 3, 13)), stone * 0.75)
    L = paint(L, arch, col(0.36, 0.25, 0.14))
    L = paint(L, arch * (((X - dcx) % 6) < 1).astype(np.float32) * 0.5, col(0.2, 0.13, 0.07))
    # main roof: ridge along y
    L = gable_roof(L, 36, 60, 204, 244, 'y', slate, rng, row_h=9, snow=0.95)
    # bell tower at the north end: square with pyramid roof (taller, casts shadow)
    tx0, ty0, tx1, ty1 = 76, 16, 164, 104
    sh = rect_mask(w, h, tx0 + 8, ty0 + 10, tx1 + 10, ty1 + 14)
    L = paint(L, blur(sh, 4) * 0.5 * (L[..., 3] > 0.5), col(0.02, 0.02, 0.04))
    # tower walls strip (south side visible)
    L = wall_strip(L, tx0 + 6, ty1 - 14, tx1 - 6, ty1 + 6, rng, stone, door=None, windows=[], plank=False)
    # bell opening (dark arch) on the tower wall
    L = paint(L, np.maximum(rect_mask(w, h, 112, ty1 - 10, 128, ty1 + 4), ellipse_mask(w, h, 120, ty1 - 10, 8, 6)), col(0.12, 0.10, 0.10))
    L = paint(L, ellipse_mask(w, h, 120, ty1 - 6, 4, 4), col(0.70, 0.58, 0.28))  # bell
    cx, cy = (tx0 + tx1) / 2, (ty0 + ty1) / 2 - 4
    faces = [
        ([(tx0, ty0), (tx1, ty0), (cx, cy)], 1.10),
        ([(tx0, ty0), (cx, cy), (tx0, ty1 - 10)], 1.0),
        ([(tx1, ty0), (tx1, ty1 - 10), (cx, cy)], 0.85),
        ([(tx0, ty1 - 10), (cx, cy), (tx1, ty1 - 10)], 0.76),
    ]
    tower_tex = shingle_tex(w, h, rng, slate, 7, 'x')
    for pts, lit in faces:
        m = poly_mask(w, h, pts)
        L = paint(L, m, clamp01(tower_tex * lit))
    rm = lines_mask(w, h, [[(cx, cy), (tx0, ty0)], [(cx, cy), (tx1, ty0)], [(cx, cy), (tx0, ty1 - 10)], [(cx, cy), (tx1, ty1 - 10)]], 2)
    L = paint(L, rm * 0.6, slate * 0.6)
    L = snow_ridge(L, rm, rng, 0.5, 2)
    L = paint(L, ellipse_mask(w, h, cx, cy, 6, 5), col(0.93, 0.95, 0.99))
    # cross on top of the tower (seen from above: a cross shape with a highlight)
    cross = np.maximum(rect_mask(w, h, cx - 2, cy - 16, cx + 2, cy + 12), rect_mask(w, h, cx - 10, cy - 8, cx + 10, cy - 4))
    csh = np.zeros_like(cross)
    csh[4:, 3:] = cross[:-4, :-3]
    L = paint(L, blur(csh, 2) * 0.5, col(0.02, 0.02, 0.03))
    L = paint(L, cross, col(0.55, 0.50, 0.40))
    L = paint(L, np.maximum(rect_mask(w, h, cx - 1.5, cy - 15.5, cx - 0.5, cy + 11), rect_mask(w, h, cx - 9.5, cy - 7.5, cx + 9.5, cy - 6.5)) * 0.8, col(0.85, 0.80, 0.65))
    sh = rect_mask(w, h, 36, 244, 204, 252)
    L = paint(L, blur(sh, 3) * 0.5 * (L[..., 3] > 0.5), col(0.02, 0.02, 0.04))
    return drop_shadow(L, 6, 9, 6, 0.42)

# ---------------------------------------------------------------------------
# SMALL PROPS
# ---------------------------------------------------------------------------

def well():
    w, h = MANIFEST['well']
    rng = rng_for(401)
    L = layer(w, h)
    X, Y = grid(w, h)
    cx, cy = 40, 42
    ring_o, ring_i = 27, 17
    ring = ellipse_mask(w, h, cx, cy, ring_o, ring_o) - ellipse_mask(w, h, cx, cy, ring_i, ring_i)
    ring = clamp01(ring)
    stone = col(0.56, 0.55, 0.52)
    ang = np.arctan2(Y - cy, X - cx)
    seg = np.floor((ang + math.pi) / (2 * math.pi) * 12)
    tint = 0.85 + (np.sin(seg * 12.9898) * 0.5 + 0.5) * 0.3
    d = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2)
    hm = np.sin((d - ring_i) / (ring_o - ring_i) * math.pi)  # rounded ring profile
    lit = height_shade(hm * 6 * ring, 1.0, 0.5) * tint
    L = paint(L, ring, clamp01(stone[None, None, :] * lit[..., None]))
    # mortar between stones
    mortar = ring * smoothstep(0.08, 0.0, np.abs(((ang + math.pi) / (2 * math.pi) * 12) % 1 - 0.5) - 0.42)
    L = paint(L, mortar * 0.6, stone * 0.55)
    # dark hole with faint water glint
    hole = ellipse_mask(w, h, cx, cy, ring_i, ring_i)
    L = paint(L, hole, col(0.06, 0.07, 0.09))
    L = paint(L, ellipse_mask(w, h, cx + 3, cy + 4, 5, 3) * 0.35, col(0.25, 0.35, 0.45))
    # two posts & small gable roof across the middle
    for px in (cx - 30, cx + 30):
        pass
    # posts on left/right, beam across, and a small plank roof over the centre only
    for px in (cx - 30, cx + 30):
        L = paint(L, rrect_mask(w, h, px - 3, cy - 3, px + 3, cy + 3, 1), col(0.36, 0.26, 0.15))
        L = paint(L, rrect_mask(w, h, px - 2, cy - 2, px, cy, 1) * 0.6, col(0.6, 0.46, 0.3))
    L = paint(L, rect_mask(w, h, cx - 30, cy - 1.5, cx + 30, cy + 1.5), col(0.40, 0.29, 0.17))
    roof_x0, roof_x1, roof_y0, roof_y1 = cx - 20, cx + 20, cy - 12, cy + 10
    sh = rect_mask(w, h, roof_x0 + 4, roof_y0 + 6, roof_x1 + 4, roof_y1 + 7)
    L = paint(L, blur(sh, 3) * 0.5 * (L[..., 3] > 0.3), col(0.02, 0.02, 0.04))
    L = gable_roof(L, roof_x0, roof_y0, roof_x1, roof_y1, 'x', col(0.46, 0.34, 0.20), rng, row_h=6, snow=0.0)
    # crank handle sticking out on the right
    L = paint(L, rect_mask(w, h, cx + 30, cy - 1.5, cx + 37, cy + 1.5), col(0.3, 0.3, 0.32))
    L = paint(L, rect_mask(w, h, cx + 35, cy - 7, cx + 37, cy + 1), col(0.3, 0.3, 0.32))
    # bucket on the ring (left)
    L = paint(L, ellipse_mask(w, h, cx - 22, cy + 18, 4, 4), col(0.40, 0.30, 0.18))
    L = paint(L, ellipse_mask(w, h, cx - 22, cy + 18, 2.5, 2.5), col(0.2, 0.17, 0.12))
    return drop_shadow(L, 3, 5, 4, 0.40)


def cart():
    w, h = MANIFEST['cart']
    rng = rng_for(402)
    L = layer(w, h)
    X, Y = grid(w, h)
    bx0, by0, bx1, by1 = 16, 12, 72, 52
    # wheels (edge-on, along top and bottom sides) -- under the bed
    for wy in (by0 - 3, by1 + 3):
        wm = rrect_mask(w, h, 30, wy - 3, 62, wy + 3, 3)
        L = paint(L, wm, col(0.22, 0.18, 0.14))
        L = paint(L, rrect_mask(w, h, 31, wy - 1.5, 61, wy + 1.5, 1.5) * 0.5, col(0.5, 0.42, 0.3))
        # hub
        L = paint(L, ellipse_mask(w, h, 46, wy, 3, 3), col(0.3, 0.3, 0.32))
    # axle
    L = paint(L, rect_mask(w, h, 44, by0 - 3, 48, by1 + 3), col(0.25, 0.2, 0.15))
    # shafts to the right
    for sy in (by0 + 8, by1 - 8):
        L = paint(L, rect_mask(w, h, bx1 - 2, sy - 1.5, 94, sy + 1.5), col(0.42, 0.30, 0.18))
    # bed
    bed = rect_mask(w, h, bx0, by0, bx1, by1)
    tex = np.zeros((h, w, 3), np.float32)
    tex[by0:by1, bx0:bx1] = plank_tex(bx1 - bx0, by1 - by0, rng, 'x', plank=8, base=col(0.56, 0.42, 0.26))
    L = paint(L, bed, tex)
    # side boards (lighter rim, thicker)
    side = bed - rect_mask(w, h, bx0 + 4, by0 + 4, bx1 - 4, by1 - 4)
    L = paint(L, clamp01(side), col(0.46, 0.33, 0.19))
    L = paint(L, clamp01(bed - rect_mask(w, h, bx0 + 1, by0 + 1, bx1 - 1, by1 - 1)) * 0.6, col(0.30, 0.2, 0.12))
    # inner shadow from side boards
    inner = rect_mask(w, h, bx0 + 4, by0 + 4, bx1 - 4, by1 - 4)
    sh = inner * smoothstep(6, 0, np.minimum(X - (bx0 + 4), Y - (by0 + 4))) * 0.45
    L = paint(L, sh, col(0.02, 0.02, 0.03))
    # cargo: sacks / hay
    for (sx, sy, r, c) in [(34, 30, 8, col(0.70, 0.62, 0.45)), (50, 36, 7, col(0.66, 0.58, 0.40)), (54, 24, 6, col(0.72, 0.60, 0.32))]:
        m = ellipse_mask(w, h, sx, sy, r, r * 0.8)
        lit = height_shade(dome(m, 3, 0.5) * 8, 1, 0.5)
        L = paint(L, m, clamp01(c[None, None, :] * lit[..., None]))
    return drop_shadow(L, 3, 5, 3, 0.40)


def fence(horizontal=True):
    w, h = MANIFEST['fence_h'] if horizontal else MANIFEST['fence_v']
    rng = rng_for(403)
    if not horizontal:
        Lh = fence(True)
        return np.transpose(Lh, (1, 0, 2))[:, ::-1] if False else np.transpose(Lh, (1, 0, 2))
    L = layer(w, h)
    rail = col(0.50, 0.38, 0.24)
    for ry in (6, 12):
        m = rect_mask(w, h, 0, ry - 1.5, w, ry + 1.5)
        grain = 1 + (fbm(w, h, 12, 2, 2, rng) - 0.5) * 0.3
        L = paint(L, m, clamp01(rail[None, None, :] * grain[..., None]))
        L = paint(L, rect_mask(w, h, 0, ry - 1.5, w, ry - 0.7) * 0.5, clamp01(rail * 1.25))
        L = paint(L, rect_mask(w, h, 0, ry + 0.7, w, ry + 1.5) * 0.5, rail * 0.6)
    for px in (8, 48, 88):
        sh = rrect_mask(w, h, px - 3, 5, px + 6, 16, 2)
        L = paint(L, blur(sh, 1) * 0.4, col(0.02, 0.02, 0.03))
        m = rrect_mask(w, h, px - 4, 4, px + 4, 14, 1.5)
        L = paint(L, m, col(0.42, 0.30, 0.18))
        L = paint(L, rrect_mask(w, h, px - 3, 5, px + 1, 9, 1) * 0.6, col(0.60, 0.46, 0.30))
        L = paint(L, rect_mask(w, h, px - 4, 12, px + 4, 14) * 0.6, col(0.25, 0.17, 0.1))
    return drop_shadow(L, 2, 3, 2, 0.35)


def hay():
    w, h = MANIFEST['hay']
    rng = rng_for(404)
    L = layer(w, h)
    X, Y = grid(w, h)
    cx, cy = 30, 26
    rx, ry = 26, 17
    m = rrect_mask(w, h, cx - rx, cy - ry, cx + rx, cy + ry, 7)
    straw = col(0.74, 0.60, 0.32)
    cyl = np.cos(np.clip((Y - cy) / ry, -1, 1) * math.pi / 2)
    lit = 0.5 + 0.75 * np.clip(cyl, 0, 1) * (1 - 0.25 * smoothstep(-0.3, 1, (Y - cy) / ry))
    strands = 0.5 + 0.5 * np.sin(Y * 3.1 + fbm(w, h, 10, 10, 2, rng) * 9)
    lit *= 0.82 + 0.36 * strands
    lit *= 1 + (fbm(w, h, 14, 14, 2, rng) - 0.5) * 0.3
    L = paint(L, m, clamp01(straw[None, None, :] * lit[..., None]))
    # strands drawn as thin lines along x (light and dark)
    segs_l, segs_d = [], []
    for _ in range(70):
        y = cy + (rng.random() - 0.5) * 2 * (ry - 2)
        x = cx - rx + rng.random() * 2 * rx
        seg = [(x, y), (x + 6 + rng.random() * 14, y + (rng.random() - 0.5) * 2)]
        (segs_l if rng.random() < 0.6 else segs_d).append(seg)
    L = paint(L, lines_mask(w, h, segs_l, 0.8) * m * 0.55, clamp01(straw * 1.35))
    L = paint(L, lines_mask(w, h, segs_d, 0.8) * m * 0.5, straw * 0.55)
    # dark rim so the bale separates from the ground
    rim = clamp01(m - rrect_mask(w, h, cx - rx + 1.5, cy - ry + 1.5, cx + rx - 1.5, cy + ry - 1.5, 6))
    L = paint(L, rim * 0.6, straw * 0.5)
    # spiral end hint on the right
    d = np.sqrt(((X - (cx + rx - 5)) / 5) ** 2 + ((Y - cy) / ry) ** 2)
    arcs = smoothstep(0.1, 0.0, np.abs(((d * 3) % 1) - 0.5) - 0.3) * (X > cx + rx - 10)
    L = paint(L, arcs * m * 0.35, straw * 0.6)
    # twine bands
    for bx in (cx - 12, cx + 10):
        L = paint(L, rect_mask(w, h, bx - 1, cy - ry, bx + 1, cy + ry) * m * 0.7, col(0.45, 0.33, 0.18))
    return drop_shadow(L, 3, 4, 3, 0.40)


def barrel():
    w, h = MANIFEST['barrel']
    rng = rng_for(405)
    L = layer(w, h)
    X, Y = grid(w, h)
    cx, cy = 19, 19
    R = 16
    body = ellipse_mask(w, h, cx, cy, R, R)
    wood = col(0.52, 0.38, 0.22)
    lid = plank_tex(w, h, rng, 'x', plank=6, base=wood)
    shd = dir_shade(w, h, cx, cy, R, 0.3)
    L = paint(L, body, clamp01(lid * shd[..., None]))
    # outer stave rim (darker), band (steel)
    rim = body - ellipse_mask(w, h, cx, cy, R - 3, R - 3)
    L = paint(L, clamp01(rim), clamp01(wood[None, None, :] * 0.8 * shd[..., None]))
    band = ellipse_mask(w, h, cx, cy, R - 0.5, R - 0.5) - ellipse_mask(w, h, cx, cy, R - 2.5, R - 2.5)
    steel = col(0.40, 0.40, 0.44)
    L = paint(L, clamp01(band), clamp01(steel[None, None, :] * (shd * 1.1)[..., None]))
    # inner band
    band2 = ellipse_mask(w, h, cx, cy, R - 6, R - 6) - ellipse_mask(w, h, cx, cy, R - 7.2, R - 7.2)
    L = paint(L, clamp01(band2) * 0.8, clamp01(steel[None, None, :] * shd[..., None]))
    # rivets
    for a in np.linspace(0, 2 * math.pi, 6, endpoint=False):
        L = paint(L, ellipse_mask(w, h, cx + math.cos(a) * (R - 1.5), cy + math.sin(a) * (R - 1.5), 0.9, 0.9), col(0.65, 0.65, 0.68))
    # bung hole
    L = paint(L, ellipse_mask(w, h, cx + 4, cy - 3, 2, 2), col(0.2, 0.14, 0.08))
    return drop_shadow(L, 2, 3, 2, 0.4)


def crate():
    w, h = MANIFEST['crate']
    rng = rng_for(406)
    L = layer(w, h)
    X, Y = grid(w, h)
    x0, y0, x1, y1 = 3, 3, 39, 39
    body = rrect_mask(w, h, x0, y0, x1, y1, 1.5)
    wood = col(0.62, 0.46, 0.27)
    tex = plank_tex(w, h, rng, 'x', plank=9, base=wood)
    shd = dir_shade(w, h, 21, 21, 18, 0.22)
    L = paint(L, body, clamp01(tex * shd[..., None]))
    # frame boards around the edge
    frame = body - rrect_mask(w, h, x0 + 5, y0 + 5, x1 - 5, y1 - 5, 1)
    ftex = plank_tex(w, h, rng, 'y', plank=5, base=wood * 1.05)
    L = paint(L, clamp01(frame), clamp01(ftex * shd[..., None]))
    # cross planks with a dark outline / cast shadow so the X reads clearly
    diag = [[(x0 + 3, y0 + 3), (x1 - 3, y1 - 3)], [(x1 - 3, y0 + 3), (x0 + 3, y1 - 3)]]
    cross = lines_mask(w, h, diag, 6) * body
    outline = lines_mask(w, h, [[(p0[0] + 1, p0[1] + 1.2), (p1[0] + 1, p1[1] + 1.2)] for p0, p1 in diag], 7.5) * body
    L = paint(L, clamp01(outline) * 0.55, wood * 0.35)
    ctex = clamp01(wood[None, None, :] * 1.15 * shd[..., None] * (1 + (fbm(w, h, 8, 8, 2, rng) - 0.5) * 0.25)[..., None])
    L = paint(L, cross, ctex)
    # bevel highlight along the upper-left edge of each diagonal plank
    hl = clamp01(cross - np.roll(np.roll(cross, 1, axis=0), 1, axis=1)) * body
    L = paint(L, hl * 0.6, clamp01(wood * 1.4))
    # plank edge shadows (bevel): darken 1px on bottom/right of frame & cross
    edges = clamp01(blur(frame + cross, 1) - (frame + cross)) * 0.0
    L = paint(L, clamp01(body - rrect_mask(w, h, x0, y0, x1 - 1.2, y1 - 1.2, 1.5)) * 0.7, wood * 0.45)
    L = paint(L, clamp01(body - rrect_mask(w, h, x0 + 1.2, y0 + 1.2, x1, y1, 1.5)) * 0.6, clamp01(wood * 1.35))
    inner_sh = clamp01(rrect_mask(w, h, x0 + 5, y0 + 5, x1 - 5, y1 - 5, 1) - rrect_mask(w, h, x0 + 6.2, y0 + 6.2, x1 - 5, y1 - 5, 1))
    L = paint(L, inner_sh * 0.5, wood * 0.4)
    # nail heads
    for (nx, ny) in [(x0 + 3, y0 + 3), (x1 - 3, y0 + 3), (x0 + 3, y1 - 3), (x1 - 3, y1 - 3), (21, 21), (21, y0 + 3), (21, y1 - 3), (x0 + 3, 21), (x1 - 3, 21)]:
        L = paint(L, ellipse_mask(w, h, nx + 0.5, ny + 0.6, 1.3, 1.3) * 0.5, col(0.1, 0.08, 0.05))
        L = paint(L, ellipse_mask(w, h, nx, ny, 1.2, 1.2), col(0.32, 0.30, 0.28))
        L = paint(L, ellipse_mask(w, h, nx - 0.4, ny - 0.4, 0.5, 0.5), col(0.7, 0.68, 0.65))
    return drop_shadow(L, 3, 4, 2, 0.42)


def gravestone():
    w, h = MANIFEST['gravestone']
    rng = rng_for(407)
    L = layer(w, h)
    X, Y = grid(w, h)
    cx = 15
    # grass tuft base & earth
    L = paint(L, ellipse_mask(w, h, cx, 30, 11, 5) * 0.8, col(0.33, 0.27, 0.18))
    # slab: rounded top, slight 3/4: top face lighter, south face strip darker
    slab = np.maximum(rrect_mask(w, h, cx - 8, 10, cx + 8, 32, 1), ellipse_mask(w, h, cx, 10, 8, 7))
    stone = col(0.58, 0.58, 0.56)
    n = fbm(w, h, 6, 8, 3, rng)
    shd = dir_shade(w, h, cx, 18, 12, 0.3)
    L = paint(L, slab, clamp01(stone[None, None, :] * (shd * (1 + (n - 0.5) * 0.2))[..., None]))
    # front (south) face strip
    front = rect_mask(w, h, cx - 8, 28, cx + 8, 32) * slab
    L = paint(L, front, stone * 0.6)
    # bevel edge
    edge = clamp01(slab - np.maximum(rrect_mask(w, h, cx - 7, 11, cx + 7, 32, 1), ellipse_mask(w, h, cx, 11, 7, 6)))
    L = paint(L, edge * 0.6, stone * 0.55)
    L = paint(L, edge * smoothstep(0.5, -0.5, ((X - cx) + (Y - 14)) / 6) * 0.6, clamp01(stone * 1.3))
    # engraving: small cross and lines
    L = paint(L, np.maximum(rect_mask(w, h, cx - 0.7, 8, cx + 0.7, 16), rect_mask(w, h, cx - 3.5, 10.5, cx + 3.5, 11.9)), stone * 0.5)
    for ly in (19, 22, 25):
        L = paint(L, rect_mask(w, h, cx - 5, ly, cx + 5, ly + 1) * 0.6, stone * 0.55)
    # moss
    L = paint(L, smoothstep(0.7, 0.85, fbm(w, h, 5, 6, 2, rng)) * slab * 0.5, col(0.40, 0.48, 0.28))
    return drop_shadow(L, 3, 4, 3, 0.42)


def mound():
    w, h = MANIFEST['mound']
    rng = rng_for(408)
    L = layer(w, h)
    X, Y = grid(w, h)
    cx, cy = 28, 21
    m = ellipse_mask(w, h, cx, cy, 24, 15, soft=2.0)
    # ragged edge via noise
    edge_n = fbm(w, h, 6, 6, 3, rng)
    m = clamp01(m - smoothstep(0.55, 0.9, edge_n) * (1 - ellipse_mask(w, h, cx, cy, 18, 10)) * 0.9)
    earth = col(0.30, 0.22, 0.14)
    hm = dome(m, 6, 0.7) * (1 + (fbm(w, h, 7, 7, 3, rng) - 0.5) * 0.5)
    shd = height_shade(hm * 10, 1.0, 0.5)
    tex = 1 + (fbm(w, h, 12, 12, 3, rng) - 0.5) * 0.3
    L = paint(L, m, clamp01(earth[None, None, :] * (shd * tex)[..., None]))
    # cracks radiating from the centre
    segs = []
    for i in range(7):
        a = i * 2 * math.pi / 7 + rng.random() * 0.5
        pts = [(cx, cy)]
        x, y = cx, cy
        for s in range(3):
            x += math.cos(a + (rng.random() - 0.5) * 0.9) * (4 + rng.random() * 5)
            y += math.sin(a + (rng.random() - 0.5) * 0.9) * (3 + rng.random() * 3)
            pts.append((x, y))
        segs.append(pts)
    cr = lines_mask(w, h, segs, 1.6) * m
    L = paint(L, cr, col(0.08, 0.05, 0.03))
    L = paint(L, lines_mask(w, h, segs, 3.2) * m * 0.3, col(0.1, 0.07, 0.04))
    # central split (darkest)
    L = paint(L, ellipse_mask(w, h, cx, cy, 6, 3.5) * 0.85, col(0.05, 0.03, 0.02))
    # clods (small lit lumps)
    for _ in range(14):
        a = rng.random() * 6.28
        r = 6 + rng.random() * 16
        px, py = cx + math.cos(a) * r, cy + math.sin(a) * r * 0.6
        cm = ellipse_mask(w, h, px, py, 2.2, 1.6) * m
        L = paint(L, cm, earth * 0.75)
        L = paint(L, ellipse_mask(w, h, px - 0.6, py - 0.6, 1.1, 0.8) * m, clamp01(earth * 1.4))
    # scattered dirt specks outside the rim
    sp = smoothstep(0.86, 0.95, fbm(w, h, 14, 14, 1, rng)) * ellipse_mask(w, h, cx, cy, 27, 18.5, 3) * (1 - m)
    L = paint(L, sp * 0.8, earth * 0.8)
    return drop_shadow(L, 1, 2, 2, 0.3)


def torch():
    w, h = MANIFEST['torch']
    rng = rng_for(409)
    L = layer(w, h)
    cx, cy = 14, 14
    X, Y = grid(w, h)
    outer = ellipse_mask(w, h, cx, cy, 10.5, 10.5)
    iron = col(0.22, 0.22, 0.25)
    shd = dir_shade(w, h, cx, cy, 10, 0.4)
    L = paint(L, outer, clamp01(iron[None, None, :] * shd[..., None]))
    # rivets on the ring
    for a in np.linspace(0, 2 * math.pi, 6, endpoint=False):
        L = paint(L, ellipse_mask(w, h, cx + math.cos(a) * 8.6, cy + math.sin(a) * 8.6, 1.0, 1.0), col(0.5, 0.5, 0.54))
    wood = col(0.45, 0.32, 0.18)
    inner = ellipse_mask(w, h, cx, cy, 7.5, 7.5)
    L = paint(L, inner, clamp01(wood[None, None, :] * (shd * (1 + (fbm(w, h, 6, 6, 2, rng) - 0.5) * 0.3))[..., None]))
    # charred centre & ember
    L = paint(L, ellipse_mask(w, h, cx, cy, 5, 5), col(0.12, 0.08, 0.06))
    d = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2)
    ember = clamp01(1 - d / 4.0) ** 1.5
    L = paint(L, ember, col(1.0, 0.55, 0.15))
    L = paint(L, clamp01(1 - d / 2.0) ** 1.2, col(1.0, 0.9, 0.6))
    return drop_shadow(L, 2, 3, 2, 0.4)


def torch_flame():
    w, h = MANIFEST['torch_flame']
    L = layer(w, h)
    X, Y = grid(32, 32)
    for f in range(3):
        rng = rng_for(410 + f)
        cx, cy = 16, 16
        ang = np.arctan2(Y - cy, X - cx)
        n = fbm(32, 32, 4, 4, 2, rng)
        wob = 1 + 0.18 * np.sin(ang * 3 + rng.random() * 6) + 0.12 * np.sin(ang * 5 + rng.random() * 6) + (n - 0.5) * 0.4
        d = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2) / (13.5 * wob)
        a = clamp01(1 - d) ** 1.6
        core = clamp01(1 - d / 0.45) ** 1.2
        mid = clamp01(1 - d / 0.8)
        rgb = np.zeros((32, 32, 3), np.float32)
        orange = col(1.0, 0.45, 0.08)
        yellow = col(1.0, 0.82, 0.30)
        white = col(1.0, 0.97, 0.85)
        rgb[:] = orange
        rgb = lerp(rgb, yellow[None, None, :], mid[..., None])
        rgb = lerp(rgb, white[None, None, :], core[..., None])
        frame = np.concatenate([rgb, a[..., None]], axis=2)
        L[:, f * 32:(f + 1) * 32] = frame
    return L

# ---------------------------------------------------------------------------
# LIGHTS, FOG, VIGNETTE
# ---------------------------------------------------------------------------

def light_radial():
    w, h = MANIFEST['light_radial']
    X, Y = grid(w, h)
    d = np.sqrt((X - w / 2) ** 2 + (Y - h / 2) ** 2) / 128.0
    t = clamp01(d)
    a = (1 - t) ** 2 * (1 + t)  # soft quadratic-ish, 1 at centre, 0 at r=128
    a = clamp01(a * 1.0)
    L = np.ones((h, w, 4), np.float32)
    L[..., 3] = a
    return L


def light_cone():
    w, h = MANIFEST['light_cone']
    X, Y = grid(w, h)
    ax, ay = 16.0, 256.0
    dx = X - ax
    dy = Y - ay
    dist = np.sqrt(dx * dx + dy * dy)
    ang = np.degrees(np.arctan2(np.abs(dy), np.maximum(dx, 1e-3)))
    ang = np.where(dx <= 0, 180.0, ang)
    half = 24.0
    # soft edge: wider in degrees near apex so the start stays round
    edge_w = 6.0 + 60.0 / (1 + dist / 25.0)
    a_ang = smoothstep(half, half - edge_w, ang)
    a_dist = clamp01(1 - dx / 724.0) ** 1.7
    a_dist *= smoothstep(-5, 25, dx)
    # brighter along the axis
    axis_boost = 0.72 + 0.28 * smoothstep(half, 0.0, ang)
    beam = a_ang * a_dist * axis_boost
    hotspot = np.exp(-(dist / 24.0) ** 2) * 0.95
    a = clamp01(beam + hotspot)
    L = np.ones((h, w, 4), np.float32)
    L[..., 3] = a
    return L


def fog(seed, big=True):
    w, h = MANIFEST['fog_1']
    rng = rng_for(seed)
    if big:
        n = fbm(w, h, 3, 3, 6, rng, gain=0.55)
        n = norm01(n)
        a = smoothstep(0.30, 0.90, n) ** 1.2 * 0.55
    else:
        n = fbm(w, h, 6, 6, 5, rng, gain=0.5)
        r = ridged(w, h, 5, 5, 4, rng)
        n = norm01(n * 0.6 + r * 0.4)
        a = smoothstep(0.35, 0.95, n) ** 1.1 * 0.45
    L = np.ones((h, w, 4), np.float32)
    L[..., 3] = a
    return L


def vignette():
    w, h = MANIFEST['vignette']
    X, Y = grid(w, h)
    d = np.sqrt(((X - w / 2) / (w / 2)) ** 2 + ((Y - h / 2) / (h / 2)) ** 2) / math.sqrt(2)
    a = 0.75 * smoothstep(0.55, 1.0, d)
    L = np.zeros((h, w, 4), np.float32)
    L[..., 3] = a
    return L

# ---------------------------------------------------------------------------
# MENU BACKGROUND
# ---------------------------------------------------------------------------

def mountain_profile(w, rng, base_y, amp, freq, octaves=4, jag=0.0):
    x = np.arange(w, dtype=np.float32)
    y = np.zeros(w, np.float32)
    a = amp
    f = freq
    for _ in range(octaves):
        ph = rng.random() * 6.28
        y += a * np.sin(x / w * 2 * math.pi * f + ph)
        a *= 0.5
        f *= 2.1
    if jag > 0:
        n = value_noise(w, 1, 60, 1, rng)[0]
        y += (n - 0.5) * jag
    return base_y - y


def pine_silhouette_poly(x, base_y, height, width, rng):
    pts = [(x, base_y - height)]
    tiers = 6
    for i in range(1, tiers + 1):
        t = i / tiers
        y = base_y - height * (1 - t)
        wdt = width * t * (0.9 + rng.random() * 0.2)
        pts.append((x + wdt * 0.6, y - height * 0.04))
        pts.append((x + wdt, y))
    pts.append((x + width * 0.08, base_y))
    pts.append((x - width * 0.08, base_y))
    left = [(x - (px - x), py) for px, py in pts[1:-2]][::-1]
    return pts[:-2] + [pts[-2], pts[-1]] + [(x - width * 0.08, base_y)] + left


def menu_bg():
    w, h = MANIFEST['menu_bg']
    rng = rng_for(500)
    X, Y = grid(w, h)
    L = np.ones((h, w, 4), np.float32)
    # sky gradient
    t = clamp01(Y / (h * 0.72))
    top = col(0.03, 0.045, 0.11)
    hor = col(0.13, 0.17, 0.32)
    sky = lerp(top[None, None, :], hor[None, None, :], (t ** 1.4)[..., None])
    # faint nebula/cloud haze
    haze = fbm(w, h, 4, 2, 4, rng)
    sky += (smoothstep(0.5, 0.9, haze) * 0.06 * smoothstep(0.2, 0.7, t))[..., None] * col(0.4, 0.5, 0.8)[None, None, :]
    L[..., :3] = sky
    # stars
    st = rng.random((900, 3))
    star_layer = np.zeros((h, w), np.float32)
    for sx, sy, sb in st:
        px, py = int(sx * w), int((sy ** 1.6) * h * 0.66)
        if 0 <= py < h and 0 <= px < w:
            b = 0.35 + sb * 0.65
            star_layer[py, px] = max(star_layer[py, px], b)
            if sb > 0.8:
                for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    qx, qy = px + ox, py + oy
                    if 0 <= qy < h and 0 <= qx < w:
                        star_layer[qy, qx] = max(star_layer[qy, qx], b * 0.4)
    star_glow = blur(star_layer, 2) * 1.5
    # calmer centre-top (logo area)
    calm = 1 - 0.65 * smoothstep(380, 120, np.abs(X - w / 2)) * smoothstep(330, 60, Y)
    L[..., :3] = clamp01(L[..., :3] + ((star_layer * 0.9 + star_glow * 0.25) * calm)[..., None] * col(0.9, 0.93, 1.0)[None, None, :])
    # moon
    mx, my, mr = 1085, 175, 68
    d = np.sqrt((X - mx) ** 2 + (Y - my) ** 2)
    halo = clamp01(1 - (d - mr) / 260) ** 3 * (d > mr) * 0.35 + clamp01(1 - (d - mr) / 60) ** 2 * (d > mr) * 0.25
    L[..., :3] = clamp01(L[..., :3] + halo[..., None] * col(0.55, 0.62, 0.85)[None, None, :])
    moon = smoothstep(1.0, -1.0, d - mr)
    mn = fbm(w, h, 40, 25, 3, rng)
    moon_rgb = col(0.93, 0.92, 0.84)[None, None, :] * (0.9 + (mn - 0.5) * 0.25)[..., None]
    # craters
    for (ox, oy, cr) in [(-20, -12, 14), (18, 10, 10), (5, -30, 7), (-8, 26, 9), (28, -22, 6)]:
        cm = ellipse_mask(w, h, mx + ox, my + oy, cr, cr * 0.9)
        moon_rgb = moon_rgb * (1 - cm * 0.14)[..., None]
        moon_rgb = moon_rgb * (1 + (ellipse_mask(w, h, mx + ox - cr * 0.3, my + oy - cr * 0.3, cr * 0.9, cr * 0.8) - cm) * 0.0)[..., None]
    # limb shading (lit from upper right)
    limb = 1 - 0.25 * smoothstep(0.3, 1.0, d / mr) * smoothstep(0.3, -0.6, ((X - mx) - (Y - my)) / mr)
    moon_rgb = moon_rgb * limb[..., None]
    L = paint(L, moon, clamp01(moon_rgb))

    # mountains: far, mid, near
    def draw_ridge(L, prof, color, snow=None, snow_depth=0.0, snowline=None):
        m = (Y >= prof[None, :]).astype(np.float32)
        m = blur(m, 1)
        L = paint(L, m, color)
        if snow is not None:
            depth = Y - prof[None, :]
            cap = smoothstep(snow_depth, snow_depth * 0.2, depth) * m
            # snow only on high peaks
            cap *= smoothstep(snowline + 40, snowline - 30, prof)[None, :]
            # noisy snow edge
            nn = fbm(w, h, 60, 20, 2, rng)
            cap *= smoothstep(0.3, 0.6, nn + (snow_depth * 0.2 - depth) / snow_depth)
            L = paint(L, clamp01(cap), snow)
        return L
    far = mountain_profile(w, rng, 520, 95, 1.3, 4, jag=30)
    far = np.minimum(far, mountain_profile(w, rng, 540, 70, 2.2, 3, jag=20))
    L = draw_ridge(L, far, col(0.16, 0.20, 0.34), snow=col(0.52, 0.58, 0.74), snow_depth=70, snowline=480)
    # haze between layers
    L[..., :3] = clamp01(L[..., :3] + (smoothstep(420, 620, Y) * (Y < 640) * 0.06)[..., None] * col(0.5, 0.6, 0.9)[None, None, :])
    mid = mountain_profile(w, rng, 590, 80, 1.8, 4, jag=26)
    L = draw_ridge(L, mid, col(0.11, 0.14, 0.25), snow=col(0.36, 0.42, 0.58), snow_depth=40, snowline=560)
    near = mountain_profile(w, rng, 650, 50, 2.6, 4, jag=18)
    L = draw_ridge(L, near, col(0.07, 0.09, 0.17))

    # village: dark rooftops along y ~ 600..700 with glowing windows & torches
    glow = np.zeros((h, w, 3), np.float32)
    roofs = []
    xx = 120
    while xx < w - 140:
        bw = 60 + rng.random() * 90
        bh = 28 + rng.random() * 36
        by = 690 + rng.random() * 20 - (xx - w / 2) ** 2 / (w * w) * 60
        roofs.append((xx, by, bw, bh))
        xx += bw + 20 + rng.random() * 60
    # chapel with tower in the village (left of centre)
    polys = []
    windows = []
    for (bx, by, bw, bh) in roofs:
        polys.append([(bx, by), (bx + bw * 0.5, by - bh), (bx + bw, by), (bx + bw, by + 30), (bx, by + 30)])
        nwin = int(rng.random() * 3)
        for _ in range(nwin):
            wx = bx + 8 + rng.random() * (bw - 16)
            wy = by + 6 + rng.random() * 16
            windows.append((wx, wy, 5 + rng.random() * 3, 7 + rng.random() * 3))
    # chapel
    cxp = 440
    polys.append([(cxp, 700), (cxp + 40, 672), (cxp + 80, 700), (cxp + 80, 735), (cxp, 735)])
    polys.append([(cxp - 4, 700), (cxp + 8, 640), (cxp + 14, 600), (cxp + 20, 640), (cxp + 32, 700)])
    polys.append([(cxp + 13, 586), (cxp + 15, 586), (cxp + 15, 602), (cxp + 13, 602)])
    polys.append([(cxp + 9, 591), (cxp + 19, 591), (cxp + 19, 593), (cxp + 9, 593)])
    windows.append((cxp + 36, 708, 7, 12))
    vm = polys_mask(w, h, polys)
    L = paint(L, vm, col(0.045, 0.05, 0.09))
    # roof highlight (moonlit) on right edges
    for (bx, by, bw, bh) in roofs:
        rm = lines_mask(w, h, [[(bx + bw * 0.5, by - bh), (bx + bw, by)]], 1.5)
        L = paint(L, rm * 0.6, col(0.22, 0.26, 0.40))
    # windows (warm) + glows
    warm = col(1.0, 0.72, 0.32)
    for (wx, wy, ww, wh) in windows:
        wm = rect_mask(w, h, wx, wy, wx + ww, wy + wh)
        L = paint(L, wm, col(1.0, 0.85, 0.55))
        g = np.exp(-(((X - wx - ww / 2) ** 2 + (Y - wy - wh / 2) ** 2) / (2 * 22.0 ** 2)))
        glow += g[..., None] * warm[None, None, :] * 0.35
    # torches
    for tx in (300, 700, 980, 1200):
        ty = 712 + rng.random() * 12
        L = paint(L, rect_mask(w, h, tx - 1.5, ty, tx + 1.5, ty + 26), col(0.08, 0.06, 0.05))
        L = paint(L, ellipse_mask(w, h, tx, ty - 2, 3.5, 5), col(1.0, 0.85, 0.45))
        g = np.exp(-(((X - tx) ** 2 + (Y - ty) ** 2) / (2 * 40.0 ** 2)))
        glow += g[..., None] * warm[None, None, :] * 0.55
    L[..., :3] = clamp01(L[..., :3] + glow)
    # ground: dark meadow/snow field with mist
    ground = (Y > 728).astype(np.float32)
    gcol = lerp(col(0.06, 0.08, 0.14)[None, None, :], col(0.10, 0.13, 0.20)[None, None, :], smoothstep(728, 900, Y)[..., None])
    L = paint(L, blur(ground, 1), gcol)
    L[..., :3] = clamp01(L[..., :3] + glow * ground[..., None] * 0.6)
    mist_n = fbm(w, h, 6, 3, 4, rng)
    mist = smoothstep(0.35, 0.8, mist_n) * smoothstep(640, 720, Y) * smoothstep(880, 760, Y) * 0.35
    mist += smoothstep(0.4, 0.75, fbm(w, h, 10, 4, 3, rng)) * smoothstep(690, 740, Y) * smoothstep(900, 790, Y) * 0.25
    L = paint(L, mist, col(0.55, 0.62, 0.80))
    # foreground pines (left & right, leaving the centre lower area open)
    fg = []
    for (px, hgt, wd) in [(60, 420, 150), (150, 330, 120), (240, 250, 100), (1380, 440, 160), (1300, 360, 130), (1220, 260, 100), (1130, 200, 80), (330, 180, 70)]:
        fg.append(pine_silhouette_poly(px, 900 + 10, hgt, wd, rng))
    fgm = polys_mask(w, h, fg)
    # trunks
    for (px, hgt, wd) in [(60, 420, 150), (150, 330, 120), (240, 250, 100), (1380, 440, 160), (1300, 360, 130), (1220, 260, 100), (1130, 200, 80), (330, 180, 70)]:
        fgm = np.maximum(fgm, rect_mask(w, h, px - wd * 0.04, 900 - hgt * 0.2, px + wd * 0.04, 900))
    L = paint(L, fgm, col(0.025, 0.03, 0.06))
    # moonlit rim on pines right side
    rim = clamp01(fgm - np.roll(fgm, 2, axis=1)) * smoothstep(0.2, 1.0, np.roll(fgm, -1, axis=1))
    L = paint(L, rim * 0.5, col(0.18, 0.22, 0.36))
    # soft overall vignette
    dv = np.sqrt(((X - w / 2) / (w / 2)) ** 2 + ((Y - h / 2) / (h / 2)) ** 2) / math.sqrt(2)
    L[..., :3] *= (1 - 0.45 * smoothstep(0.5, 1.05, dv))[..., None]
    L[..., 3] = 1.0
    return L

# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

def main():
    os.makedirs(OUT, exist_ok=True)
    print(f'Writing environment textures to {OUT}')
    gen_tiles()
    save('tree_pine_1', pine(128, 128, 201, col(0.22, 0.42, 0.28), tiers=5, snow=0.5))
    save('tree_pine_2', pine(128, 128, 202, col(0.27, 0.45, 0.24), tiers=6, snow=0.3))
    save('tree_pine_3', pine(112, 112, 203, col(0.20, 0.38, 0.30), tiers=5, snow=0.9))
    save('tree_oak', oak(128, 128, 204))
    save('tree_dead', dead_tree(96, 96, 205))
    save('shrub_1', shrub(48, 48, 211, col(0.32, 0.46, 0.24), lobes=7))
    save('shrub_2', shrub(56, 48, 212, col(0.42, 0.50, 0.24), lobes=9, spread=0.6))
    save('shrub_berry', shrub(48, 48, 213, col(0.28, 0.42, 0.24), lobes=7, berries=True))
    save('rock_small', rock(36, 32, 221, lichen=False, facets=False))
    save('rock_med', rock(64, 56, 222))
    save('boulder_1', rock(112, 96, 223))
    save('boulder_2', rock(128, 104, 224))
    save('stump', stump(40, 40, 231))
    save('log', log_prop(80, 28, 232))
    save('house_1', house_1())
    save('house_2', house_2())
    save('house_3', house_3())
    save('barn', barn())
    save('chapel', chapel())
    save('well', well())
    save('cart', cart())
    save('fence_h', fence(True))
    save('fence_v', fence(False))
    save('hay', hay())
    save('barrel', barrel())
    save('crate', crate())
    save('gravestone', gravestone())
    save('mound', mound())
    save('torch', torch())
    save('torch_flame', torch_flame())
    save('light_radial', light_radial())
    save('light_cone', light_cone())
    save('fog_1', fog(601, big=True))
    save('fog_2', fog(602, big=False))
    save('menu_bg', menu_bg())
    save('vignette', vignette())
    # verify
    print('\nVerification:')
    bad = 0
    for name, (w, h) in MANIFEST.items():
        p = os.path.join(OUT, name + '.png')
        with Image.open(p) as im:
            ok = im.size == (w, h) and im.mode == 'RGBA'
            bad += 0 if ok else 1
            print(f'  {"OK " if ok else "BAD"} {name + ".png":22s} {im.size[0]}x{im.size[1]} {im.mode}')
    if bad:
        print(f'{bad} file(s) with wrong size!')
        sys.exit(1)
    print(f'All {len(MANIFEST)} textures OK.')


if __name__ == '__main__':
    main()
