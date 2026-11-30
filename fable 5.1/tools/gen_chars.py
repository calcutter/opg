#!/usr/bin/env python3
"""
OPG character / FX / UI texture generator.

Writes every character, weapon, projectile, pickup, particle and UI texture
listed in src/config.js (TEX) into public/assets/textures/.  Deterministic and
idempotent: run `python3 tools/gen_chars.py` from the project folder.

Only numpy + Pillow are used.  Shapes are drawn with PIL at 4x supersampling
and box-downsampled with premultiplied alpha for clean anti-aliased edges, then
outlines / shadows / glows are applied in numpy at the final size.

Every character / weapon / projectile sprite FACES RIGHT (+x) and is centred in
its frame; the game rotates sprites toward the aim direction.
"""
import os
import re
import sys
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'public', 'assets', 'textures')
CONFIG = os.path.join(ROOT, 'src', 'config.js')

S = 4  # supersample factor

# ---------------------------------------------------------------------------
# colour helpers
# ---------------------------------------------------------------------------

def rgb(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

def mix(c, d, t):
    return tuple(int(round(c[i] * (1 - t) + d[i] * t)) for i in range(3)) + (c[3] if len(c) > 3 else 255,)

def lighten(c, t):
    return mix(c, (255, 255, 255, 255), t)

def darken(c, t):
    return mix(c, (0, 0, 0, 255), t)

def alpha(c, a):
    return (c[0], c[1], c[2], int(a))

WHITE = (255, 255, 255, 255)
BLACK = (0, 0, 0, 255)
OUTLINE = (18, 14, 22, 255)

# UI palette
SLATE = rgb('#1b2030')
SLATE_L = rgb('#2a3145')
BRONZE = rgb('#b08040')
BRONZE_L = rgb('#dcae60')
BRONZE_D = rgb('#6e4a20')
PARCH = rgb('#e8e2d0')
AMBER = rgb('#ffb347')

# ---------------------------------------------------------------------------
# numpy RGBA helpers (float32, 0..1, straight alpha, shape (h, w, 4))
# ---------------------------------------------------------------------------

def to_np(im):
    return np.asarray(im.convert('RGBA'), dtype=np.float32) / 255.0

def to_pil(a):
    return Image.fromarray(np.clip(a * 255.0 + 0.5, 0, 255).astype(np.uint8), 'RGBA')

def blank(w, h):
    return np.zeros((h, w, 4), np.float32)

def over(dst, src):
    """src OVER dst (straight alpha), returns new array."""
    sa = src[..., 3:4]
    da = dst[..., 3:4]
    oa = sa + da * (1 - sa)
    rgb_ = src[..., :3] * sa + dst[..., :3] * da * (1 - sa)
    out = np.zeros_like(dst)
    nz = oa[..., 0] > 1e-6
    out[..., :3][nz] = rgb_[nz] / oa[nz]
    out[..., 3:4] = oa
    return out

def down(im):
    """Downsample a supersampled PIL RGBA image by S with premultiplied box filter."""
    a = to_np(im)
    h, w = a.shape[0] // S, a.shape[1] // S
    pm = a.copy()
    pm[..., :3] *= pm[..., 3:4]
    pm = pm.reshape(h, S, w, S, 4).mean(axis=(1, 3))
    out = np.zeros_like(pm)
    al = pm[..., 3]
    nz = al > 1e-6
    out[..., :3][nz] = pm[..., :3][nz] / al[nz, None]
    out[..., 3] = al
    return out

def dilate(mask, r):
    """Max-filter a 2D float mask with a disc of radius r (pixels)."""
    rr = int(math.ceil(r))
    pad = np.pad(mask, rr)                      # no wrap-around at the frame edges
    out = pad.copy()
    for dy in range(-rr, rr + 1):
        for dx in range(-rr, rr + 1):
            if dx * dx + dy * dy <= r * r + 0.01 and (dx or dy):
                out = np.maximum(out, np.roll(np.roll(pad, dy, 0), dx, 1))
    return out[rr:-rr, rr:-rr]

def blur(a, radius):
    """Gaussian blur an RGBA float array (premultiplied internally)."""
    pm = a.copy()
    pm[..., :3] *= pm[..., 3:4]
    im = Image.fromarray(np.clip(pm * 255 + 0.5, 0, 255).astype(np.uint8), 'RGBA')
    im = im.filter(ImageFilter.GaussianBlur(radius))
    pm = np.asarray(im, np.float32) / 255.0
    out = np.zeros_like(pm)
    al = pm[..., 3]
    nz = al > 1e-6
    out[..., :3][nz] = pm[..., :3][nz] / al[nz, None]
    out[..., 3] = al
    return out

def outline(a, color=OUTLINE, r=1.2):
    """Add a dark outline of radius r around the opaque parts of a."""
    m = dilate(a[..., 3], r)
    o = np.zeros_like(a)
    o[..., :3] = np.array(color[:3], np.float32) / 255.0
    o[..., 3] = m
    return over(o, a)

def drop_shadow(a, dx=2, dy=3, rad=2.5, strength=0.5, color=(0, 0, 0)):
    s = np.zeros_like(a)
    s[..., :3] = np.array(color, np.float32) / 255.0
    s[..., 3] = a[..., 3] * strength
    s = np.roll(np.roll(s, dy, 0), dx, 1)
    if dy > 0: s[:dy] = 0
    if dx > 0: s[:, :dx] = 0
    if dy < 0: s[dy:] = 0
    if dx < 0: s[:, dx:] = 0
    s = blur(s, rad)
    return over(s, a)

def radial(w, h, cx, cy, r, color=(1, 1, 1), power=1.0, inner=0.0):
    """Radial alpha falloff disc: alpha 1 at centre -> 0 at r."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt((xs + 0.5 - cx) ** 2 + (ys + 0.5 - cy) ** 2) / r
    t = np.clip((d - inner) / max(1e-6, 1 - inner), 0, 1)
    al = (1 - t) ** power
    al = al * al * (3 - 2 * al) if power == 1.0 else al
    out = np.zeros((h, w, 4), np.float32)
    out[..., :3] = color
    out[..., 3] = al
    return out

def ground_shadow(w, h, cx, cy, rx, ry, strength=0.45, rad=2.0):
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xs + 0.5 - cx) / rx) ** 2 + ((ys + 0.5 - cy) / ry) ** 2)
    al = np.clip(1.2 - d, 0, 1) ** 1.5 * strength
    out = np.zeros((h, w, 4), np.float32)
    out[..., :3] = (0.02, 0.02, 0.05)
    out[..., 3] = al
    return blur(out, rad)

def noise(w, h, seed, scale=1.0):
    rs = np.random.RandomState(seed)
    n = rs.rand(h, w).astype(np.float32)
    if scale > 1:
        small = rs.rand(max(1, int(h / scale)), max(1, int(w / scale))).astype(np.float32)
        im = Image.fromarray((small * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        n = np.asarray(im, np.float32) / 255.0
    return n

def save(key, a):
    to_pil(a).save(os.path.join(OUT, FILES[key]))
    WRITTEN[key] = a

# ---------------------------------------------------------------------------
# supersampled vector canvas
# ---------------------------------------------------------------------------

class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    # -- primitives (coordinates in final pixels) --
    def ell(self, cx, cy, rx, ry, fill, outline=None, width=0):
        self.d.ellipse([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S],
                       fill=fill, outline=outline, width=int(width * S))

    def circ(self, cx, cy, r, fill, outline=None, width=0):
        self.ell(cx, cy, r, r, fill, outline, width)

    def poly(self, pts, fill, outline=None, width=0):
        self.d.polygon([(x * S, y * S) for x, y in pts], fill=fill, outline=outline, width=int(width * S))

    def line(self, pts, fill, width=1):
        self.d.line([(x * S, y * S) for x, y in pts], fill=fill, width=max(1, int(round(width * S))), joint='curve')

    def rect(self, x0, y0, x1, y1, fill, outline=None, width=0):
        self.d.rectangle([x0 * S, y0 * S, x1 * S, y1 * S], fill=fill, outline=outline, width=int(width * S))

    def rrect(self, x0, y0, x1, y1, r, fill, outline=None, width=0):
        self.d.rounded_rectangle([x0 * S, y0 * S, x1 * S, y1 * S], radius=r * S, fill=fill,
                                 outline=outline, width=int(width * S))

    def arc(self, cx, cy, rx, ry, a0, a1, fill, width):
        self.d.arc([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S], a0, a1, fill=fill,
                   width=int(width * S))

    def pie(self, cx, cy, rx, ry, a0, a1, fill):
        self.d.pieslice([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S], a0, a1, fill=fill)

    def capsule(self, x0, y0, x1, y1, r, fill):
        self.line([(x0, y0), (x1, y1)], fill, r * 2)
        self.circ(x0, y0, r, fill)
        self.circ(x1, y1, r, fill)

    # -- shaded shapes (light from top-left) --
    def shaded_ell(self, cx, cy, rx, ry, base, shade=0.35, hi=0.35, rim=0.1):
        self.ell(cx, cy, rx, ry, darken(base, shade))
        self.ell(cx - rx * rim * 0.6, cy - ry * rim * 0.6, rx * (1 - rim), ry * (1 - rim), base)
        self.ell(cx - rx * 0.3, cy - ry * 0.3, rx * 0.45, ry * 0.45, lighten(base, hi))

    def shaded_circ(self, cx, cy, r, base, shade=0.35, hi=0.35, rim=0.1):
        self.shaded_ell(cx, cy, r, r, base, shade, hi, rim)

    def shaded_capsule(self, x0, y0, x1, y1, r, base, shade=0.3, hi=0.3):
        self.capsule(x0, y0, x1, y1, r, darken(base, shade))
        dx, dy = x1 - x0, y1 - y0
        L = math.hypot(dx, dy) or 1
        nx, ny = -dy / L, dx / L
        # shift towards top-left along normal
        sgn = 1 if (nx * -1 + ny * -1) > 0 else -1
        off = r * 0.22 * sgn
        self.capsule(x0 + nx * off, y0 + ny * off, x1 + nx * off, y1 + ny * off, r * 0.78, base)
        self.capsule(x0 + nx * off * 2.2, y0 + ny * off * 2.2, x1 + nx * off * 2.2, y1 + ny * off * 2.2,
                     r * 0.3, lighten(base, hi))

    def out(self):
        return down(self.im)


# ---------------------------------------------------------------------------
# manifest
# ---------------------------------------------------------------------------

def parse_manifest():
    src = open(CONFIG, encoding='utf-8').read()
    tex = {}
    for m in re.finditer(r"^\s*(\w+):\s*\{\s*file:\s*'([^']+)',\s*w:\s*([^,]+),\s*h:\s*([^,}]+)", src, re.M):
        key, f, w, h = m.groups()
        try:
            tex[key] = (f, int(eval(w.strip(), {'TILE': 48, 'TILESET_COLS': 8, 'TILESET_ROWS': 4})),
                        int(eval(h.strip(), {'TILE': 48, 'TILESET_COLS': 8, 'TILESET_ROWS': 4})))
        except Exception:
            pass
    return tex

MANIFEST = parse_manifest()
FILES = {k: v[0] for k, v in MANIFEST.items()}
WRITTEN = {}

MY_KEYS = [
    'player_shovel', 'player_handgun', 'player_shotgun', 'zombie', 'skeleton', 'brute',
    'slash', 'bullet', 'pellet', 'muzzle_flash',
    'pickup_handgun', 'pickup_shotgun', 'pickup_flashlight', 'pickup_health', 'pickup_ammo', 'pickup_shells',
    'p_soft', 'p_square', 'p_spark', 'p_chip', 'p_blood', 'p_bone', 'p_dirt', 'p_smoke', 'p_shell', 'blood_decal',
    'logo', 'ui_panel', 'ui_button', 'ui_button_hover', 'ui_slider_track', 'ui_slider_knob', 'ui_toggle',
    'ui_bar_bg', 'ui_bar_fill',
    'icon_shovel', 'icon_handgun', 'icon_shotgun', 'icon_flashlight', 'icon_heart', 'icon_skull', 'icon_sun',
    'icon_moon', 'joystick_base', 'joystick_thumb', 'crosshair',
]

def size(key):
    return MANIFEST[key][1], MANIFEST[key][2]


# ---------------------------------------------------------------------------
# characters
# ---------------------------------------------------------------------------

SKIN = rgb('#e9b48a')
JACKET = rgb('#b8552e')      # rust
JACKET_TRIM = rgb('#7a3a20')
BEANIE = rgb('#5b7cb4')
BEANIE_BAND = rgb('#3a5080')
PACK = rgb('#6b6a3a')
WOOD = rgb('#9a6a3a')
STEEL = rgb('#9aa4b0')
GUN = rgb('#4a4f5a')
GRIP = rgb('#6b4a2c')

def draw_hand(c, x, y, r=3.4):
    c.shaded_circ(x, y, r, SKIN, shade=0.3, hi=0.3)

def draw_weapon(c, kind, cx, cy):
    """Weapon drawn at full size on the canvas (facing right). Returns hand positions."""
    if kind == 'shovel':
        # wooden handle with a D-grip at the back, steel blade out front
        c.shaded_capsule(cx + 2, cy, cx + 21, cy, 2.0, WOOD)
        c.rrect(cx - 1, cy - 3.5, cx + 4, cy + 3.5, 1.5, darken(WOOD, 0.25))   # grip
        # blade: pointed spade
        bx = cx + 20
        c.poly([(bx, cy - 6.5), (bx + 7, cy - 6.5), (bx + 13, cy - 2), (bx + 13, cy + 2),
                (bx + 7, cy + 6.5), (bx, cy + 6.5)], darken(STEEL, 0.3))
        c.poly([(bx + 1, cy - 5), (bx + 7, cy - 5), (bx + 11.5, cy - 1.5), (bx + 11.5, cy + 0.5),
                (bx + 6, cy + 5), (bx + 1, cy + 5)], STEEL)
        c.poly([(bx + 1.5, cy - 4.5), (bx + 6, cy - 4.5), (bx + 9, cy - 2)], lighten(STEEL, 0.45))
        c.line([(bx - 1, cy), (bx + 7, cy)], darken(STEEL, 0.45), 1.2)        # socket ridge
        return [(cx + 11, cy - 0.5), (cx + 19, cy + 0.5)]
    if kind == 'handgun':
        gx = cx + 16
        c.rrect(gx, cy - 2.6, gx + 15, cy + 2.6, 1.2, darken(GUN, 0.35))      # slide shadow
        c.rrect(gx, cy - 2.6, gx + 15, cy + 1.6, 1.2, GUN)                    # slide
        c.rrect(gx + 1, cy - 2.0, gx + 13, cy - 0.6, 0.6, lighten(GUN, 0.35)) # top highlight
        c.rect(gx + 13.5, cy - 1.4, gx + 16, cy + 0.6, darken(GUN, 0.5))      # muzzle
        c.rrect(gx - 5, cy - 2.2, gx + 1, cy + 2.2, 1, GRIP)                  # grip (under hands)
        return [(gx - 1.5, cy - 3.0), (gx - 1.5, cy + 3.0)]
    if kind == 'shotgun':
        y = cy - 1
        c.shaded_capsule(cx - 10, y, cx + 6, y, 3.2, GRIP)                    # stock
        c.rrect(cx + 4, y - 3.4, cx + 14, y + 3.4, 1.5, darken(GUN, 0.3))     # receiver
        c.rrect(cx + 5, y - 2.4, cx + 13, y - 0.6, 0.7, lighten(GUN, 0.25))
        c.shaded_capsule(cx + 12, y - 1.3, cx + 33, y - 1.3, 1.5, GUN)        # twin barrels
        c.shaded_capsule(cx + 12, y + 1.4, cx + 33, y + 1.4, 1.5, GUN)
        c.rrect(cx + 14, y + 0.4, cx + 25, y + 4.2, 1.5, WOOD)                # forestock
        c.rect(cx + 32, y - 3, cx + 34, y + 3, darken(GUN, 0.5))              # muzzle
        return [(cx + 13, y + 3.5), (cx + 24, y + 3.5)]
    return []

def draw_player(kind):
    w, h = size('player_' + kind)
    cx, cy = w / 2, h / 2
    c = Canvas(w, h)
    bx, by = cx - 4, cy          # body centre slightly behind frame centre
    # backpack (behind, i.e. left)
    c.rrect(bx - 20, by - 11, bx - 8, by + 11, 4, darken(PACK, 0.4))
    c.rrect(bx - 19.5, by - 10, bx - 9, by + 9.5, 3.5, PACK)
    c.rrect(bx - 18, by - 8, bx - 13, by + 6, 2.5, lighten(PACK, 0.25))
    c.line([(bx - 14, by - 11), (bx - 14, by + 11)], darken(PACK, 0.5), 1.0)
    # torso / shoulders
    c.shaded_ell(bx, by, 12, 17, JACKET, shade=0.4, hi=0.3, rim=0.12)
    c.line([(bx - 6, by - 14), (bx + 4, by - 15.5)], JACKET_TRIM, 1.2)       # shoulder seams
    c.line([(bx - 6, by + 14), (bx + 4, by + 15.5)], JACKET_TRIM, 1.2)
    c.line([(bx - 11, by - 4), (bx - 11, by + 4)], darken(JACKET, 0.5), 1.0)   # pack strap
    # weapon first (arms over it), then arms + hands
    hands = draw_weapon(c, kind, cx, cy)
    shoulders = [(bx + 2, by - 13.5), (bx + 2, by + 13.5)]
    for (sx, sy), (hx, hy) in zip(shoulders, hands):
        # elbow bend: arm goes forward then slightly inwards
        ex, ey = sx + (hx - sx) * 0.5, sy + (hy - sy) * 0.35
        SLEEVE = darken(JACKET, 0.14)
        c.shaded_capsule(sx, sy, ex, ey, 4.2, SLEEVE, shade=0.35, hi=0.3)
        c.shaded_capsule(ex, ey, hx, hy, 3.8, SLEEVE, shade=0.35, hi=0.3)
        c.circ(hx - (hx - ex) * 0.12, hy - (hy - ey) * 0.12, 3.6, darken(JACKET, 0.2))  # cuff
        draw_hand(c, hx, hy, 3.3)
    # head with wool beanie (top-down) - head sits forward of body centre
    hx, hy = bx + 5, by
    c.shaded_circ(hx, hy, 8.4, SKIN, shade=0.4, hi=0.3)   # head (face shows at the front edge)
    c.shaded_circ(hx - 1.6, hy, 7.6, BEANIE, shade=0.4, hi=0.4, rim=0.14)
    c.arc(hx - 1.6, hy, 6.9, 6.9, 0, 360, BEANIE_BAND, 1.6)          # folded band
    c.arc(hx - 1.6, hy, 4.0, 4.0, 200, 340, alpha(lighten(BEANIE, 0.3), 120), 1.2)   # crown fold
    c.shaded_circ(hx - 2.4, hy - 0.4, 2.4, lighten(BEANIE, 0.35), shade=0.3, hi=0.5)   # pom pom
    c.ell(hx + 7.2, hy, 1.4, 1.1, darken(SKIN, 0.25))                 # nose at the front
    a = c.out()
    a = outline(a, OUTLINE, 1.2)
    a = over(ground_shadow(w, h, cx - 2, cy + 3, 18, 20, 0.5, 2.0), a)
    return a


ZSKIN = rgb('#9cc08a')
ZSKIN_D = rgb('#627f55')
ZCLOTH = rgb('#56506a')
ZCLOTH2 = rgb('#6e4a44')
ZHAIR = rgb('#2b2b2b')

def draw_zombie_frame(c, cx, cy, f):
    bx, by = cx - 3, cy
    # feet (trailing, visible behind/beside the torso)
    fo = 3 if f == 0 else -3
    c.shaded_ell(bx - 9 + fo, by - 7, 4.5, 3, darken(ZCLOTH, 0.3))
    c.shaded_ell(bx - 9 - fo, by + 7, 4.5, 3, darken(ZCLOTH, 0.3))
    # torso in torn jacket, with skin showing through tears
    c.shaded_ell(bx, by, 10.5, 14.5, ZCLOTH, shade=0.45, hi=0.3, rim=0.12)
    c.poly([(bx - 8, by - 2), (bx - 3, by + 1), (bx - 6, by + 5), (bx - 10, by + 3)], ZSKIN_D)   # tear
    c.poly([(bx + 2, by + 6), (bx + 7, by + 4), (bx + 8, by + 9), (bx + 3, by + 11)], ZCLOTH2)   # patch
    c.line([(bx - 4, by - 14), (bx + 1, by - 9), (bx - 2, by - 3)], darken(ZCLOTH, 0.5), 1.1)     # rips
    # arms stretched forward (frame 1 symmetric reach, frame 2 staggered)
    reach = [(cx + 21, cy - 6), (cx + 21, cy + 6)] if f == 0 else [(cx + 23, cy - 5), (cx + 16, cy + 8)]
    sh = [(bx + 3, by - 11.5), (bx + 3, by + 11.5)]
    for (sx, sy), (hx, hy) in zip(sh, reach):
        # sleeve then bare forearm
        mx, my = sx + (hx - sx) * 0.45, sy + (hy - sy) * 0.45
        c.shaded_capsule(sx, sy, mx, my, 3.9, ZCLOTH, shade=0.4, hi=0.25)
        c.shaded_capsule(mx, my, hx, hy, 3.2, ZSKIN, shade=0.35, hi=0.3)
        # clawed hand
        c.shaded_circ(hx, hy, 3.2, ZSKIN, shade=0.35, hi=0.3)
        for k in (-1, 0, 1):
            c.line([(hx + 1, hy + k * 1.6), (hx + 4.2, hy + k * 2.4)], darken(ZSKIN, 0.55), 1.0)
    # head, lolling to one side
    hx, hy = bx + 7, by + (-2.5 if f == 0 else 2.0)
    c.shaded_circ(hx, hy, 8.2, ZSKIN, shade=0.45, hi=0.35, rim=0.12)
    c.pie(hx - 1.0, hy, 7.6, 7.6, 150, 250, alpha(ZHAIR, 210))                  # patchy hair at the back
    c.ell(hx - 3.5, hy + 3.5, 2.2, 1.6, alpha(ZHAIR, 170))
    c.ell(hx - 1.0, hy - 4.5, 1.8, 1.3, alpha(ZHAIR, 150))
    # eyes at the front edge (dim glowing)
    for k in (-1, 1):
        c.ell(hx + 5.0, hy + k * 2.6, 1.3, 1.0, rgb('#dfe85a'))
    c.line([(hx + 6.5, hy - 1.2), (hx + 6.8, hy + 1.2)], darken(ZSKIN_D, 0.4), 0.9)   # mouth
    c.ell(hx - 1, hy + 4.5, 2.0, 1.5, alpha(darken(ZCLOTH2, 0.2), 200))               # wound

def draw_zombie():
    w, h = size('zombie')
    fw = 64
    out = blank(w, h)
    for f in range(2):
        c = Canvas(fw, fw)
        draw_zombie_frame(c, fw / 2, fw / 2, f)
        a = outline(c.out(), OUTLINE, 1.2)
        a = over(ground_shadow(fw, fw, fw / 2 - 2, fw / 2 + 3, 16, 17, 0.5, 2.0), a)
        out[:, f * fw:(f + 1) * fw] = a
    return out


BONE = rgb('#ece6d6')
BONE_D = rgb('#a89e88')
SOCKET = rgb('#1a1418')

def draw_skeleton_frame(c, cx, cy, f):
    bx, by = cx - 3, cy
    # feet / lower leg bones trailing
    fo = 3 if f == 0 else -3
    c.shaded_capsule(bx - 6 + fo, by - 6, bx - 11 + fo, by - 7, 1.6, BONE_D)
    c.shaded_capsule(bx - 6 - fo, by + 6, bx - 11 - fo, by + 7, 1.6, BONE_D)
    # pelvis
    c.shaded_ell(bx - 7, by, 4.5, 7.5, BONE_D, shade=0.4, hi=0.3)
    # ribcage: dark cavity with rib arcs and a spine
    c.ell(bx + 1, by, 9.5, 13.0, alpha(rgb('#262028'), 235))
    c.ell(bx + 1, by, 9.5, 13.0, None, outline=BONE_D, width=1.4)    # cage silhouette
    c.capsule(bx - 10, by, bx + 10, by, 1.5, BONE_D)                 # spine
    for i in range(4):
        x = bx - 6.5 + i * 4.6
        half = 12.0 - abs(i - 1.6) * 1.8
        c.arc(x - 3.5, by, 4.5, half, -90, 90, BONE, 2.0)             # rib pair (curves forward)
    c.capsule(bx - 10, by, bx + 10, by, 1.0, lighten(BONE, 0.3))     # spine highlight
    # collarbones / shoulders
    c.shaded_capsule(bx + 2, by - 11, bx + 6, by - 4, 1.8, BONE)
    c.shaded_capsule(bx + 2, by + 11, bx + 6, by + 4, 1.8, BONE)
    # arms: thin bones with elbow joints, hands as bony claws
    reach = [(cx + 22, cy - 7), (cx + 22, cy + 7)] if f == 0 else [(cx + 24, cy - 4), (cx + 15, cy + 9)]
    sh = [(bx + 3, by - 11.5), (bx + 3, by + 11.5)]
    for (sx, sy), (hx, hy) in zip(sh, reach):
        ex, ey = sx + (hx - sx) * 0.48, sy + (hy - sy) * 0.3
        c.shaded_capsule(sx, sy, ex, ey, 2.2, BONE, shade=0.35, hi=0.3)
        c.shaded_capsule(ex, ey, hx, hy, 1.9, BONE, shade=0.35, hi=0.3)
        c.shaded_circ(ex, ey, 2.6, BONE, shade=0.4, hi=0.3)
        c.shaded_circ(hx, hy, 2.3, BONE, shade=0.4, hi=0.3)
        for k in (-1, 0, 1):
            c.line([(hx + 1, hy + k * 1.5), (hx + 4.5, hy + k * 2.6)], BONE, 1.1)
    # skull: top of cranium with dark sockets at the front edge
    hx, hy = bx + 8, by + (0 if f == 0 else -1.5)
    c.shaded_circ(hx, hy, 8.0, BONE, shade=0.42, hi=0.45, rim=0.14)
    c.poly([(hx + 3, hy - 4.5), (hx + 8.5, hy - 3), (hx + 8.5, hy + 3), (hx + 3, hy + 4.5)], darken(BONE, 0.2))  # brow/face
    for k in (-1, 1):
        c.ell(hx + 5.0, hy + k * 3.1, 2.4, 1.9, SOCKET)
    c.poly([(hx + 7.0, hy - 0.7), (hx + 8.4, hy), (hx + 7.0, hy + 0.7)], SOCKET)   # nasal
    c.line([(hx + 1, hy - 5.5), (hx - 3, hy - 1)], alpha(darken(BONE, 0.35), 200), 0.8)   # crack

def draw_skeleton():
    w, h = size('skeleton')
    fw = 64
    out = blank(w, h)
    for f in range(2):
        c = Canvas(fw, fw)
        draw_skeleton_frame(c, fw / 2, fw / 2, f)
        a = outline(c.out(), OUTLINE, 1.2)
        a = over(ground_shadow(fw, fw, fw / 2 - 2, fw / 2 + 3, 15, 16, 0.45, 2.0), a)
        out[:, f * fw:(f + 1) * fw] = a
    return out


BSKIN = rgb('#6f7a5e')
BSKIN_D = rgb('#4a5440')
BPANTS = rgb('#33303a')

def draw_brute_frame(c, cx, cy, f):
    bx, by = cx - 5, cy
    fo = 4 if f == 0 else -4
    c.shaded_ell(bx - 13, by, 9, 16, BPANTS, shade=0.3, hi=0.2)                # trousers / hips behind
    c.shaded_ell(bx - 17 + fo, by - 9, 6.5, 4.5, darken(BPANTS, 0.2))
    c.shaded_ell(bx - 17 - fo, by + 9, 6.5, 4.5, darken(BPANTS, 0.2))
    # massive hunched torso: wide shoulders, hump at the back
    c.shaded_ell(bx, by, 17, 24, BSKIN, shade=0.45, hi=0.3, rim=0.12)
    c.shaded_ell(bx - 5, by, 10, 14, lighten(BSKIN, 0.06), shade=0.25, hi=0.3, rim=0.1)    # hump
    c.line([(bx - 13, by), (bx + 8, by)], alpha(BSKIN_D, 170), 2.2)              # spine groove
    c.line([(bx - 4, by - 20), (bx + 2, by - 8)], alpha(BSKIN_D, 200), 1.4)    # scars
    c.line([(bx - 2, by + 6), (bx + 5, by + 16)], alpha(BSKIN_D, 200), 1.4)
    c.line([(bx + 1, by + 9), (bx + 2, by + 13)], alpha(BSKIN_D, 200), 1.0)
    # ragged trousers waistband at the rear
    c.arc(bx - 1, by, 17.0, 23.5, 140, 220, alpha(BPANTS, 230), 4.0)          # belt/waistband at the rear
    # arms: huge, forward, fists
    reach = [(cx + 30, cy - 10), (cx + 30, cy + 10)] if f == 0 else [(cx + 33, cy - 7), (cx + 24, cy + 13)]
    sh = [(bx + 4, by - 19), (bx + 4, by + 19)]
    for (sx, sy), (hx, hy) in zip(sh, reach):
        ex, ey = sx + (hx - sx) * 0.5, sy + (hy - sy) * 0.35
        c.shaded_capsule(sx, sy, ex, ey, 6.4, BSKIN, shade=0.4, hi=0.25)
        c.shaded_capsule(ex, ey, hx, hy, 5.6, BSKIN, shade=0.4, hi=0.25)
        c.shaded_circ(hx, hy, 6.0, BSKIN, shade=0.45, hi=0.3)
        for k in (-1.2, 0, 1.2):
            c.line([(hx + 2, hy + k * 2.4), (hx + 5.5, hy + k * 3.0)], BSKIN_D, 1.4)
    # bald head, set low and forward
    hx, hy = bx + 12, by + (1.5 if f == 0 else -1.5)
    c.shaded_circ(hx, hy, 11.0, lighten(BSKIN, 0.1), shade=0.5, hi=0.5, rim=0.14)
    c.line([(hx - 4, hy - 5), (hx + 2, hy - 7)], alpha(BSKIN_D, 180), 1.2)     # scalp stitches
    for k in (-1, 1):
        c.ell(hx + 7.6, hy + k * 3.8, 1.7, 1.4, rgb('#e8d060'))
    c.line([(hx + 9.6, hy - 2.0), (hx + 9.9, hy + 2.0)], darken(BSKIN_D, 0.5), 1.2)

def draw_brute():
    w, h = size('brute')
    fw = 88
    out = blank(w, h)
    for f in range(2):
        c = Canvas(fw, fw)
        draw_brute_frame(c, fw / 2, fw / 2, f)
        a = outline(c.out(), OUTLINE, 1.4)
        a = over(ground_shadow(fw, fw, fw / 2 - 3, fw / 2 + 4, 24, 26, 0.55, 2.5), a)
        out[:, f * fw:(f + 1) * fw] = a
    return out


# ---------------------------------------------------------------------------
# weapon FX
# ---------------------------------------------------------------------------

def draw_slash():
    w, h = size('slash')
    cx, cy = w / 2, h / 2
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    dx, dy = xs + 0.5 - cx, ys + 0.5 - cy
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.degrees(np.arctan2(dy, dx))         # 0 = +x
    half = 60.0
    r_out = 58.0
    # inner radius shrinks towards the tips, so the arc is thickest at the leading (right) edge
    tnorm = np.clip(np.abs(ang) / half, 0, 1)
    r_in = r_out - (26.0 * (1 - tnorm) ** 0.8 + 3.0)
    inside = (np.abs(ang) <= half) & (r <= r_out) & (r >= r_in)
    # alpha: strong at the outer edge, fading inward; fading toward the tips
    band = np.clip((r - r_in) / np.maximum(r_out - r_in, 1e-3), 0, 1)
    edge_fade = np.clip((r_out - r) / 2.5, 0, 1) * np.clip((r - r_in) / 3.0, 0, 1)
    al = inside * (band ** 1.2 * 0.8 + 0.2) * (1 - tnorm ** 2.6) * edge_fade
    # streaks: a few darker/lighter bands along the arc
    streak = 0.85 + 0.15 * np.sin(band * 9.0 + tnorm * 4.0)
    al = np.clip(al * streak, 0, 1)
    col = np.zeros((h, w, 3), np.float32)
    pale = np.array([1.0, 0.95, 0.70])
    col[:] = pale + (np.array([1.0, 1.0, 1.0]) - pale) * band[..., None]
    a = np.zeros((h, w, 4), np.float32)
    a[..., :3] = col
    a[..., 3] = al
    a = blur(a, 0.5)
    # soft outer glow
    g = np.zeros_like(a); g[..., :3] = (1.0, 0.9, 0.55); g[..., 3] = inside * 0.35 * (1 - tnorm ** 2)
    g = blur(g, 3)
    return over(g, a)

def tracer(w, h):
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    cy = h / 2
    x = (xs + 0.5) / w
    # capsule shape, pointed to the right
    ry = (h / 2 - 0.4) * np.clip(1.0 - np.clip((x - 0.8) / 0.2, 0, 1) ** 1.3, 0.15, 1) * np.clip(x / 0.25 + 0.35, 0, 1)
    al = np.clip((ry - np.abs(ys + 0.5 - cy)) / 0.9 + 0.5, 0, 1)
    al *= np.clip(x * 5 + 0.1, 0, 1)   # tail fades out
    col = np.zeros((h, w, 3), np.float32)
    orange = np.array([1.0, 0.55, 0.15]); yellow = np.array([1.0, 0.95, 0.6]); white = np.array([1, 1, 1])
    t = np.clip((x - 0.35) / 0.45, 0, 1)[..., None]
    col[:] = orange * (1 - t) + yellow * t
    tw = np.clip((x - 0.7) / 0.3, 0, 1)[..., None]
    col = col * (1 - tw) + white * tw
    a = np.zeros((h, w, 4), np.float32)
    a[..., :3] = col; a[..., 3] = al
    return a

def draw_muzzle_flash():
    w, h = size('muzzle_flash')
    cx, cy = 9.0, h / 2
    c = Canvas(w, h)
    rs = np.random.RandomState(7)
    # outer yellow-orange rays
    pts = []
    n = 16
    for i in range(n):
        a = -math.pi * 0.62 + i * (math.pi * 1.24) / (n - 1)
        L = 36.0 if i % 2 == 0 else 15.0
        L *= 0.85 + 0.3 * rs.rand()
        if i == n // 2 or i == n // 2 - 1: L = 38
        pts.append((cx + math.cos(a) * L, cy + math.sin(a) * L))
    c.poly(pts, alpha(rgb('#ffb030'), 230))
    pts2 = [(cx + (x - cx) * 0.62, cy + (y - cy) * 0.62) for x, y in pts]
    c.poly(pts2, rgb('#ffe070'))
    pts3 = [(cx + (x - cx) * 0.36, cy + (y - cy) * 0.36) for x, y in pts]
    c.poly(pts3, rgb('#fffbe0'))
    c.ell(cx + 6, cy, 8, 6, WHITE)
    a = c.out()
    g = radial(w, h, cx + 10, cy, 24, (1.0, 0.75, 0.3), 1.0)
    g[..., 3] *= 0.55
    return over(g, a)


# ---------------------------------------------------------------------------
# pickups
# ---------------------------------------------------------------------------

def halo(w, h, color=(1.0, 0.9, 0.6), strength=0.55, r=None):
    r = r or min(w, h) * 0.5
    g = radial(w, h, w / 2, h / 2, r, color, 1.0)
    g[..., 3] *= strength
    return g

def pickup_handgun():
    w, h = size('pickup_handgun')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2 - 2
    # slide
    c.rrect(cx - 13, cy - 5, cx + 13, cy + 1, 1.5, darken(GUN, 0.3))
    c.rrect(cx - 13, cy - 5, cx + 13, cy - 0.5, 1.5, GUN)
    c.rrect(cx - 11, cy - 4, cx + 11, cy - 2.5, 0.6, lighten(GUN, 0.4))
    c.rect(cx + 11, cy - 3.5, cx + 14, cy - 1, darken(GUN, 0.5))        # muzzle
    # frame + trigger guard
    c.rrect(cx - 6, cy, cx + 10, cy + 4, 1, darken(GUN, 0.15))
    c.arc(cx + 2, cy + 4, 4, 4, 0, 180, darken(GUN, 0.15), 1.5)
    c.line([(cx + 2, cy + 3), (cx + 2.5, cy + 6.5)], darken(GUN, 0.4), 1.2)   # trigger
    # grip, angled back-down
    c.poly([(cx - 9, cy + 1), (cx - 3, cy + 1), (cx - 6, cy + 13), (cx - 12, cy + 12)], darken(GRIP, 0.3))
    c.poly([(cx - 8.5, cy + 2), (cx - 4, cy + 2), (cx - 6.5, cy + 11.5), (cx - 11, cy + 11)], GRIP)
    for i in range(3):
        c.line([(cx - 8 - i * 0.8, cy + 4 + i * 2.5), (cx - 4.5 - i * 0.8, cy + 4 + i * 2.5)], alpha(darken(GRIP, 0.4), 160), 0.7)
    c.rect(cx - 2, cy - 6.5, cx, cy - 5, lighten(GUN, 0.2))               # rear sight
    a = outline(c.out(), OUTLINE, 1.0)
    a = drop_shadow(a, 1, 2, 1.5, 0.5)
    return over(halo(w, h), a)

def pickup_shotgun():
    w, h = size('pickup_shotgun')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    # stock
    c.poly([(cx - 23, cy - 1), (cx - 10, cy - 2.5), (cx - 10, cy + 2.5), (cx - 21, cy + 6), (cx - 23, cy + 4)], darken(GRIP, 0.35))
    c.poly([(cx - 22, cy - 0.3), (cx - 10.5, cy - 1.7), (cx - 10.5, cy + 1.7), (cx - 20.5, cy + 5), (cx - 22, cy + 3.5)], GRIP)
    c.line([(cx - 21, cy + 0.5), (cx - 12, cy - 0.5)], lighten(GRIP, 0.3), 0.8)
    # receiver
    c.rrect(cx - 11, cy - 3.5, cx - 1, cy + 3.5, 1.5, darken(GUN, 0.3))
    c.rrect(cx - 10.5, cy - 3, cx - 1.5, cy - 0.5, 0.8, lighten(GUN, 0.25))
    c.arc(cx - 5, cy + 4, 3.5, 3.5, 0, 180, darken(GUN, 0.2), 1.4)       # trigger guard
    # barrels
    c.shaded_capsule(cx - 2, cy - 1.8, cx + 23, cy - 1.8, 1.6, GUN)
    c.shaded_capsule(cx - 2, cy + 1.6, cx + 23, cy + 1.6, 1.6, GUN)
    c.rect(cx + 22, cy - 3.6, cx + 24, cy + 3.4, darken(GUN, 0.5))
    # forestock
    c.rrect(cx + 0, cy + 1.5, cx + 12, cy + 5, 1.5, darken(WOOD, 0.3))
    c.rrect(cx + 0.5, cy + 2, cx + 11.5, cy + 4, 1.0, WOOD)
    c.rect(cx + 20, cy - 4.5, cx + 21.5, cy - 3, lighten(GUN, 0.3))       # bead sight
    a = outline(c.out(), OUTLINE, 1.0)
    a = drop_shadow(a, 1, 2, 1.5, 0.5)
    return over(halo(w, h, r=26), a)

def pickup_flashlight():
    w, h = size('pickup_flashlight')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    YEL = rgb('#f0c020'); BLK = rgb('#2a2a30')
    # body (yellow with black grip rings), head wider at right
    c.shaded_capsule(cx - 14, cy, cx + 4, cy, 4.2, YEL, shade=0.35, hi=0.4)
    for x in (cx - 11, cx - 6, cx - 1):
        c.rect(x, cy - 4.3, x + 2.2, cy + 4.3, BLK)
    c.rrect(cx - 15.5, cy - 3.2, cx - 13, cy + 3.2, 1, BLK)              # tail cap
    c.poly([(cx + 3, cy - 4.2), (cx + 10, cy - 6.5), (cx + 10, cy + 6.5), (cx + 3, cy + 4.2)], BLK)   # head
    c.poly([(cx + 4, cy - 3.6), (cx + 8.5, cy - 5.2), (cx + 8.5, cy - 3.5), (cx + 4, cy - 2.5)], lighten(BLK, 0.35))
    c.rect(cx + 10, cy - 6.5, cx + 13, cy + 6.5, rgb('#fff6c0'))         # lens
    c.rect(cx + 11, cy - 4.5, cx + 13, cy + 4.5, WHITE)
    c.rrect(cx - 4, cy - 5.6, cx - 1, cy - 3.6, 0.8, rgb('#d04030'))    # switch
    a = outline(c.out(), OUTLINE, 1.0)
    a = drop_shadow(a, 1, 2, 1.5, 0.5)
    # beam glow from the lens
    beam = radial(w, h, cx + 15, cy, 11, (1.0, 0.97, 0.8), 1.0)
    beam[..., 3] *= 0.9
    base = over(halo(w, h, (1.0, 0.95, 0.7), 0.6), beam)
    return over(base, a)

def pickup_health():
    w, h = size('pickup_health')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    BOX = rgb('#f2f0ea')
    c.rrect(cx - 11, cy - 9, cx + 11, cy + 9, 2.5, darken(BOX, 0.4))
    c.rrect(cx - 11, cy - 9, cx + 10, cy + 8, 2.5, BOX)
    c.rrect(cx - 10, cy - 8, cx + 4, cy - 4, 1.5, lighten(BOX, 0.6))
    c.rect(cx - 11, cy - 3.2, cx + 11, cy - 1.8, darken(BOX, 0.25))      # lid seam
    c.rrect(cx - 3, cy - 11, cx + 3, cy - 8, 1, rgb('#8a8a90'))         # handle
    RED = rgb('#d8302a')
    c.rect(cx - 1.8, cy - 6.5, cx + 1.8, cy + 6.5, RED)
    c.rect(cx - 6.5, cy - 1.8, cx + 6.5, cy + 1.8, RED)
    c.rect(cx - 1.2, cy - 6, cx - 0.2, cy + 6, lighten(RED, 0.35))
    a = outline(c.out(), OUTLINE, 1.0)
    a = drop_shadow(a, 1, 2, 1.5, 0.5)
    return over(halo(w, h, (1.0, 0.75, 0.7), 0.55), a)

def pickup_ammo():
    w, h = size('pickup_ammo')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    BOX = rgb('#4a6a3c'); BRASS = rgb('#d9a850')
    # open box: back wall, rounds standing inside, front wall
    c.rrect(cx - 11, cy - 7, cx + 11, cy + 9, 2, darken(BOX, 0.4))
    c.rrect(cx - 10, cy - 6.5, cx + 10, cy + 8, 1.5, BOX)
    c.rect(cx - 9, cy - 5, cx + 9, cy + 2, darken(BOX, 0.55))            # cavity
    for i in range(6):
        x = cx - 7.5 + i * 3
        c.shaded_capsule(x, cy - 3.5, x, cy + 1, 1.15, BRASS, shade=0.3, hi=0.45)
        c.circ(x, cy - 3.8, 1.0, rgb('#b06a3a'))                          # bullet tip
    c.rrect(cx - 10, cy + 3, cx + 10, cy + 8, 1.2, lighten(BOX, 0.1))    # front wall
    c.rrect(cx - 7, cy + 4.2, cx + 7, cy + 6.8, 0.8, PARCH)              # label
    c.line([(cx - 5.5, cy + 5.5), (cx + 5.5, cy + 5.5)], darken(BOX, 0.5), 0.8)
    a = outline(c.out(), OUTLINE, 1.0)
    a = drop_shadow(a, 1, 2, 1.5, 0.5)
    return over(halo(w, h, (1.0, 0.9, 0.6), 0.55), a)

def pickup_shells():
    w, h = size('pickup_shells')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    BOX = rgb('#8a3a2a'); SHELL = rgb('#d83a30'); BRASS = rgb('#d9a850')
    c.rrect(cx - 11, cy - 7, cx + 11, cy + 9, 2, darken(BOX, 0.4))
    c.rrect(cx - 10, cy - 6.5, cx + 10, cy + 8, 1.5, BOX)
    c.rect(cx - 9, cy - 5, cx + 9, cy + 2, darken(BOX, 0.6))
    for i in range(4):
        x = cx - 6 + i * 4
        c.shaded_capsule(x, cy - 3.5, x, cy + 1.5, 1.6, SHELL, shade=0.3, hi=0.4)
        c.rect(x - 1.7, cy - 0.5, x + 1.7, cy + 1.8, BRASS)               # brass base
    c.rrect(cx - 10, cy + 3, cx + 10, cy + 8, 1.2, lighten(BOX, 0.1))
    c.rrect(cx - 7, cy + 4.2, cx + 7, cy + 6.8, 0.8, PARCH)
    c.line([(cx - 5.5, cy + 5.5), (cx + 5.5, cy + 5.5)], darken(BOX, 0.5), 0.8)
    a = outline(c.out(), OUTLINE, 1.0)
    a = drop_shadow(a, 1, 2, 1.5, 0.5)
    return over(halo(w, h, (1.0, 0.8, 0.6), 0.55), a)


# ---------------------------------------------------------------------------
# particles
# ---------------------------------------------------------------------------

def p_soft():
    w, h = size('p_soft')
    return radial(w, h, w / 2, h / 2, w / 2, (1, 1, 1), 1.0)

def p_square():
    w, h = size('p_square')
    a = blank(w, h); a[:] = 1.0
    return a

def p_spark():
    w, h = size('p_spark')
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    x = (xs + 0.5) / w
    ry = (h / 2) * (1 - (2 * x - 1) ** 2) ** 0.5
    al = np.clip((ry - np.abs(ys + 0.5 - h / 2)) + 0.5, 0, 1)
    a = blank(w, h); a[..., :3] = 1.0; a[..., 3] = al
    return a

def p_chip():
    w, h = size('p_chip')
    c = Canvas(w, h)
    c.poly([(1, 4), (4, 1), (9, 1.5), (11.5, 4.5), (8, 7), (3, 6.5)], darken(WOOD, 0.35))
    c.poly([(2, 4), (4.5, 2), (8.5, 2.5), (10.5, 4.5), (7.5, 6), (3.5, 5.5)], WOOD)
    c.line([(3, 3.5), (8, 3)], lighten(WOOD, 0.4), 0.8)
    return c.out()

def p_blood():
    w, h = size('p_blood')
    c = Canvas(w, h)
    RED = rgb('#8c1418')
    c.circ(6, 6.5, 4.6, RED)
    c.circ(3.2, 3.6, 1.8, RED)
    c.circ(9.5, 4.0, 1.4, RED)
    c.circ(5.0, 10.0, 1.0, RED)
    c.circ(5, 5.5, 1.6, lighten(RED, 0.25))
    return c.out()

def p_bone():
    w, h = size('p_bone')
    c = Canvas(w, h)
    c.capsule(3.5, 3, 10.5, 3, 1.1, BONE_D)
    for x in (3.0, 11.0):
        c.circ(x, 2.0, 1.5, BONE); c.circ(x, 4.0, 1.5, BONE)
    c.capsule(3.5, 2.6, 10.5, 2.6, 0.8, BONE)
    return c.out()

def p_dirt():
    w, h = size('p_dirt')
    c = Canvas(w, h)
    D = rgb('#5a3f28')
    c.poly([(1.5, 5), (3, 2), (6.5, 1.2), (9, 4), (8, 8), (4, 9)], darken(D, 0.35))
    c.poly([(2.5, 5), (3.5, 3), (6.2, 2.2), (8, 4.3), (7, 7), (4.2, 7.6)], D)
    c.circ(4.5, 4, 1.2, lighten(D, 0.3))
    return c.out()

def p_smoke():
    w, h = size('p_smoke')
    n = noise(w, h, 11, 6.0)
    base = radial(w, h, w / 2, h / 2, w / 2 - 1, (0.85, 0.85, 0.88), 1.0)
    # irregular edge: modulate the falloff with low frequency noise
    base[..., 3] = np.clip(base[..., 3] * (0.75 + 0.5 * n) * 1.2, 0, 1) * np.clip(base[..., 3] * 3, 0, 1)
    base[..., :3] = 0.78 + 0.2 * n[..., None]
    return blur(base, 1.5)

def p_shell():
    w, h = size('p_shell')
    c = Canvas(w, h)
    BR = rgb('#d9a850')
    c.rrect(0.5, 0.6, 7.5, 3.4, 0.8, darken(BR, 0.3))
    c.rrect(0.8, 0.8, 7.0, 2.4, 0.6, BR)
    c.rect(0.5, 0.6, 1.8, 3.4, darken(BR, 0.15))
    c.line([(2, 1.3), (6.5, 1.3)], lighten(BR, 0.5), 0.6)
    return c.out()

def blood_decal():
    w, h = size('blood_decal')
    c = Canvas(w, h)
    rs = np.random.RandomState(3)
    RED = rgb('#6e0f14')
    cx, cy = w / 2, h / 2
    # main irregular pool: overlapping blobs
    for i in range(14):
        ang = rs.rand() * math.tau
        d = rs.rand() ** 1.6 * 11
        r = 4.5 + rs.rand() * 7
        c.circ(cx + math.cos(ang) * d, cy + math.sin(ang) * d, r, alpha(RED, 235))
    # satellite droplets and streaks
    for i in range(22):
        ang = rs.rand() * math.tau
        d = 13 + rs.rand() * 16
        r = 0.8 + rs.rand() * 2.4
        x, y = cx + math.cos(ang) * d, cy + math.sin(ang) * d
        c.circ(x, y, r, alpha(RED, 220))
        if rs.rand() < 0.5:
            c.capsule(x, y, x + math.cos(ang) * (2 + rs.rand() * 6), y + math.sin(ang) * (2 + rs.rand() * 6), r * 0.5, alpha(RED, 200))
    a = c.out()
    n = noise(w, h, 5, 4.0)
    a[..., 3] *= 0.75 + 0.25 * n
    a[..., :3] *= (0.8 + 0.4 * n)[..., None]
    return np.clip(a, 0, 1)


# ---------------------------------------------------------------------------
# UI
# ---------------------------------------------------------------------------

def load_font(names, px):
    for n in names:
        p = os.path.join('/System/Library/Fonts/Supplemental', n)
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, px)
            except Exception:
                pass
    for p in ('/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial Bold.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        if os.path.exists(p):
            return ImageFont.truetype(p, px)
    return ImageFont.load_default()

def text_mask(w, h, text, font, cx, cy, spacing=0, stroke=0):
    """Render text centred at (cx, cy) in final pixels onto an S-scaled L mask."""
    im = Image.new('L', (w * S, h * S), 0)
    d = ImageDraw.Draw(im)
    if spacing:
        widths = [d.textlength(ch, font=font) for ch in text]
        total = sum(widths) + spacing * S * (len(text) - 1)
        x = cx * S - total / 2
        for ch, cw in zip(text, widths):
            d.text((x, cy * S), ch, fill=255, font=font, anchor='lm', stroke_width=stroke)
            x += cw + spacing * S
    else:
        d.text((cx * S, cy * S), text, fill=255, font=font, anchor='mm', stroke_width=stroke)
    return np.asarray(im.resize((w, h), Image.BOX), np.float32) / 255.0

def draw_logo():
    w, h = size('logo')
    font = load_font(['Impact.ttf', 'Georgia Bold.ttf'], 190 * S)
    sub = load_font(['Georgia Bold.ttf', 'Impact.ttf'], 27 * S)
    cx, cy = w / 2, 108
    m = text_mask(w, h, 'OPG', font, cx, cy, spacing=10)
    m_out = text_mask(w, h, 'OPG', font, cx, cy, spacing=10, stroke=5 * S)
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    # bevel: compare mask with itself shifted
    sh = lambda a, dx, dy: np.roll(np.roll(a, dy, 0), dx, 1)
    hi = np.clip(m - sh(m, 2, 2), 0, 1)       # top-left lit edge
    lo = np.clip(m - sh(m, -2, -2), 0, 1)     # bottom-right dark edge
    inner = np.clip(m - np.maximum(hi, lo), 0, 1)
    # vertical gradient fill: cream (top) -> amber (bottom), with a horizon band
    t = np.clip((ys - (cy - 80)) / 160.0, 0, 1)
    cream = np.array([1.0, 0.95, 0.82]); amber = np.array([1.0, 0.70, 0.28]); deep = np.array([0.85, 0.45, 0.12])
    col = cream[None, None] * (1 - t[..., None]) + amber[None, None] * t[..., None]
    t2 = np.clip((t - 0.6) / 0.4, 0, 1)
    col = col * (1 - t2[..., None]) + deep[None, None] * t2[..., None]
    band = np.exp(-((t - 0.55) / 0.04) ** 2)
    col = col * (1 - band[..., None] * 0.18)
    # grunge scratches
    n1 = noise(w, h, 21, 3.0); n2 = noise(w, h, 22, 1.0)
    scratches = np.clip((n2 - 0.93) * 10, 0, 1) * 0.5
    streak = np.clip((noise(w, h, 23, 1.0) - 0.985) * 40, 0, 1)
    rs = np.random.RandomState(4)
    for i in range(18):
        x0, y0 = rs.randint(60, w - 60), rs.randint(30, 190)
        L = rs.randint(10, 60); ang = rs.rand() * math.pi
        for s_ in np.linspace(0, L, L * 2):
            x, y = int(x0 + math.cos(ang) * s_), int(y0 + math.sin(ang) * s_)
            if 0 <= x < w and 0 <= y < h: streak[y, x] = 1
    grunge = 1 - 0.08 * n1 - scratches * 0.5 - streak * 0.35
    col = col * grunge[..., None]
    fill = np.zeros((h, w, 4), np.float32)
    fill[..., :3] = np.clip(col, 0, 1)
    fill[..., 3] = inner
    bev_hi = np.zeros_like(fill); bev_hi[..., :3] = (1.0, 0.99, 0.92); bev_hi[..., 3] = hi
    bev_lo = np.zeros_like(fill); bev_lo[..., :3] = (0.45, 0.22, 0.05); bev_lo[..., 3] = lo
    letters = over(over(fill, bev_lo), bev_hi)
    letters = outline_mask(letters, m_out, (0.10, 0.07, 0.06))
    # subtitle
    sm = text_mask(w, h, 'SURVIVE THE NIGHT', sub, cx, 222, spacing=4)
    sm_out = text_mask(w, h, 'SURVIVE THE NIGHT', sub, cx, 222, spacing=4, stroke=2 * S)
    cols = np.where(sm.max(axis=0) > 0.1)[0]
    half_w = (cols.max() - cols.min()) / 2 + 14 if len(cols) else 150
    subt = np.zeros_like(fill); subt[..., :3] = np.array(PARCH[:3]) / 255.0; subt[..., 3] = sm
    subt = outline_mask(subt, sm_out, (0.10, 0.07, 0.06))
    # divider lines flanking the subtitle
    c = Canvas(w, h)
    for sgn in (-1, 1):
        x0 = cx + sgn * half_w; x1 = cx + sgn * min(half_w + 60, 300)
        c.line([(x0, 222), (x1, 222)], BRONZE, 2.0)
        c.circ(x1, 222, 3.2, BRONZE_L)
    div = outline(c.out(), OUTLINE, 1.0)
    logo = over(over(letters, subt), div)
    # drop shadow + warm glow behind letters
    logo = drop_shadow(logo, 5, 7, 4.0, 0.75)
    glow = np.zeros_like(logo); glow[..., :3] = (1.0, 0.7, 0.3); glow[..., 3] = dilate(m_out, 3) * 0.7
    glow = blur(glow, 9)
    return over(glow, logo)

def outline_mask(a, outer_mask, color):
    o = np.zeros_like(a); o[..., :3] = color; o[..., 3] = outer_mask
    return over(o, a)

def rivet(c, x, y, r=2.6):
    c.shaded_circ(x, y, r, BRONZE, shade=0.5, hi=0.5, rim=0.25)
    c.circ(x, y, r + 0.6, None, outline=BRONZE_D, width=0.8)

def ui_panel():
    w, h = size('ui_panel')
    c = Canvas(w, h)
    c.rrect(1, 1, w - 1, h - 1, 9, alpha(SLATE, 218))
    c.rrect(1, 1, w - 1, h - 1, 9, None, outline=BRONZE_D, width=1.2)
    c.rrect(3, 3, w - 3, h - 3, 7.5, None, outline=BRONZE, width=2.2)
    c.rrect(9, 9, w - 9, h - 9, 4.5, None, outline=alpha(BRONZE, 190), width=1.0)
    c.rrect(10, 10, w - 10, h - 10, 4, alpha(SLATE_L, 60))
    for x in (12, w - 12):
        for y in (12, h - 12):
            rivet(c, x, y, 2.6)
    a = c.out()
    # faint parchment-grain texture on the fill
    n = noise(w, h, 31, 2.0)
    a[..., :3] = np.clip(a[..., :3] * (0.92 + 0.16 * n)[..., None], 0, 1)
    return a

def ui_button(hover=False):
    w, h = size('ui_button')
    c = Canvas(w, h)
    fill = mix(SLATE, AMBER, 0.12) if hover else SLATE
    fill_hi = mix(SLATE_L, AMBER, 0.2) if hover else SLATE_L
    border = BRONZE_L if hover else BRONZE
    c.rrect(3, 3, w - 3, h - 3, 12, alpha(darken(fill, 0.3), 250))
    c.rrect(4, 4, w - 4, h / 2 + 4, 11, alpha(mix(fill, fill_hi, 0.6), 255))   # upper half lighter
    c.rrect(4, h / 2, w - 4, h - 4, 11, alpha(fill, 255))
    c.rrect(4, 4, w - 4, h - 4, 11, None, outline=alpha(fill, 255), width=0.5)
    c.rrect(3, 3, w - 3, h - 3, 12, None, outline=BRONZE_D, width=1.4)
    c.rrect(5, 5, w - 5, h - 5, 10, None, outline=border, width=2.4)
    c.rrect(10, 10, w - 10, h - 10, 7, None, outline=alpha(border, 150), width=1.0)
    c.line([(18, 8.5), (w - 18, 8.5)], alpha(WHITE, 60 if not hover else 110), 1.2)   # top sheen
    for x in (14, w - 14):
        for y in (14, h - 14):
            rivet(c, x, y, 2.4)
    a = c.out()
    n = noise(w, h, 32, 2.0)
    a[..., :3] = np.clip(a[..., :3] * (0.92 + 0.16 * n)[..., None], 0, 1)
    if hover:
        g = np.zeros_like(a); g[..., :3] = np.array(AMBER[:3]) / 255.0
        g[..., 3] = dilate(a[..., 3], 2.5) * 0.85
        g = blur(g, 3.0)
        a = over(g, a)
    return a

def ui_slider_track():
    w, h = size('ui_slider_track')
    c = Canvas(w, h)
    c.rrect(1, 2, w - 1, h - 2, 6, BRONZE_D)
    c.rrect(2, 3, w - 2, h - 3, 5, BRONZE)
    c.rrect(4, 5, w - 4, h - 5, 3.5, darken(SLATE, 0.4))
    c.rrect(5, 6, w - 5, h - 6, 2.5, SLATE)
    c.line([(10, h / 2 + 1.5), (w - 10, h / 2 + 1.5)], alpha(SLATE_L, 200), 1.0)
    return c.out()

def ui_slider_knob():
    w, h = size('ui_slider_knob')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    c.shaded_circ(cx, cy, 12.5, BRONZE, shade=0.5, hi=0.5, rim=0.2)
    c.circ(cx, cy, 13.0, None, outline=BRONZE_D, width=1.4)
    c.circ(cx, cy, 8.0, None, outline=alpha(BRONZE_D, 170), width=1.0)
    c.shaded_circ(cx, cy, 4.0, BRONZE_L, shade=0.4, hi=0.6, rim=0.2)
    a = c.out()
    return drop_shadow(a, 1, 2, 2.0, 0.6)

def ui_toggle():
    w, h = size('ui_toggle')
    fw = 80
    out = blank(w, h)
    for f in range(2):
        on = f == 1
        c = Canvas(fw, h)
        cx, cy = fw / 2, h / 2
        track = AMBER if on else rgb('#4a4e58')
        c.rrect(cx - 26, cy - 11, cx + 26, cy + 11, 11, BRONZE_D)
        c.rrect(cx - 25, cy - 10, cx + 25, cy + 10, 10, darken(track, 0.35))
        c.rrect(cx - 24, cy - 9, cx + 24, cy + 9, 9, track)
        c.rrect(cx - 20, cy - 7.5, cx + 20, cy - 2, 3, alpha(lighten(track, 0.35), 120))
        kx = cx + 13 if on else cx - 13
        label = 'I' if on else 'O'
        c.shaded_circ(kx, cy, 11.5, BRONZE_L if on else rgb('#c8c4b8'), shade=0.45, hi=0.5, rim=0.18)
        c.circ(kx, cy, 12.0, None, outline=BRONZE_D, width=1.3)
        # state glyph on the track side opposite the knob
        gx = cx - 12 if on else cx + 12
        if on:
            c.rect(gx - 1.4, cy - 5, gx + 1.4, cy + 5, rgb('#5a2a00'))
        else:
            c.circ(gx, cy, 4.2, None, outline=rgb('#8a8e98'), width=2.0)
        a = c.out()
        if on:
            g = np.zeros_like(a); g[..., :3] = np.array(AMBER[:3]) / 255.0
            g[..., 3] = dilate(a[..., 3], 2.0) * 0.7
            a = over(blur(g, 3.0), a)
        out[:, f * fw:(f + 1) * fw] = a
    return out

def ui_bar_bg():
    w, h = size('ui_bar_bg')
    c = Canvas(w, h)
    c.rrect(0.5, 0.5, w - 0.5, h - 0.5, 6, BRONZE_D)
    c.rrect(1.5, 1.5, w - 1.5, h - 1.5, 5, BRONZE)
    c.rrect(3.5, 3.5, w - 3.5, h - 3.5, 3.5, darken(SLATE, 0.45))
    c.rrect(4.5, 4.5, w - 4.5, h - 4.5, 3, alpha(darken(SLATE, 0.2), 240))
    for x in range(20, w - 10, 20):
        c.line([(x, 5), (x, h - 5)], alpha(BLACK, 70), 1.0)
    return c.out()

def ui_bar_fill():
    w, h = size('ui_bar_fill')
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    a = blank(w, h)
    t = np.clip((ys - 2) / (h - 4), 0, 1)
    v = 1.0 - 0.32 * t
    v = np.where(t < 0.42, v + 0.08, v)
    a[..., 0] = np.clip(v, 0, 1); a[..., 1] = np.clip(v * 0.985, 0, 1); a[..., 2] = np.clip(v * 0.94, 0, 1)
    a[..., 3] = 1.0
    a[:2] = 0; a[-2:] = 0; a[:, :2] = 0; a[:, -2:] = 0
    return a


# ---------------------------------------------------------------------------
# icons
# ---------------------------------------------------------------------------

def icon_finish(a, dark=1.0):
    a = outline(a, OUTLINE, dark)
    return drop_shadow(a, 1, 2, 1.5, 0.6)

def icon_shovel():
    w, h = size('icon_shovel')
    c = Canvas(w, h)
    # diagonal: grip bottom-left, blade top-right
    c.shaded_capsule(12, 44, 34, 22, 2.6, WOOD)
    c.rrect(7, 41, 15, 49, 2.5, darken(WOOD, 0.3))                       # D-handle
    c.rrect(9, 43, 13, 47, 1.5, alpha(BLACK, 0))
    c.rrect(7, 41, 15, 49, 2.5, None, outline=darken(WOOD, 0.3), width=2.2)
    pts = [(33, 20), (44, 9), (49, 11), (51, 16), (40, 27)]
    bl = [(x + 1, y + 1) for x, y in pts]
    c.poly(bl, darken(STEEL, 0.4))
    c.poly(pts, STEEL)
    c.poly([(36, 20), (44, 12), (47, 14), (39, 22)], lighten(STEEL, 0.5))
    c.line([(32, 22), (37, 17)], darken(STEEL, 0.4), 1.6)
    return icon_finish(c.out(), 1.2)

def icon_handgun():
    w, h = size('icon_handgun')
    c = Canvas(w, h)
    cx, cy = 28, 24
    c.rrect(cx - 20, cy - 7, cx + 20, cy + 2, 2.5, darken(GUN, 0.3))
    c.rrect(cx - 20, cy - 7, cx + 20, cy - 1, 2.5, GUN)
    c.rrect(cx - 17, cy - 5.5, cx + 16, cy - 3.5, 1, lighten(GUN, 0.4))
    c.rect(cx + 17, cy - 5, cx + 21, cy - 1.5, darken(GUN, 0.5))
    c.rrect(cx - 9, cy + 1, cx + 15, cy + 7, 1.5, darken(GUN, 0.15))
    c.arc(cx + 4, cy + 7, 6, 6, 0, 180, darken(GUN, 0.15), 2.2)
    c.line([(cx + 3, cy + 6), (cx + 4, cy + 11)], darken(GUN, 0.4), 1.8)
    c.poly([(cx - 14, cy + 1), (cx - 4, cy + 1), (cx - 8, cy + 21), (cx - 18, cy + 19)], darken(GRIP, 0.35))
    c.poly([(cx - 13, cy + 2.5), (cx - 5, cy + 2.5), (cx - 8.8, cy + 19), (cx - 16.5, cy + 17.5)], GRIP)
    for i in range(4):
        c.line([(cx - 12 - i * 0.8, cy + 6 + i * 3), (cx - 7 - i * 0.8, cy + 6 + i * 3)], alpha(darken(GRIP, 0.4), 150), 1.0)
    c.rect(cx - 7, cy - 9.5, cx - 4, cy - 7, lighten(GUN, 0.25))
    return icon_finish(c.out(), 1.2)

def icon_shotgun():
    w, h = size('icon_shotgun')
    c = Canvas(w, h)
    cy = 28
    c.poly([(3, cy + 1), (17, cy - 2.5), (17, cy + 3), (6, cy + 9), (3, cy + 7)], darken(GRIP, 0.35))
    c.poly([(4, cy + 1.6), (16, cy - 1.5), (16, cy + 2), (6.5, cy + 7.5), (4.5, cy + 6)], GRIP)
    c.rrect(15, cy - 4.5, 27, cy + 4.5, 2, darken(GUN, 0.3))
    c.rrect(16, cy - 3.5, 26, cy - 0.5, 1, lighten(GUN, 0.25))
    c.arc(22, cy + 5, 4.5, 4.5, 0, 180, darken(GUN, 0.2), 1.8)
    c.shaded_capsule(26, cy - 2.3, 52, cy - 2.3, 2.0, GUN)
    c.shaded_capsule(26, cy + 2.0, 52, cy + 2.0, 2.0, GUN)
    c.rect(51, cy - 4.6, 53.5, cy + 4.3, darken(GUN, 0.5))
    c.rrect(28, cy + 1.5, 41, cy + 6, 2, darken(WOOD, 0.3))
    c.rrect(28.5, cy + 2.2, 40.5, cy + 5, 1.5, WOOD)
    c.rect(48, cy - 6, 50, cy - 4.3, lighten(GUN, 0.35))
    return icon_finish(c.out(), 1.2)

def icon_flashlight():
    w, h = size('icon_flashlight')
    c = Canvas(w, h)
    YEL = rgb('#f0c020'); BLK = rgb('#2a2a30')
    cy = 30
    c.shaded_capsule(8, cy, 30, cy, 6.0, YEL, shade=0.35, hi=0.4)
    for x in (12, 19, 26):
        c.rect(x, cy - 6.2, x + 3, cy + 6.2, BLK)
    c.rrect(4, cy - 4.5, 8, cy + 4.5, 1.5, BLK)
    c.poly([(29, cy - 6), (39, cy - 9.5), (39, cy + 9.5), (29, cy + 6)], BLK)
    c.poly([(30, cy - 5), (37, cy - 7.5), (37, cy - 5), (30, cy - 3.5)], lighten(BLK, 0.35))
    c.rect(39, cy - 9.5, 43, cy + 9.5, rgb('#fff6c0'))
    c.rect(40.5, cy - 7, 43, cy + 7, WHITE)
    c.rrect(15, cy - 8.5, 20, cy - 5.5, 1.2, rgb('#d04030'))
    # beam rays
    for k, L in ((-1, 9), (0, 11), (1, 9)):
        c.line([(45, cy + k * 5), (45 + L, cy + k * 9)], alpha(rgb('#fff0a0'), 220), 2.0)
    a = icon_finish(c.out(), 1.2)
    g = radial(w, h, 46, cy, 12, (1.0, 0.95, 0.7), 1.0); g[..., 3] *= 0.6
    return over(g, a)

def icon_heart():
    w, h = size('icon_heart')
    c = Canvas(w, h)
    RED = rgb('#d8302a')
    cx, cy = w / 2, h / 2
    def heart(col, s, dy=0):
        c.circ(cx - 5.2 * s, cy - 3.5 * s + dy, 6.2 * s, col)
        c.circ(cx + 5.2 * s, cy - 3.5 * s + dy, 6.2 * s, col)
        c.poly([(cx - 11.2 * s, cy - 1.5 * s + dy), (cx + 11.2 * s, cy - 1.5 * s + dy), (cx, cy + 11.5 * s + dy)], col)
    heart(darken(RED, 0.35), 1.0)
    heart(RED, 0.9, -0.6)
    c.ell(cx - 5, cy - 5, 2.6, 1.8, lighten(RED, 0.55))
    return icon_finish(c.out(), 1.0)

def icon_skull():
    w, h = size('icon_skull')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2 - 1
    c.shaded_ell(cx, cy - 1, 10.5, 9.5, BONE, shade=0.35, hi=0.4, rim=0.12)
    c.rrect(cx - 6, cy + 5, cx + 6, cy + 11.5, 2, BONE)                   # jaw
    for k in (-1, 1):
        c.ell(cx + k * 4.6, cy - 0.5, 3.2, 3.6, SOCKET)
    c.poly([(cx - 1.4, cy + 5.5), (cx + 1.4, cy + 5.5), (cx, cy + 2.5)], SOCKET)   # nose
    for i in range(-2, 3):
        c.line([(cx + i * 2.4, cy + 7.5), (cx + i * 2.4, cy + 11)], alpha(darken(BONE, 0.5), 200), 0.9)
    return icon_finish(c.out(), 1.0)

def icon_sun():
    w, h = size('icon_sun')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    for i in range(8):
        a = i * math.pi / 4
        L = 12.5 if i % 2 == 0 else 11
        c.capsule(cx + math.cos(a) * 8.5, cy + math.sin(a) * 8.5, cx + math.cos(a) * L, cy + math.sin(a) * L, 1.5, AMBER)
    c.shaded_circ(cx, cy, 6.6, AMBER, shade=0.3, hi=0.6, rim=0.14)
    a = icon_finish(c.out(), 1.0)
    g = radial(w, h, cx, cy, 14, (1.0, 0.75, 0.3), 1.0); g[..., 3] *= 0.5
    return over(g, a)

def icon_moon():
    w, h = size('icon_moon')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    MOON = rgb('#e6e8f5')
    c.shaded_circ(cx, cy, 11.0, MOON, shade=0.3, hi=0.4, rim=0.12)
    a = c.out()
    # cut out the crescent with a second disc offset to the upper-right
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt((xs + 0.5 - (cx + 5.5)) ** 2 + (ys + 0.5 - (cy - 3.5)) ** 2)
    cut = np.clip(9.4 - d + 0.5, 0, 1)
    a[..., 3] *= (1 - cut)
    # craters
    c2 = Canvas(w, h)
    c2.circ(cx - 5, cy + 3, 1.8, alpha(darken(MOON, 0.25), 200))
    c2.circ(cx - 2, cy + 8, 1.2, alpha(darken(MOON, 0.25), 200))
    c2.circ(cx - 7, cy - 3, 1.1, alpha(darken(MOON, 0.25), 200))
    cr = c2.out(); cr[..., 3] *= a[..., 3] > 0.5
    a = over(a, cr)
    return icon_finish(a, 1.0)


# ---------------------------------------------------------------------------
# touch / cursor
# ---------------------------------------------------------------------------

def joystick_base():
    w, h = size('joystick_base')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    c.circ(cx, cy, 86, alpha(SLATE, 140))
    c.circ(cx, cy, 86, None, outline=alpha(BRONZE_D, 220), width=2.5)
    c.circ(cx, cy, 83, None, outline=alpha(BRONZE, 200), width=2.0)
    c.circ(cx, cy, 72, None, outline=alpha(BRONZE, 90), width=1.2)
    c.circ(cx, cy, 30, None, outline=alpha(PARCH, 70), width=1.2)
    for i in range(4):
        a = i * math.pi / 2
        x0, y0 = cx + math.cos(a) * 60, cy + math.sin(a) * 60
        x1, y1 = cx + math.cos(a) * 78, cy + math.sin(a) * 78
        c.line([(x0, y0), (x1, y1)], alpha(BRONZE_L, 230), 3.0)
        # small chevron
        px, py = -math.sin(a), math.cos(a)
        c.poly([(x1 + math.cos(a) * 4, y1 + math.sin(a) * 4), (x1 - math.cos(a) * 3 + px * 5, y1 - math.sin(a) * 3 + py * 5),
                (x1 - math.cos(a) * 3 - px * 5, y1 - math.sin(a) * 3 - py * 5)], alpha(BRONZE_L, 230))
    a = c.out()
    a[..., 3] *= 0.45 / max(1e-6, a[..., 3].max()) * 1.0
    a[..., 3] = np.clip(a[..., 3] * 1.3, 0, 0.6)   # rim slightly more visible than fill
    return a

def joystick_thumb():
    w, h = size('joystick_thumb')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    c.shaded_circ(cx, cy, 36, rgb('#d8d4c8'), shade=0.3, hi=0.45, rim=0.12)
    c.circ(cx, cy, 36.5, None, outline=alpha(BRONZE, 220), width=2.0)
    c.ell(cx - 9, cy - 13, 13, 8, alpha(WHITE, 150))
    a = c.out()
    a[..., 3] *= 0.7
    return a

def crosshair():
    w, h = size('crosshair')
    c = Canvas(w, h)
    cx, cy = w / 2, h / 2
    c.circ(cx, cy, 10.0, None, outline=WHITE, width=1.6)
    for a in (0, 90, 180, 270):
        r = math.radians(a)
        c.line([(cx + math.cos(r) * 12, cy + math.sin(r) * 12), (cx + math.cos(r) * 15.2, cy + math.sin(r) * 15.2)], WHITE, 1.6)
    c.circ(cx, cy, 1.1, WHITE)
    return outline(c.out(), (0, 0, 0, 255), 1.0)


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

GENERATORS = {
    'player_shovel': lambda: draw_player('shovel'),
    'player_handgun': lambda: draw_player('handgun'),
    'player_shotgun': lambda: draw_player('shotgun'),
    'zombie': draw_zombie,
    'skeleton': draw_skeleton,
    'brute': draw_brute,
    'slash': draw_slash,
    'bullet': lambda: tracer(*size('bullet')),
    'pellet': lambda: tracer(*size('pellet')),
    'muzzle_flash': draw_muzzle_flash,
    'pickup_handgun': pickup_handgun,
    'pickup_shotgun': pickup_shotgun,
    'pickup_flashlight': pickup_flashlight,
    'pickup_health': pickup_health,
    'pickup_ammo': pickup_ammo,
    'pickup_shells': pickup_shells,
    'p_soft': p_soft, 'p_square': p_square, 'p_spark': p_spark, 'p_chip': p_chip, 'p_blood': p_blood,
    'p_bone': p_bone, 'p_dirt': p_dirt, 'p_smoke': p_smoke, 'p_shell': p_shell, 'blood_decal': blood_decal,
    'logo': draw_logo,
    'ui_panel': ui_panel,
    'ui_button': lambda: ui_button(False),
    'ui_button_hover': lambda: ui_button(True),
    'ui_slider_track': ui_slider_track,
    'ui_slider_knob': ui_slider_knob,
    'ui_toggle': ui_toggle,
    'ui_bar_bg': ui_bar_bg,
    'ui_bar_fill': ui_bar_fill,
    'icon_shovel': icon_shovel, 'icon_handgun': icon_handgun, 'icon_shotgun': icon_shotgun,
    'icon_flashlight': icon_flashlight, 'icon_heart': icon_heart, 'icon_skull': icon_skull,
    'icon_sun': icon_sun, 'icon_moon': icon_moon,
    'joystick_base': joystick_base, 'joystick_thumb': joystick_thumb, 'crosshair': crosshair,
}

def contact_sheet(path):
    """Compose all generated textures over a dark background; characters also at 3x."""
    bg = (26, 32, 48, 255)
    chars = ['player_shovel', 'player_handgun', 'player_shotgun', 'zombie', 'skeleton', 'brute']
    fx = ['slash', 'muzzle_flash', 'bullet', 'pellet', 'pickup_handgun', 'pickup_shotgun', 'pickup_flashlight',
          'pickup_health', 'pickup_ammo', 'pickup_shells']
    parts = ['p_soft', 'p_square', 'p_spark', 'p_chip', 'p_blood', 'p_bone', 'p_dirt', 'p_smoke', 'p_shell', 'blood_decal']
    icons = ['icon_shovel', 'icon_handgun', 'icon_shotgun', 'icon_flashlight', 'icon_heart', 'icon_skull', 'icon_sun',
             'icon_moon', 'crosshair', 'ui_slider_knob', 'joystick_thumb', 'joystick_base']
    ui = ['logo', 'ui_panel', 'ui_button', 'ui_button_hover', 'ui_slider_track', 'ui_toggle', 'ui_bar_bg', 'ui_bar_fill']
    W = 1400
    sheet = Image.new('RGBA', (W, 2600), bg)
    y = 10
    def row(keys, zoom, y, label):
        x = 10
        maxh = 0
        for k in keys:
            im = to_pil(WRITTEN[k])
            if zoom != 1:
                im = im.resize((im.width * zoom, im.height * zoom), Image.NEAREST)
            if x + im.width > W - 10:
                x = 10; y += maxh + 16; maxh = 0
            sheet.alpha_composite(im, (x, y))
            x += im.width + 16
            maxh = max(maxh, im.height)
        return y + maxh + 16
    y = row(chars, 1, y, 'chars 1x')
    y = row(chars, 3, y, 'chars 3x')
    y = row(fx, 1, y, 'fx')
    y = row(fx[:4], 3, y, 'fx 3x')
    y = row(parts, 1, y, 'particles')
    y = row(parts, 3, y, 'particles 3x')
    y = row(icons, 1, y, 'icons')
    y = row(ui, 1, y, 'ui')
    sheet = sheet.crop((0, 0, W, min(sheet.height, y + 10)))
    sheet.save(path)
    return path

def main():
    os.makedirs(OUT, exist_ok=True)
    missing = [k for k in MY_KEYS if k not in MANIFEST]
    if missing:
        print('ERROR: keys missing from config.js TEX:', missing); sys.exit(1)
    for key in MY_KEYS:
        a = GENERATORS[key]()
        w, h = size(key)
        assert a.shape[1] == w and a.shape[0] == h, f'{key}: got {a.shape[1]}x{a.shape[0]}, want {w}x{h}'
        save(key, np.clip(a, 0, 1))
        print(f'  {key:18s} {w:4d}x{h:<4d} -> {FILES[key]}')
    print(f'wrote {len(MY_KEYS)} textures to {OUT}')
    if len(sys.argv) > 1 and sys.argv[1] == '--sheet':
        p = contact_sheet(sys.argv[2])
        print('contact sheet:', p)

if __name__ == '__main__':
    main()
