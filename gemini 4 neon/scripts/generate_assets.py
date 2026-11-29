#!/usr/bin/env python3
"""
Procedural 2D top-down art asset generator for OPG (dark alpine survival shooter).
Generates all 40 cohesive painterly/pixel-art PNG assets into public/assets/images/.
"""

import math
import os
import random
from pathlib import Path
from typing import Callable, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "assets" / "images"


# =============================================================================
# Core Noise, Math, and Drawing Helpers
# =============================================================================

def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else (hi if v > hi else v)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_color(c1: Tuple[int, ...], c2: Tuple[int, ...], t: float) -> Tuple[int, ...]:
    t = clamp(t)
    return tuple(int(round(a + (b - a) * t)) for a, b in zip(c1, c2))


def periodic_value_noise(h: int, w: int, grid_h: int, grid_w: int, seed: int) -> np.ndarray:
    """Seamlessly tileable 2D value noise with quintic Hermite smoothing."""
    rng = np.random.default_rng(seed)
    grid = rng.random((grid_h, grid_w), dtype=np.float32)

    ys = np.linspace(0, grid_h, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, grid_w, w, endpoint=False, dtype=np.float32)
    y0 = np.floor(ys).astype(np.int32) % grid_h
    x0 = np.floor(xs).astype(np.int32) % grid_w
    y1 = (y0 + 1) % grid_h
    x1 = (x0 + 1) % grid_w

    fy = ys - np.floor(ys)
    fx = xs - np.floor(xs)
    # Quintic smoothstep: 6t^5 - 15t^4 + 10t^3
    sy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)
    sx = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)

    c00 = grid[np.ix_(y0, x0)]
    c10 = grid[np.ix_(y0, x1)]
    c01 = grid[np.ix_(y1, x0)]
    c11 = grid[np.ix_(y1, x1)]

    top = c00 + (c10 - c00) * sx[None, :]
    bot = c01 + (c11 - c01) * sx[None, :]
    return top + (bot - top) * sy[:, None]


def periodic_fbm(
    h: int,
    w: int,
    base_grid: int = 4,
    octaves: int = 4,
    persistence: float = 0.5,
    seed: int = 0,
) -> np.ndarray:
    """Seamlessly tileable multi-octave fractal Brownian motion in [0, 1]."""
    total = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    amp_sum = 0.0
    freq = base_grid
    for i in range(octaves):
        gh = max(2, min(h, freq))
        gw = max(2, min(w, freq))
        total += periodic_value_noise(h, w, gh, gw, seed + i * 97) * amp
        amp_sum += amp
        amp *= persistence
        freq *= 2
    return total / amp_sum


def supersample(
    w: int,
    h: int,
    scale: int,
    draw_fn: Callable[[Image.Image, ImageDraw.ImageDraw, int], None],
) -> Image.Image:
    """Render at (w*scale, h*scale) and downsample with LANCZOS for crisp painterly AA."""
    img = Image.new("RGBA", (w * scale, h * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")
    draw_fn(img, draw, scale)
    if scale > 1:
        return img.resize((w, h), Image.Resampling.LANCZOS)
    return img


def add_drop_shadow(
    img: Image.Image,
    offset: Tuple[int, int] = (4, 5),
    blur: float = 4.0,
    alpha: int = 125,
) -> Image.Image:
    """Composite a soft dark drop shadow behind an RGBA image (same canvas size)."""
    w, h = img.size
    a_chan = img.getchannel("A")
    shadow_alpha = a_chan.point(lambda p: int(p * alpha / 255))
    shadow = Image.new("RGBA", (w, h), (6, 10, 14, 0))
    shadow.putalpha(shadow_alpha)
    shifted = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shifted.paste(shadow, offset)
    if blur > 0:
        shifted = shifted.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(shifted, img)


def add_glow_aura(
    img: Image.Image,
    color: Tuple[int, int, int],
    blur: float = 4.0,
    strength: float = 0.75,
) -> Image.Image:
    """Add a soft colored rim/aura glow behind an RGBA sprite."""
    w, h = img.size
    a_chan = img.getchannel("A")
    glow_a = a_chan.point(lambda p: int(min(255, p * strength)))
    glow = Image.new("RGBA", (w, h), (*color, 0))
    glow.putalpha(glow_a)
    glow = glow.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(glow, img)


def rot_pts(
    pts: List[Tuple[float, float]],
    cx: float,
    cy: float,
    angle: float,
) -> List[Tuple[float, float]]:
    ca, sa = math.cos(angle), math.sin(angle)
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]


def rect_poly(x: float, y: float, w: float, h: float, cx: float, cy: float, angle: float):
    pts = [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
    return rot_pts(pts, cx, cy, angle)


def draw_ellipse_c(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    fill=None,
    outline=None,
    width: int = 1,
):
    draw.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=fill, outline=outline, width=width)


def wrapped_draw_point_or_line(
    draw: ImageDraw.ImageDraw,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    size: int,
    fill,
    width: int = 1,
):
    """Draw a line wrapped across tile edges for seamless tiling."""
    for ox in (-size, 0, size):
        for oy in (-size, 0, size):
            draw.line((x0 + ox, y0 + oy, x1 + ox, y1 + oy), fill=fill, width=width)


def wrapped_ellipse(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    size: int,
    fill,
    outline=None,
):
    for ox in (-size, 0, size):
        for oy in (-size, 0, size):
            draw.ellipse(
                (cx + ox - rx, cy + oy - ry, cx + ox + rx, cy + oy + ry),
                fill=fill,
                outline=outline,
            )


def overlay_draw(base: Image.Image, fn: Callable[[ImageDraw.ImageDraw], None]) -> Image.Image:
    """Draw semi-transparent details onto an overlay and alpha-composite cleanly onto base."""
    ov = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov, "RGBA")
    fn(d)
    return Image.alpha_composite(base, ov)


def save_png(img: Image.Image, filename: str) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / filename
    img.save(path, format="PNG", optimize=True)


# =============================================================================
# 1. Village Tileset (768x48, 16 tiles of 48x48)
# =============================================================================

def make_grass_tile(variant: int, seed: int) -> Image.Image:
    sz = 48
    n1 = periodic_fbm(sz, sz, base_grid=4, octaves=4, persistence=0.55, seed=seed)
    n2 = periodic_fbm(sz, sz, base_grid=8, octaves=3, persistence=0.5, seed=seed + 31)
    arr = np.zeros((sz, sz, 4), dtype=np.uint8)

    # Rich dark alpine grass palette (low contrast so entities pop)
    base_r = 30 + n1 * 18 + (n2 - 0.5) * 8
    base_g = 48 + n1 * 24 + (n2 - 0.5) * 10
    base_b = 33 + n1 * 14 + (n2 - 0.5) * 6

    arr[..., 0] = np.clip(base_r, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(base_g, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(base_b, 0, 255).astype(np.uint8)
    arr[..., 3] = 255

    img = Image.fromarray(arr, "RGBA")
    rng = random.Random(seed + 100)

    def _details(draw: ImageDraw.ImageDraw) -> None:
        blade_count = 18 + variant * 3
        for _ in range(blade_count):
            x = rng.uniform(0, sz)
            y = rng.uniform(0, sz)
            dx = rng.uniform(-2.0, 2.0)
            dy = rng.uniform(-4.5, -2.0)
            bright = rng.random() > 0.45
            col = (54, 82, 54, 155) if bright else (20, 34, 22, 165)
            wrapped_draw_point_or_line(draw, x, y, x + dx, y + dy, sz, col, width=1)

        if variant == 1:
            for _ in range(3):
                x, y = rng.uniform(4, 44), rng.uniform(4, 44)
                wrapped_ellipse(draw, x, y, 1.5, 1.1, sz, (76, 80, 74, 175))
        elif variant == 2:
            for _ in range(4):
                cx, cy = rng.uniform(4, 44), rng.uniform(4, 44)
                for a in (0, 2.1, 4.2):
                    wrapped_ellipse(
                        draw, cx + math.cos(a) * 1.6, cy + math.sin(a) * 1.6, 1.2, 1.2, sz, (56, 88, 52, 165)
                    )
        elif variant == 3:
            for _ in range(2):
                cx, cy = rng.uniform(6, 42), rng.uniform(6, 42)
                wrapped_ellipse(draw, cx, cy, 1.1, 1.1, sz, (132, 146, 126, 160))
            for _ in range(5):
                x, y = rng.uniform(0, sz), rng.uniform(0, sz)
                wrapped_draw_point_or_line(draw, x, y, x + 1, y - 4, sz, (18, 32, 20, 175), 1)

    return overlay_draw(img, _details)


def make_dirt_tile(variant: int, seed: int) -> Image.Image:
    sz = 48
    n1 = periodic_fbm(sz, sz, base_grid=4, octaves=4, persistence=0.55, seed=seed)
    n2 = periodic_fbm(sz, sz, base_grid=12, octaves=2, persistence=0.5, seed=seed + 77)
    arr = np.zeros((sz, sz, 4), dtype=np.uint8)

    r = 68 + n1 * 24 + (n2 - 0.5) * 14
    g = 55 + n1 * 20 + (n2 - 0.5) * 12
    b = 43 + n1 * 16 + (n2 - 0.5) * 10
    arr[..., 0] = np.clip(r, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(g, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(b, 0, 255).astype(np.uint8)
    arr[..., 3] = 255

    img = Image.fromarray(arr, "RGBA")
    rng = random.Random(seed + 200)

    def _details(draw: ImageDraw.ImageDraw) -> None:
        for _ in range(14 + variant * 6):
            x, y = rng.uniform(0, sz), rng.uniform(0, sz)
            rad = rng.uniform(0.8, 2.0)
            shade = rng.choice([(98, 86, 72, 160), (50, 40, 32, 175), (86, 82, 76, 150)])
            wrapped_ellipse(draw, x, y, rad, rad * 0.8, sz, shade)

    return overlay_draw(img, _details)


def make_cobble_tile(variant: int, seed: int) -> Image.Image:
    sz = 48
    # Dark mossy mortar background
    n_mortar = periodic_fbm(sz, sz, base_grid=6, octaves=3, seed=seed)
    arr = np.zeros((sz, sz, 4), dtype=np.uint8)
    arr[..., 0] = np.clip(30 + n_mortar * 16, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(38 + n_mortar * 20, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(33 + n_mortar * 14, 0, 255).astype(np.uint8)
    arr[..., 3] = 255

    img = Image.fromarray(arr, "RGBA")
    draw = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(seed + 300)

    # 4 rows of staggered cobblestones (seamless horizontally & vertically)
    rows = 4
    row_h = sz / rows
    for r in range(rows):
        y0 = r * row_h + 1.2
        y1 = (r + 1) * row_h - 1.2
        cols = 3 if (r % 2 == 0) else 4
        col_w = sz / cols
        offset = (row_h * 0.5) if (r % 2 == 1) else 0.0
        for c in range(cols):
            x0 = (c * col_w + offset) % sz
            stone_w = col_w - 2.4
            tone = rng.randint(-9, 10)
            base = (72 + tone, 77 + tone, 85 + tone, 255)
            hi = (98 + tone, 104 + tone, 114 + tone, 220)
            sh = (46 + tone, 50 + tone, 56 + tone, 230)

            for ox in (-sz, 0, sz):
                sx0 = x0 + ox + 1.2
                sx1 = sx0 + stone_w
                if sx1 < -2 or sx0 > sz + 2:
                    continue
                draw.rounded_rectangle((sx0, y0, sx1, y1), radius=2.5, fill=base, outline=sh, width=1)
                # Top-left moonlight bevel
                draw.line((sx0 + 2, y0 + 1.2, sx1 - 2.5, y0 + 1.2), fill=hi, width=1)
                draw.line((sx0 + 1.2, y0 + 2, sx0 + 1.2, y1 - 2.5), fill=hi, width=1)

    # Extra moss wisps on variant 1
    if variant == 1:
        def _moss(d: ImageDraw.ImageDraw) -> None:
            for _ in range(10):
                x, y = rng.uniform(0, sz), rng.uniform(0, sz)
                wrapped_ellipse(d, x, y, 2.0, 1.3, sz, (44, 68, 42, 130))
        img = overlay_draw(img, _moss)

    return img


def make_water_tile(frame: int, seed: int) -> Image.Image:
    sz = 48
    n1 = periodic_fbm(sz, sz, base_grid=4, octaves=4, persistence=0.55, seed=seed)
    n2 = periodic_fbm(sz, sz, base_grid=6, octaves=3, persistence=0.5, seed=seed + 55)
    # Shift phase between frame 0 and frame 1 for animated stream flow
    shift_x = frame * 12
    shift_y = frame * 24
    n1 = np.roll(np.roll(n1, shift_y, axis=0), shift_x, axis=1)
    n2 = np.roll(np.roll(n2, -shift_y // 2, axis=0), shift_x // 2, axis=1)

    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32)
    wave = 0.5 + 0.5 * np.sin((yy / sz) * 2.0 * math.pi * 2.0 + n1 * 4.5 + frame * math.pi)

    arr = np.zeros((sz, sz, 4), dtype=np.uint8)
    r = 18 + n1 * 18 + wave * 12
    g = 46 + n1 * 28 + wave * 20
    b = 64 + n1 * 34 + wave * 24
    # Crisp moonlight specular ripple crests
    crest = np.clip((wave * n2 - 0.52) * 5.0, 0.0, 1.0)
    r += crest * 95
    g += crest * 115
    b += crest * 120

    arr[..., 0] = np.clip(r, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(g, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(b, 0, 255).astype(np.uint8)
    arr[..., 3] = 255
    return Image.fromarray(arr, "RGBA")


def make_bridge_tile(vertical: bool, seed: int) -> Image.Image:
    sz = 48
    # Draw horizontal bridge first, rotate 90 deg if vertical
    img = make_water_tile(0, seed=seed + 9)
    draw = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(seed + 400)

    # Dark shadow under bridge edges
    draw.rectangle((0, 3, sz, 7), fill=(8, 16, 22, 180))
    draw.rectangle((0, sz - 7, sz, sz - 3), fill=(8, 16, 22, 180))

    # Underlying support beams
    draw.rectangle((0, 6, sz, sz - 6), fill=(32, 22, 15, 255))

    # Vertical planks spanning top-to-bottom across horizontal bridge
    plank_w = 8
    for x in range(0, sz, plank_w):
        tone = rng.randint(-8, 9)
        p_col = (94 + tone, 68 + tone, 46 + tone, 255)
        p_hi = (118 + tone, 88 + tone, 60 + tone, 210)
        p_sh = (56 + tone, 40 + tone, 27 + tone, 255)
        draw.rectangle((x + 1, 7, x + plank_w - 1, sz - 7), fill=p_col)
        draw.line((x + 1, 7, x + 1, sz - 7), fill=p_hi, width=1)
        draw.line((x + plank_w - 1, 7, x + plank_w - 1, sz - 7), fill=p_sh, width=1)
        # Wood grain lines
        gx = x + rng.randint(2, plank_w - 2)
        draw.line((gx, 9, gx, sz - 9), fill=(72 + tone, 50 + tone, 33 + tone, 130), width=1)
        # Iron nails
        draw.rectangle((x + 3, 10, x + 4, 11), fill=(36, 38, 42, 230))
        draw.rectangle((x + 3, sz - 12, x + 4, sz - 11), fill=(36, 38, 42, 230))

    # Top and bottom heavy timber side rails
    for ry in (4, sz - 9):
        draw.rectangle((0, ry, sz, ry + 5), fill=(78, 55, 36, 255))
        draw.line((0, ry, sz, ry), fill=(116, 86, 58, 230), width=1)
        draw.line((0, ry + 4, sz, ry + 4), fill=(38, 25, 16, 255), width=1)
        # Rail posts
        for px in (4, 22, 40):
            draw.rectangle((px, ry - 1, px + 4, ry + 5), fill=(64, 44, 28, 255), outline=(34, 22, 14, 255))
            draw.point((px + 1, ry), fill=(125, 96, 68, 220))

    if vertical:
        img = img.transpose(Image.Transpose.ROTATE_90)
    return img


def make_rock_floor_tile(seed: int) -> Image.Image:
    sz = 48
    n1 = periodic_fbm(sz, sz, base_grid=4, octaves=4, persistence=0.58, seed=seed)
    n2 = periodic_fbm(sz, sz, base_grid=10, octaves=2, persistence=0.5, seed=seed + 19)
    arr = np.zeros((sz, sz, 4), dtype=np.uint8)
    base = 56 + n1 * 28 + (n2 - 0.5) * 14
    arr[..., 0] = np.clip(base - 2, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(base + 1, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(base + 7, 0, 255).astype(np.uint8)
    arr[..., 3] = 255
    img = Image.fromarray(arr, "RGBA")
    rng = random.Random(seed + 500)
    def _cracks(draw: ImageDraw.ImageDraw) -> None:
        for _ in range(4):
            x, y = rng.uniform(0, sz), rng.uniform(0, sz)
            for _ in range(3):
                nx = x + rng.uniform(-7, 7)
                ny = y + rng.uniform(-7, 7)
                wrapped_draw_point_or_line(draw, x, y, nx, ny, sz, (30, 34, 40, 170), 1)
                x, y = nx, ny
    return overlay_draw(img, _cracks)


def make_moss_grass_tile(seed: int) -> Image.Image:
    sz = 48
    n1 = periodic_fbm(sz, sz, base_grid=4, octaves=4, persistence=0.55, seed=seed)
    n2 = periodic_fbm(sz, sz, base_grid=8, octaves=3, persistence=0.55, seed=seed + 41)
    arr = np.zeros((sz, sz, 4), dtype=np.uint8)
    arr[..., 0] = np.clip(28 + n1 * 22 + n2 * 10, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(54 + n1 * 32 + n2 * 14, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(32 + n1 * 14 + n2 * 6, 0, 255).astype(np.uint8)
    arr[..., 3] = 255
    img = Image.fromarray(arr, "RGBA")
    rng = random.Random(seed + 600)
    def _moss_clumps(draw: ImageDraw.ImageDraw) -> None:
        for _ in range(18):
            x, y = rng.uniform(0, sz), rng.uniform(0, sz)
            wrapped_ellipse(draw, x, y, rng.uniform(1.5, 3.2), rng.uniform(1.2, 2.5), sz, (56, 92, 48, 120))
    return overlay_draw(img, _moss_clumps)


def make_dirt_edge_tile(seed: int) -> Image.Image:
    grass = np.array(make_grass_tile(0, seed), dtype=np.float32)
    dirt = np.array(make_dirt_tile(0, seed + 17), dtype=np.float32)
    mask = periodic_fbm(48, 48, base_grid=4, octaves=3, persistence=0.55, seed=seed + 88)
    t = np.clip((mask - 0.35) * 3.0, 0.0, 1.0)[..., None]
    blended = (grass * (1.0 - t) + dirt * t).astype(np.uint8)
    blended[..., 3] = 255
    return Image.fromarray(blended, "RGBA")


def make_dark_grass_tile(seed: int) -> Image.Image:
    sz = 48
    n1 = periodic_fbm(sz, sz, base_grid=4, octaves=4, persistence=0.55, seed=seed)
    arr = np.zeros((sz, sz, 4), dtype=np.uint8)
    arr[..., 0] = np.clip(22 + n1 * 15, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(34 + n1 * 18, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(24 + n1 * 12, 0, 255).astype(np.uint8)
    arr[..., 3] = 255
    img = Image.fromarray(arr, "RGBA")
    rng = random.Random(seed + 700)
    def _needles(draw: ImageDraw.ImageDraw) -> None:
        for _ in range(26):
            x, y = rng.uniform(0, sz), rng.uniform(0, sz)
            ang = rng.uniform(0, math.pi)
            dx, dy = math.cos(ang) * 3.0, math.sin(ang) * 3.0
            col = (52, 42, 30, 155) if rng.random() > 0.4 else (16, 26, 18, 175)
            wrapped_draw_point_or_line(draw, x - dx, y - dy, x + dx, y + dy, sz, col, 1)
    return overlay_draw(img, _needles)


def generate_tileset() -> None:
    tiles = [
        make_grass_tile(0, 101),
        make_grass_tile(1, 102),
        make_grass_tile(2, 103),
        make_grass_tile(3, 104),
        make_dirt_tile(0, 201),
        make_dirt_tile(1, 202),
        make_cobble_tile(0, 301),
        make_cobble_tile(1, 302),
        make_water_tile(0, 401),
        make_water_tile(1, 401),
        make_bridge_tile(False, 501),
        make_bridge_tile(True, 502),
        make_rock_floor_tile(601),
        make_moss_grass_tile(701),
        make_dirt_edge_tile(801),
        make_dark_grass_tile(901),
    ]
    sheet = Image.new("RGBA", (48 * 16, 48), (0, 0, 0, 0))
    for i, t in enumerate(tiles):
        sheet.paste(t, (i * 48, 0))
    save_png(sheet, "village_tileset.png")


# =============================================================================
# 2. Player Sprites (64x64, facing RIGHT = 0 rad)
# =============================================================================

def draw_player_base(draw: ImageDraw.ImageDraw, s: int, weapon: str) -> None:
    cx, cy = 28 * s, 32 * s
    outline = (16, 18, 22, 255)

    # Soft ground contact shadow
    draw_ellipse_c(draw, cx + 1 * s, cy + 2 * s, 14 * s, 16 * s, fill=(8, 12, 16, 105))

    # Boots peeking slightly
    draw_ellipse_c(draw, cx + 2 * s, cy - 8 * s, 4.5 * s, 3.0 * s, fill=(44, 32, 24, 255), outline=outline, width=s)
    draw_ellipse_c(draw, cx + 1 * s, cy + 8 * s, 4.5 * s, 3.0 * s, fill=(44, 32, 24, 255), outline=outline, width=s)

    # Rugged canvas backpack (left side of torso)
    draw.rounded_rectangle(
        (cx - 15 * s, cy - 10 * s, cx - 5 * s, cy + 10 * s),
        radius=3 * s,
        fill=(94, 74, 52, 255),
        outline=outline,
        width=s,
    )
    # Backpack bedroll & straps
    draw.rounded_rectangle(
        (cx - 16 * s, cy - 8 * s, cx - 12 * s, cy + 8 * s),
        radius=2 * s,
        fill=(70, 82, 66, 255),
        outline=outline,
        width=max(1, s // 2),
    )
    draw.line((cx - 11 * s, cy - 9 * s, cx - 11 * s, cy + 9 * s), fill=(48, 36, 26, 220), width=s)
    draw.rectangle((cx - 12 * s, cy - 4 * s, cx - 10 * s, cy - 2 * s), fill=(185, 162, 104, 255))
    draw.rectangle((cx - 12 * s, cy + 2 * s, cx - 10 * s, cy + 4 * s), fill=(185, 162, 104, 255))

    # Heavy mountain jacket torso & shoulders
    draw_ellipse_c(draw, cx, cy, 10 * s, 14 * s, fill=(64, 78, 66, 255), outline=outline, width=s)
    # Shoulder highlights (moonlight from top-left)
    draw_ellipse_c(draw, cx - 1 * s, cy - 8 * s, 5.5 * s, 4.5 * s, fill=(84, 102, 86, 255), outline=outline, width=max(1, s // 2))
    draw_ellipse_c(draw, cx - 1 * s, cy + 8 * s, 5.5 * s, 4.5 * s, fill=(56, 68, 58, 255), outline=outline, width=max(1, s // 2))

    # Arms + Weapon
    skin = (212, 174, 142, 255)
    glove = (58, 46, 38, 255)
    sleeve = (68, 84, 70, 255)

    if weapon == "shovel":
        # Left arm reaching forward-up, right arm gripping shaft lower-right
        draw.line((cx + 2 * s, cy - 10 * s, cx + 14 * s, cy - 6 * s), fill=outline, width=6 * s)
        draw.line((cx + 2 * s, cy - 10 * s, cx + 14 * s, cy - 6 * s), fill=sleeve, width=4 * s)
        draw.line((cx + 2 * s, cy + 10 * s, cx + 12 * s, cy + 9 * s), fill=outline, width=6 * s)
        draw.line((cx + 2 * s, cy + 10 * s, cx + 12 * s, cy + 9 * s), fill=sleeve, width=4 * s)

        # Shovel wooden handle angled from lower-right to upper-right ready to swing
        hx0, hy0 = cx + 8 * s, cy + 16 * s
        hx1, hy1 = cx + 22 * s, cy - 12 * s
        draw.line((hx0, hy0, hx1, hy1), fill=outline, width=4 * s)
        draw.line((hx0, hy0, hx1, hy1), fill=(138, 96, 56, 255), width=2 * s)

        # Steel shovel blade at top-right end
        ang = math.atan2(hy1 - hy0, hx1 - hx0)
        blade_pts = [
            (0 * s, -4.5 * s),
            (8.5 * s, -5.0 * s),
            (13.0 * s, 0.0 * s),
            (8.5 * s, 5.0 * s),
            (0 * s, 4.5 * s),
        ]
        b_rot = rot_pts(blade_pts, hx1, hy1, ang)
        draw.polygon(b_rot, fill=(132, 142, 154, 255), outline=outline)
        # Sharp silver bevel edge
        bevel = rot_pts([(7.5 * s, -4.2 * s), (12.2 * s, 0), (7.5 * s, 4.2 * s)], hx1, hy1, ang)
        draw.line(bevel, fill=(224, 234, 245, 255), width=max(1, s))

        # Gloved hands gripping shaft
        draw_ellipse_c(draw, cx + 15 * s, cy - 5 * s, 2.8 * s, 2.8 * s, fill=glove, outline=outline, width=max(1, s // 2))
        draw_ellipse_c(draw, cx + 11 * s, cy + 9 * s, 2.8 * s, 2.8 * s, fill=glove, outline=outline, width=max(1, s // 2))

    elif weapon == "handgun":
        # Both arms extended forward to right in steady two-hand stance
        draw.line((cx + 2 * s, cy - 10 * s, cx + 17 * s, cy - 2 * s), fill=outline, width=6 * s)
        draw.line((cx + 2 * s, cy - 10 * s, cx + 17 * s, cy - 2 * s), fill=sleeve, width=4 * s)
        draw.line((cx + 2 * s, cy + 10 * s, cx + 17 * s, cy + 2 * s), fill=outline, width=6 * s)
        draw.line((cx + 2 * s, cy + 10 * s, cx + 17 * s, cy + 2 * s), fill=sleeve, width=4 * s)

        # Hands clasped on grip
        draw_ellipse_c(draw, cx + 18 * s, cy, 3.3 * s, 3.8 * s, fill=glove, outline=outline, width=max(1, s // 2))

        # Dark steel handgun slide extending right
        draw.rounded_rectangle(
            (cx + 16 * s, cy - 2.3 * s, cx + 30 * s, cy + 2.3 * s),
            radius=1 * s,
            fill=(56, 62, 70, 255),
            outline=outline,
            width=max(1, s // 2),
        )
        draw.line((cx + 17 * s, cy - 1.0 * s, cx + 29 * s, cy - 1.0 * s), fill=(150, 162, 178, 230), width=max(1, s // 2))
        # Muzzle tip
        draw.rectangle((cx + 29 * s, cy - 1.5 * s, cx + 31 * s, cy + 1.5 * s), fill=(26, 28, 32, 255))

    elif weapon == "shotgun":
        # Left support arm extended forward, right firing arm tucked on stock
        draw.line((cx + 2 * s, cy - 10 * s, cx + 18 * s, cy - 3 * s), fill=outline, width=6 * s)
        draw.line((cx + 2 * s, cy - 10 * s, cx + 18 * s, cy - 3 * s), fill=sleeve, width=4 * s)
        draw.line((cx + 2 * s, cy + 10 * s, cx + 11 * s, cy + 4 * s), fill=outline, width=6 * s)
        draw.line((cx + 2 * s, cy + 10 * s, cx + 11 * s, cy + 4 * s), fill=sleeve, width=4 * s)

        # Wooden stock + receiver
        draw.rounded_rectangle(
            (cx + 4 * s, cy - 1.5 * s, cx + 16 * s, cy + 3.2 * s),
            radius=1 * s,
            fill=(124, 76, 44, 255),
            outline=outline,
            width=max(1, s // 2),
        )
        # Steel receiver & long barrel
        draw.rectangle(
            (cx + 14 * s, cy - 2.2 * s, cx + 33 * s, cy + 2.2 * s),
            fill=(54, 60, 68, 255),
            outline=outline,
            width=max(1, s // 2),
        )
        # Wooden pump forend
        draw.rounded_rectangle(
            (cx + 18 * s, cy - 2.8 * s, cx + 26 * s, cy + 2.8 * s),
            radius=1 * s,
            fill=(136, 86, 50, 255),
            outline=outline,
            width=max(1, s // 2),
        )
        # Barrel highlight
        draw.line((cx + 15 * s, cy - 1.0 * s, cx + 32 * s, cy - 1.0 * s), fill=(166, 178, 192, 230), width=max(1, s // 2))

        # Gloved hands
        draw_ellipse_c(draw, cx + 20 * s, cy - 2.5 * s, 2.6 * s, 2.6 * s, fill=glove, outline=outline, width=max(1, s // 2))
        draw_ellipse_c(draw, cx + 11 * s, cy + 3.0 * s, 2.6 * s, 2.6 * s, fill=glove, outline=outline, width=max(1, s // 2))

    # Scarf/collar + hooded head (centered on torso)
    draw_ellipse_c(draw, cx + 1 * s, cy, 8.2 * s, 8.8 * s, fill=(96, 52, 44, 255), outline=outline, width=s)
    # Hooded head
    draw_ellipse_c(draw, cx + 1.5 * s, cy, 7.2 * s, 7.6 * s, fill=(52, 64, 58, 255), outline=outline, width=s)
    # Hood top highlight & fold
    draw_ellipse_c(draw, cx + 0.5 * s, cy - 1.5 * s, 5.0 * s, 4.5 * s, fill=(74, 90, 82, 220))
    # Tiny peek of face/cap brim facing right
    draw_ellipse_c(draw, cx + 7.2 * s, cy, 2.2 * s, 4.0 * s, fill=skin, outline=outline, width=max(1, s // 2))
    draw.arc(
        (cx + 2 * s, cy - 6 * s, cx + 10.5 * s, cy + 6 * s),
        start=-55,
        end=55,
        fill=(38, 46, 42, 255),
        width=2 * s,
    )


def generate_player_sprites() -> None:
    for weapon, fname in [
        ("shovel", "player_shovel.png"),
        ("handgun", "player_handgun.png"),
        ("shotgun", "player_shotgun.png"),
    ]:
        img = supersample(64, 64, 2, lambda im, d, s, w=weapon: draw_player_base(d, s, w))
        save_png(img, fname)


# =============================================================================
# 3. Enemy Spritesheets (Zombie, Skeleton, Brute, Emerge Mound)
# =============================================================================

def draw_zombie_frame(draw: ImageDraw.ImageDraw, s: int, frame: int) -> None:
    phase = frame * math.pi * 0.5
    stride = math.sin(phase)
    sway = math.cos(phase) * 1.4
    cx, cy = 28 * s, (32 + sway) * s
    outline = (16, 20, 16, 255)

    # Contact shadow
    draw_ellipse_c(draw, cx + 1 * s, cy + 2 * s, 14 * s, 15 * s, fill=(8, 12, 10, 105))

    # Shuffling boots
    draw_ellipse_c(draw, cx + stride * 5 * s, cy - 7 * s, 4.2 * s, 2.8 * s, fill=(42, 36, 30, 255), outline=outline, width=s)
    draw_ellipse_c(draw, cx - stride * 5 * s, cy + 7 * s, 4.2 * s, 2.8 * s, fill=(42, 36, 30, 255), outline=outline, width=s)

    # Outstretched arms (alternating reach)
    skin = (132, 162, 114, 255)
    skin_hi = (162, 192, 140, 255)
    coat = (76, 62, 54, 255)
    coat_torn = (56, 46, 42, 255)

    l_reach = (19 + stride * 2.5) * s
    r_reach = (19 - stride * 2.5) * s
    # Left arm
    draw.line((cx + 2 * s, cy - 10 * s, cx + l_reach, cy - 7 * s), fill=outline, width=6 * s)
    draw.line((cx + 2 * s, cy - 10 * s, cx + l_reach * 0.65, cy - 8 * s), fill=coat, width=4 * s)
    draw.line((cx + l_reach * 0.65, cy - 8 * s, cx + l_reach, cy - 7 * s), fill=skin, width=int(3.5 * s))
    draw_ellipse_c(draw, cx + l_reach + 1 * s, cy - 7 * s, 2.6 * s, 2.4 * s, fill=skin_hi, outline=outline, width=max(1, s // 2))
    # Right arm
    draw.line((cx + 2 * s, cy + 10 * s, cx + r_reach, cy + 7 * s), fill=outline, width=6 * s)
    draw.line((cx + 2 * s, cy + 10 * s, cx + r_reach * 0.65, cy + 8 * s), fill=coat, width=4 * s)
    draw.line((cx + r_reach * 0.65, cy + 8 * s, cx + r_reach, cy + 7 * s), fill=skin, width=int(3.5 * s))
    draw_ellipse_c(draw, cx + r_reach + 1 * s, cy + 7 * s, 2.6 * s, 2.4 * s, fill=skin_hi, outline=outline, width=max(1, s // 2))

    # Hunched ragged torso
    draw_ellipse_c(draw, cx - 1 * s, cy, 10.5 * s, 13.5 * s, fill=coat, outline=outline, width=s)
    draw_ellipse_c(draw, cx - 3 * s, cy - 5 * s, 5 * s, 5 * s, fill=coat_torn)
    draw_ellipse_c(draw, cx - 2 * s, cy + 5 * s, 4.5 * s, 4.5 * s, fill=(94, 78, 66, 200))

    # Undead head
    draw_ellipse_c(draw, cx + 3 * s, cy, 7.5 * s, 7.2 * s, fill=skin, outline=outline, width=s)
    draw_ellipse_c(draw, cx + 2 * s, cy - 1.5 * s, 4.8 * s, 4.0 * s, fill=skin_hi)
    # Dark patchy hair
    draw.chord((cx - 4.5 * s, cy - 7 * s, cx + 8 * s, cy + 7 * s), start=115, end=245, fill=(40, 38, 34, 240))
    # Sunken dark eyes
    draw_ellipse_c(draw, cx + 8 * s, cy - 2.4 * s, 1.2 * s, 1.2 * s, fill=(28, 36, 22, 255))
    draw_ellipse_c(draw, cx + 8 * s, cy + 2.4 * s, 1.2 * s, 1.2 * s, fill=(28, 36, 22, 255))


def draw_skeleton_frame(draw: ImageDraw.ImageDraw, s: int, frame: int) -> None:
    phase = frame * math.pi * 0.5
    stride = math.sin(phase)
    cx, cy = 28 * s, (32 + math.cos(phase) * 1.0) * s
    outline = (20, 18, 22, 255)
    bone = (232, 226, 212, 255)
    bone_sh = (176, 168, 152, 255)
    cloth = (58, 52, 66, 255)

    # Shadow
    draw_ellipse_c(draw, cx + 1 * s, cy + 2 * s, 12 * s, 13 * s, fill=(8, 10, 14, 100))

    # Bony feet
    draw_ellipse_c(draw, cx + stride * 5.5 * s, cy - 6.5 * s, 3.6 * s, 2.0 * s, fill=bone_sh, outline=outline, width=max(1, s // 2))
    draw_ellipse_c(draw, cx - stride * 5.5 * s, cy + 6.5 * s, 3.6 * s, 2.0 * s, fill=bone_sh, outline=outline, width=max(1, s // 2))

    # Reaching bony arms
    l_r = (19 + stride * 3.0) * s
    r_r = (19 - stride * 3.0) * s
    for side, reach in ((-1, l_r), (1, r_r)):
        sy = cy + side * 9.5 * s
        ey = cy + side * 6.5 * s
        draw.line((cx + 1 * s, sy, cx + reach, ey), fill=outline, width=int(4.5 * s))
        draw.line((cx + 1 * s, sy, cx + reach, ey), fill=bone, width=int(2.5 * s))
        # Elbow joint & bony hand
        draw_ellipse_c(draw, cx + reach * 0.52, (sy + ey) * 0.5, 2.0 * s, 2.0 * s, fill=bone_sh, outline=outline, width=max(1, s // 2))
        draw_ellipse_c(draw, cx + reach + 1 * s, ey, 2.4 * s, 2.1 * s, fill=bone, outline=outline, width=max(1, s // 2))

    # Tattered shoulder mantle & visible ribcage/clavicles
    draw_ellipse_c(draw, cx - 1 * s, cy, 8.5 * s, 12.0 * s, fill=cloth, outline=outline, width=s)
    # Ivory shoulder bones & ribs
    draw.line((cx - 1 * s, cy - 10 * s, cx - 1 * s, cy + 10 * s), fill=outline, width=4 * s)
    draw.line((cx - 1 * s, cy - 9.5 * s, cx - 1 * s, cy + 9.5 * s), fill=bone, width=int(2.2 * s))
    for ry in (-5, 0, 5):
        draw.line((cx - 5 * s, cy + ry * s, cx + 1 * s, cy + ry * s), fill=bone_sh, width=max(1, s))

    # Crisp ivory skull
    draw_ellipse_c(draw, cx + 3.5 * s, cy, 7.6 * s, 6.8 * s, fill=bone, outline=outline, width=s)
    draw_ellipse_c(draw, cx + 2.0 * s, cy - 1.5 * s, 4.8 * s, 4.0 * s, fill=(248, 245, 236, 255))
    # Cranial suture / cracks
    draw.line((cx - 1 * s, cy - 2 * s, cx + 2 * s, cy + 1 * s), fill=bone_sh, width=max(1, s // 2))
    # Dark eye sockets facing right
    draw_ellipse_c(draw, cx + 8.5 * s, cy - 2.3 * s, 1.5 * s, 1.4 * s, fill=(18, 16, 20, 255))
    draw_ellipse_c(draw, cx + 8.5 * s, cy + 2.3 * s, 1.5 * s, 1.4 * s, fill=(18, 16, 20, 255))


def draw_brute_frame(draw: ImageDraw.ImageDraw, s: int, frame: int) -> None:
    phase = frame * math.pi * 0.5
    stride = math.sin(phase)
    roll = math.cos(phase) * 2.0
    cx, cy = 36 * s, (40 + roll) * s
    outline = (14, 14, 18, 255)
    skin = (122, 138, 118, 255)
    skin_hi = (150, 168, 145, 255)
    coat = (66, 44, 48, 255)
    coat_hi = (92, 64, 68, 255)

    # Heavy shadow
    draw_ellipse_c(draw, cx + 2 * s, cy + 3 * s, 21 * s, 24 * s, fill=(6, 8, 12, 120))

    # Heavy boots
    draw_ellipse_c(draw, cx + stride * 6 * s, cy - 11 * s, 6.0 * s, 4.0 * s, fill=(36, 30, 28, 255), outline=outline, width=s)
    draw_ellipse_c(draw, cx - stride * 6 * s, cy + 11 * s, 6.0 * s, 4.0 * s, fill=(36, 30, 28, 255), outline=outline, width=s)

    # Massive muscular arms & fists
    l_r = (23 + stride * 3.5) * s
    r_r = (23 - stride * 3.5) * s
    for side, reach in ((-1, l_r), (1, r_r)):
        sy = cy + side * 16 * s
        ey = cy + side * 12 * s
        draw.line((cx + 2 * s, sy, cx + reach, ey), fill=outline, width=10 * s)
        draw.line((cx + 2 * s, sy, cx + reach * 0.55, (sy + ey) * 0.5), fill=coat, width=int(7.5 * s))
        draw.line((cx + reach * 0.55, (sy + ey) * 0.5, cx + reach, ey), fill=skin, width=int(7.0 * s))
        draw_ellipse_c(draw, cx + reach + 2 * s, ey, 4.8 * s, 4.5 * s, fill=skin_hi, outline=outline, width=s)

    # Broad hunched torso + torn heavy coat
    draw_ellipse_c(draw, cx - 2 * s, cy, 15.5 * s, 21.0 * s, fill=coat, outline=outline, width=s)
    draw_ellipse_c(draw, cx - 3 * s, cy - 11 * s, 8.5 * s, 7.5 * s, fill=coat_hi, outline=outline, width=max(1, s // 2))
    draw_ellipse_c(draw, cx - 3 * s, cy + 11 * s, 8.5 * s, 7.5 * s, fill=(54, 36, 40, 255), outline=outline, width=max(1, s // 2))
    # Iron shoulder rivets/stitches
    for ry in (-13, -9, 9, 13):
        draw_ellipse_c(draw, cx - 2 * s, cy + ry * s, 1.3 * s, 1.3 * s, fill=(168, 174, 182, 230))

    # Scarred brute head
    draw_ellipse_c(draw, cx + 6 * s, cy, 9.5 * s, 9.2 * s, fill=skin, outline=outline, width=s)
    draw_ellipse_c(draw, cx + 4.5 * s, cy - 2 * s, 6.0 * s, 5.2 * s, fill=skin_hi)
    # Glowing pale eyes
    draw_ellipse_c(draw, cx + 13.0 * s, cy - 3.0 * s, 2.0 * s, 1.8 * s, fill=(215, 255, 190, 255))
    draw_ellipse_c(draw, cx + 13.0 * s, cy + 3.0 * s, 2.0 * s, 1.8 * s, fill=(215, 255, 190, 255))


def draw_emerge_mound_frame(draw: ImageDraw.ImageDraw, s: int, frame: int) -> None:
    cx, cy = 32 * s, 32 * s
    rng = random.Random(1200 + frame * 37)
    dirt_dark = (42, 32, 24, 255)
    dirt_mid = (72, 56, 42, 255)
    dirt_hi = (98, 78, 58, 255)
    pit = (14, 11, 10, 255)

    if frame == 0:
        # Small disturbed mound with hairline cracks
        draw_ellipse_c(draw, cx, cy, 15 * s, 12 * s, fill=(32, 24, 18, 180))
        draw_ellipse_c(draw, cx, cy, 12 * s, 9.5 * s, fill=dirt_mid, outline=dirt_dark, width=s)
        draw.line((cx - 5 * s, cy - 1 * s, cx + 6 * s, cy + 2 * s), fill=pit, width=max(1, s))
        draw.line((cx + 1 * s, cy - 4 * s, cx - 2 * s, cy + 5 * s), fill=pit, width=max(1, s))
    elif frame == 1:
        # Swelling mound with deeper dark fissures and clods
        draw_ellipse_c(draw, cx, cy, 20 * s, 16 * s, fill=(30, 22, 16, 200))
        draw_ellipse_c(draw, cx, cy, 17 * s, 13.5 * s, fill=dirt_mid, outline=dirt_dark, width=s)
        draw_ellipse_c(draw, cx, cy, 7 * s, 5.5 * s, fill=pit)
        for ang in (0.2, 1.3, 2.5, 3.8, 5.1):
            draw.line(
                (cx, cy, cx + math.cos(ang) * 14 * s, cy + math.sin(ang) * 11 * s),
                fill=pit,
                width=2 * s,
            )
    elif frame == 2:
        # Hands breaking through!
        draw_ellipse_c(draw, cx, cy, 23 * s, 19 * s, fill=(30, 22, 16, 210))
        draw_ellipse_c(draw, cx, cy, 20 * s, 16 * s, fill=dirt_mid, outline=dirt_dark, width=s)
        draw_ellipse_c(draw, cx, cy, 12 * s, 9.5 * s, fill=pit)
        # Two pale undead/skeletal hands clawing up out of the pit
        hand_col = (188, 198, 176, 255)
        outline = (22, 20, 18, 255)
        for hx, hy, ang in ((cx - 6 * s, cy - 2 * s, -0.5), (cx + 7 * s, cy + 1 * s, 0.4)):
            draw_ellipse_c(draw, hx, hy, 4.2 * s, 3.6 * s, fill=hand_col, outline=outline, width=max(1, s // 2))
            for f in (-2.5, -0.8, 0.8, 2.5):
                fx = hx + math.cos(ang + f * 0.25) * 6 * s
                fy = hy + math.sin(ang + f * 0.25) * 6 * s - 2 * s
                draw.line((hx, hy, fx, fy), fill=outline, width=2 * s)
                draw.line((hx, hy, fx, fy), fill=hand_col, width=max(1, s))
    else:
        # Wide open dark grave pit ringed with thrown dirt clods
        draw_ellipse_c(draw, cx, cy, 25 * s, 21 * s, fill=(34, 25, 18, 210))
        draw_ellipse_c(draw, cx, cy, 22 * s, 18 * s, fill=dirt_mid, outline=dirt_dark, width=s)
        draw_ellipse_c(draw, cx, cy, 15 * s, 12 * s, fill=pit, outline=(28, 20, 15, 255), width=s)

    # Scattered dirt clods around mound
    for _ in range(8 + frame * 5):
        ang = rng.uniform(0, math.tau)
        rad = rng.uniform(10 + frame * 3, 21 + frame * 2) * s
        x = cx + math.cos(ang) * rad
        y = cy + math.sin(ang) * rad * 0.82
        r = rng.uniform(1.5, 3.2) * s
        draw_ellipse_c(draw, x, y, r, r * 0.8, fill=rng.choice([dirt_mid, dirt_hi, dirt_dark]))


def generate_enemy_sheets() -> None:
    def build_sheet(fw: int, fh: int, fn: Callable, fname: str):
        sheet = Image.new("RGBA", (fw * 4, fh), (0, 0, 0, 0))
        for i in range(4):
            frame_img = supersample(fw, fh, 2, lambda im, d, s, idx=i: fn(d, s, idx))
            sheet.paste(frame_img, (i * fw, 0))
        save_png(sheet, fname)

    build_sheet(64, 64, draw_zombie_frame, "zombie_sheet.png")
    build_sheet(64, 64, draw_skeleton_frame, "skeleton_sheet.png")
    build_sheet(80, 80, draw_brute_frame, "brute_sheet.png")
    build_sheet(64, 64, draw_emerge_mound_frame, "emerge_mound.png")


# =============================================================================
# 4. Village Buildings (Top-down pitched roofs with shingles, chimneys, shadow)
# =============================================================================

def draw_shingle_slope(
    draw: ImageDraw.ImageDraw,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    base_rgb: Tuple[int, int, int],
    shade: float,
    rng: random.Random,
    shingle_w: int = 12,
    shingle_h: int = 8,
) -> None:
    """Draw rows of weathered overlapping roof shingles."""
    row_idx = 0
    for y in range(y0, y1, shingle_h):
        yh = min(y + shingle_h, y1)
        offset = (shingle_w // 2) if (row_idx % 2 == 1) else 0
        for x in range(x0 - offset, x1, shingle_w):
            sx0 = max(x0, x)
            sx1 = min(x1, x + shingle_w)
            if sx1 <= sx0:
                continue
            v = rng.uniform(-0.08, 0.08) + shade
            r = int(clamp(base_rgb[0] * (1.0 + v), 0, 255))
            g = int(clamp(base_rgb[1] * (1.0 + v), 0, 255))
            b = int(clamp(base_rgb[2] * (1.0 + v), 0, 255))
            draw.rectangle((sx0, y, sx1, yh), fill=(r, g, b, 255))
            # Subtle bottom overlap shadow & vertical seam
            draw.line((sx0, yh - 1, sx1, yh - 1), fill=(max(0, r - 24), max(0, g - 24), max(0, b - 24), 220), width=1)
            draw.line((sx0, y, sx0, yh), fill=(max(0, r - 18), max(0, g - 18), max(0, b - 18), 170), width=1)
            # Occasional moss fleck
            if rng.random() < 0.09:
                draw.rectangle((sx0 + 2, y + 2, min(sx1, sx0 + 6), min(yh, y + 5)), fill=(44, 66, 44, 140))
        row_idx += 1


def draw_stone_chimney(draw: ImageDraw.ImageDraw, cx: int, cy: int, w: int, h: int) -> None:
    x0, y0, x1, y1 = cx - w // 2, cy - h // 2, cx + w // 2, cy + h // 2
    # Chimney drop shadow on roof
    draw.rectangle((x0 + 3, y0 + 4, x1 + 4, y1 + 5), fill=(10, 12, 16, 120))
    # Stone outer body
    draw.rectangle((x0, y0, x1, y1), fill=(94, 96, 102, 255), outline=(28, 30, 34, 255), width=2)
    # Stone mortar highlights
    draw.line((x0 + 2, y0 + 2, x1 - 2, y0 + 2), fill=(134, 138, 146, 220), width=2)
    draw.line((x0 + 2, y0 + 2, x0 + 2, y1 - 2), fill=(124, 128, 136, 200), width=2)
    # Sooty dark flue interior
    pad = max(5, w // 4)
    draw.rectangle((x0 + pad, y0 + pad, x1 - pad, y1 - pad), fill=(18, 18, 22, 255), outline=(52, 54, 58, 255), width=1)


def generate_buildings() -> None:
    # --- building_0: 192x144 Alpine timber cottage (slate-blue/charcoal roof) ---
    def make_b0():
        w, h = 192, 144
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img, "RGBA")
        rng = random.Random(2001)
        m = 12
        # Timber eaves / rafter tails
        d.rectangle((m - 2, m - 2, w - m + 2, h - m + 2), fill=(48, 34, 24, 255), outline=(18, 14, 12, 255), width=2)
        # Top & bottom pitched slopes
        mid_y = h // 2
        draw_shingle_slope(d, m, m, w - m, mid_y, (64, 76, 92), +0.10, rng, 14, 9)
        draw_shingle_slope(d, m, mid_y, w - m, h - m, (52, 62, 76), -0.14, rng, 14, 9)
        # Timber gable trim & ridge beam
        d.rectangle((m - 2, m - 2, m + 4, h - m + 2), fill=(66, 48, 34, 255), outline=(22, 16, 12, 255))
        d.rectangle((w - m - 4, m - 2, w - m + 2, h - m + 2), fill=(66, 48, 34, 255), outline=(22, 16, 12, 255))
        d.rectangle((m - 3, mid_y - 4, w - m + 3, mid_y + 4), fill=(76, 56, 40, 255), outline=(24, 18, 14, 255), width=1)
        d.line((m - 2, mid_y - 2, w - m + 2, mid_y - 2), fill=(116, 92, 68, 220), width=2)
        draw_stone_chimney(d, w - 42, 44, 24, 22)
        return add_drop_shadow(img, offset=(6, 7), blur=5.0, alpha=145)

    # --- building_1: 240x168 Larger village barn/tavern (weathered dark-red/brown roof + dormer) ---
    def make_b1():
        w, h = 240, 168
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img, "RGBA")
        rng = random.Random(2002)
        m = 13
        d.rectangle((m - 2, m - 2, w - m + 2, h - m + 2), fill=(46, 30, 22, 255), outline=(18, 12, 10, 255), width=2)
        mid_y = h // 2
        draw_shingle_slope(d, m, m, w - m, mid_y, (108, 56, 44), +0.10, rng, 14, 9)
        draw_shingle_slope(d, m, mid_y, w - m, h - m, (88, 46, 36), -0.14, rng, 14, 9)
        # Side & ridge beams
        d.rectangle((m - 2, m - 2, m + 5, h - m + 2), fill=(64, 44, 30, 255), outline=(22, 14, 10, 255))
        d.rectangle((w - m - 5, m - 2, w - m + 2, h - m + 2), fill=(64, 44, 30, 255), outline=(22, 14, 10, 255))
        d.rectangle((m - 3, mid_y - 5, w - m + 3, mid_y + 5), fill=(78, 54, 38, 255), outline=(24, 16, 12, 255))
        d.line((m - 2, mid_y - 3, w - m + 2, mid_y - 3), fill=(122, 88, 62, 220), width=2)

        # Cross-gable dormer on lower slope
        dx0, dx1 = w // 2 - 28, w // 2 + 28
        dy0, dy1 = mid_y + 2, h - m + 4
        d.rectangle((dx0 + 3, dy0 + 3, dx1 + 4, dy1 + 3), fill=(12, 10, 12, 110))
        d.rectangle((dx0, dy0, dx1, dy1), fill=(52, 34, 24, 255), outline=(20, 14, 10, 255), width=2)
        draw_shingle_slope(d, dx0 + 2, dy0 + 2, w // 2, dy1 - 2, (112, 60, 48), +0.08, rng, 10, 8)
        draw_shingle_slope(d, w // 2, dy0 + 2, dx1 - 2, dy1 - 2, (84, 44, 34), -0.14, rng, 10, 8)
        d.rectangle((w // 2 - 3, dy0, w // 2 + 3, dy1), fill=(76, 52, 36, 255), outline=(22, 14, 10, 255))

        draw_stone_chimney(d, 54, 48, 28, 26)
        return add_drop_shadow(img, offset=(6, 8), blur=5.5, alpha=150)

    # --- building_2: 160x160 Square stone watchtower / chapel roof ---
    def make_b2():
        w, h = 160, 160
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img, "RGBA")
        rng = random.Random(2003)
        m = 14
        cx, cy = w // 2, h // 2
        # Stone parapet base peeking out at corners
        d.rectangle((m - 4, m - 4, w - m + 4, h - m + 4), fill=(86, 90, 96, 255), outline=(24, 26, 30, 255), width=2)
        # 4 steep pyramidal roof facets
        top_poly = [(m, m), (w - m, m), (cx, cy)]
        left_poly = [(m, m), (m, h - m), (cx, cy)]
        bot_poly = [(m, h - m), (w - m, h - m), (cx, cy)]
        right_poly = [(w - m, m), (w - m, h - m), (cx, cy)]

        d.polygon(top_poly, fill=(76, 84, 96, 255))
        d.polygon(left_poly, fill=(64, 72, 84, 255))
        d.polygon(right_poly, fill=(48, 54, 64, 255))
        d.polygon(bot_poly, fill=(38, 44, 52, 255))

        # Concentric shingle tier lines
        for inset in range(m + 8, cx - 14, 8):
            c_top = (92, 102, 116, 140)
            c_bot = (24, 28, 34, 170)
            d.line((inset, inset, w - inset, inset), fill=c_top, width=1)
            d.line((inset, inset, inset, h - inset), fill=c_top, width=1)
            d.line((inset, h - inset, w - inset, h - inset), fill=c_bot, width=1)
            d.line((w - inset, inset, w - inset, h - inset), fill=c_bot, width=1)

        # Heavy hip ridges
        for px, py in ((m, m), (w - m, m), (m, h - m), (w - m, h - m)):
            d.line((px, py, cx, cy), fill=(30, 34, 40, 255), width=5)
            d.line((px, py, cx, cy), fill=(96, 104, 116, 210), width=2)

        # Central wooden belfry peak
        bw = 22
        d.rectangle((cx - bw + 3, cy - bw + 4, cx + bw + 3, cy + bw + 4), fill=(10, 12, 16, 120))
        d.rectangle((cx - bw, cy - bw, cx + bw, cy + bw), fill=(72, 54, 40, 255), outline=(22, 16, 12, 255), width=2)
        d.polygon([(cx - bw, cy - bw), (cx + bw, cy - bw), (cx, cy)], fill=(86, 66, 50, 255))
        d.polygon([(cx - bw, cy + bw), (cx + bw, cy + bw), (cx, cy)], fill=(50, 36, 26, 255))
        # Verdigris finial cap
        draw_ellipse_c(d, cx, cy, 5, 5, fill=(88, 134, 118, 255), outline=(24, 36, 32, 255), width=1)
        draw_ellipse_c(d, cx - 1, cy - 1, 2, 2, fill=(148, 198, 180, 255))

        return add_drop_shadow(img, offset=(6, 7), blur=5.0, alpha=145)

    save_png(make_b0(), "building_0.png")
    save_png(make_b1(), "building_1.png")
    save_png(make_b2(), "building_2.png")


# =============================================================================
# 5. Foliage & Rocks (Trees, Shrubs, Boulders)
# =============================================================================

def make_pine_tree(size: int, seed: int) -> Image.Image:
    def draw_tree(img, draw, s):
        rng = random.Random(seed)
        cx, cy = (size * s) / 2.0, (size * s) / 2.0
        max_r = size * s * 0.43

        tiers = [
            (1.00, 11, (18, 36, 24, 255), (28, 52, 34, 255)),
            (0.82, 10, (24, 48, 32, 255), (38, 68, 44, 255)),
            (0.64, 9, (32, 62, 42, 255), (52, 88, 58, 255)),
            (0.46, 8, (42, 78, 52, 255), (68, 112, 76, 255)),
            (0.28, 7, (56, 98, 68, 255), (94, 140, 104, 255)),
        ]
        for t_idx, (rad_f, spikes, base_c, hi_c) in enumerate(tiers):
            r_outer = max_r * rad_f
            r_inner = r_outer * 0.54
            base_ang = rng.uniform(0, math.tau)
            pts = []
            for i in range(spikes * 2):
                ang = base_ang + (i * math.pi / spikes) + rng.uniform(-0.08, 0.08)
                r = (r_outer if i % 2 == 0 else r_inner) * rng.uniform(0.90, 1.08)
                # Slight top-left shift on upper tiers for 2.5D top-down depth
                ox = -t_idx * 0.6 * s
                oy = -t_idx * 0.8 * s
                pts.append((cx + ox + math.cos(ang) * r, cy + oy + math.sin(ang) * r))
            draw.polygon(pts, fill=base_c, outline=(12, 22, 16, 235))

            # Moonlight-dusted tips on top-left facing boughs
            for i in range(0, spikes * 2, 2):
                px, py = pts[i]
                if (px - cx) * 0.7 + (py - cy) * 0.7 < r_outer * 0.35:
                    # Draw small needle highlight wedge
                    prev_p = pts[(i - 1) % len(pts)]
                    next_p = pts[(i + 1) % len(pts)]
                    mx1 = (px * 0.65 + prev_p[0] * 0.35, py * 0.65 + prev_p[1] * 0.35)
                    mx2 = (px * 0.65 + next_p[0] * 0.35, py * 0.65 + next_p[1] * 0.35)
                    draw.polygon([(px, py), mx1, mx2], fill=hi_c)

        # Tiny crown tip
        draw_ellipse_c(draw, cx - 2.2 * s, cy - 3.0 * s, 3.2 * s, 3.2 * s, fill=(108, 152, 118, 255))

    img = supersample(size, size, 2, draw_tree)
    return add_drop_shadow(img, offset=(5, 6), blur=5.0, alpha=130)


def make_shrub(size: int, seed: int) -> Image.Image:
    def draw_shrub(img, draw, s):
        rng = random.Random(seed)
        cx, cy = (size * s) / 2.0, (size * s) / 2.0
        base_r = size * s * 0.36
        # Dark leafy base clusters
        for _ in range(10):
            ang = rng.uniform(0, math.tau)
            dist = rng.uniform(0.15, 0.55) * base_r
            rad = rng.uniform(0.35, 0.58) * base_r
            draw_ellipse_c(
                draw,
                cx + math.cos(ang) * dist,
                cy + math.sin(ang) * dist,
                rad,
                rad * rng.uniform(0.85, 1.15),
                fill=(22, 46, 28, 255),
                outline=(12, 24, 16, 220),
                width=max(1, s // 2),
            )
        # Mid & moonlit leaf clusters
        for _ in range(12):
            ang = rng.uniform(0, math.tau)
            dist = rng.uniform(0.0, 0.45) * base_r
            rad = rng.uniform(0.22, 0.38) * base_r
            x = cx + math.cos(ang) * dist - 1.5 * s
            y = cy + math.sin(ang) * dist - 1.5 * s
            col = (56, 94, 58, 245) if (x < cx and y < cy) else (36, 68, 42, 245)
            draw_ellipse_c(draw, x, y, rad, rad, fill=col)
        # Subtle mountain berries
        for _ in range(5):
            ang = rng.uniform(0, math.tau)
            dist = rng.uniform(0.1, 0.52) * base_r
            draw_ellipse_c(
                draw,
                cx + math.cos(ang) * dist,
                cy + math.sin(ang) * dist,
                1.8 * s,
                1.8 * s,
                fill=(158, 52, 62, 235),
            )

    img = supersample(size, size, 2, draw_shrub)
    return add_drop_shadow(img, offset=(3, 4), blur=3.0, alpha=115)


def make_boulder(w: int, h: int, seed: int) -> Image.Image:
    def draw_boulder(img, draw, s):
        rng = random.Random(seed)
        cx, cy = (w * s) / 2.0, (h * s) / 2.0
        rx, ry = w * s * 0.40, h * s * 0.39
        n_verts = 9
        outer = []
        for i in range(n_verts):
            ang = (i / n_verts) * math.tau + rng.uniform(-0.14, 0.14)
            r_scale = rng.uniform(0.84, 1.06)
            outer.append((cx + math.cos(ang) * rx * r_scale, cy + math.sin(ang) * ry * r_scale))

        # Base dark granite body
        draw.polygon(outer, fill=(68, 74, 82, 255), outline=(22, 26, 30, 255))

        # Inner crown ridge for chiseled facets
        inner = [
            (lerp(cx - 3 * s, px, 0.52), lerp(cy - 3 * s, py, 0.52))
            for (px, py) in outer
        ]
        for i in range(n_verts):
            ni = (i + 1) % n_verts
            facet = [outer[i], outer[ni], inner[ni], inner[i]]
            mx = sum(p[0] for p in facet) / 4.0 - cx
            my = sum(p[1] for p in facet) / 4.0 - cy
            # Light from top-left (-0.7, -0.7)
            dot = (-mx * 0.7 - my * 0.7) / max(1.0, math.hypot(mx, my))
            base = 82 + dot * 34 + rng.uniform(-6, 6)
            col = (int(clamp(base - 4, 30, 160)), int(clamp(base, 34, 165)), int(clamp(base + 8, 40, 175)), 255)
            draw.polygon(facet, fill=col, outline=(36, 40, 46, 200))

        # Top flat plateau
        draw.polygon(inner, fill=(104, 110, 120, 255), outline=(58, 64, 72, 210))

        # Organic moss patch clinging to a shaded edge
        mx, my = cx + rx * 0.22, cy + ry * 0.25
        for _ in range(5):
            draw_ellipse_c(
                draw,
                mx + rng.uniform(-6, 6) * s,
                my + rng.uniform(-5, 5) * s,
                rng.uniform(3.5, 6.5) * s,
                rng.uniform(2.5, 5.0) * s,
                fill=(44, 72, 42, 175),
            )

    img = supersample(w, h, 2, draw_boulder)
    return add_drop_shadow(img, offset=(4, 5), blur=4.0, alpha=130)


def generate_foliage_and_rocks() -> None:
    save_png(make_pine_tree(112, 3001), "tree_0.png")
    save_png(make_pine_tree(128, 3002), "tree_1.png")
    save_png(make_pine_tree(96, 3003), "tree_2.png")
    save_png(make_shrub(56, 3101), "shrub_0.png")
    save_png(make_shrub(64, 3102), "shrub_1.png")
    save_png(make_boulder(72, 72, 3201), "boulder_0.png")
    save_png(make_boulder(96, 84, 3202), "boulder_1.png")


# =============================================================================
# 6. Props & Pickups
# =============================================================================

def make_crate(damaged: bool) -> Image.Image:
    def draw_crate(img, draw, s):
        m = 4 * s
        w = h = 48 * s
        outline = (24, 16, 10, 255)
        wood_bg = (96, 66, 40, 255)
        wood_frame = (118, 82, 48, 255)
        wood_hi = (146, 106, 66, 255)
        wood_sh = (64, 42, 24, 255)

        # Base box
        draw.rectangle((m, m, w - m, h - m), fill=wood_bg, outline=outline, width=s)
        # Inner planks
        for py in range(m + 6 * s, h - m - 4 * s, 7 * s):
            draw.line((m + 4 * s, py, w - m - 4 * s, py), fill=wood_sh, width=s)

        # Diagonal cross-brace
        draw.line((m + 5 * s, m + 5 * s, w - m - 5 * s, h - m - 5 * s), fill=outline, width=7 * s)
        draw.line((m + 5 * s, m + 5 * s, w - m - 5 * s, h - m - 5 * s), fill=wood_frame, width=5 * s)
        draw.line((m + 6 * s, m + 4 * s, w - m - 4 * s, h - m - 6 * s), fill=wood_hi, width=s)

        # Outer mitered frame
        bw = 5 * s
        draw.rectangle((m, m, w - m, m + bw), fill=wood_frame, outline=outline, width=s)
        draw.rectangle((m, h - m - bw, w - m, h - m), fill=wood_frame, outline=outline, width=s)
        draw.rectangle((m, m, m + bw, h - m), fill=wood_frame, outline=outline, width=s)
        draw.rectangle((w - m - bw, m, w - m, h - m), fill=wood_frame, outline=outline, width=s)
        # Top-left frame highlight
        draw.line((m + s, m + s, w - m - s, m + s), fill=wood_hi, width=s)
        draw.line((m + s, m + s, m + s, h - m - s), fill=wood_hi, width=s)

        # Iron corner nails
        for nx in (m + 2.5 * s, w - m - 2.5 * s):
            for ny in (m + 2.5 * s, h - m - 2.5 * s):
                draw_ellipse_c(draw, nx, ny, 1.5 * s, 1.5 * s, fill=(58, 62, 68, 255), outline=(18, 20, 22, 255))

        if damaged:
            # Jagged splintered cracks and dark broken hole
            hole = [
                (19 * s, 16 * s),
                (30 * s, 14 * s),
                (34 * s, 24 * s),
                (27 * s, 32 * s),
                (17 * s, 28 * s),
            ]
            draw.polygon(hole, fill=(22, 15, 10, 255), outline=(44, 28, 16, 255))
            # Jagged cracks radiating outward
            draw.line((19 * s, 16 * s, 10 * s, 10 * s), fill=(20, 14, 10, 255), width=2 * s)
            draw.line((30 * s, 14 * s, 38 * s, 9 * s), fill=(20, 14, 10, 255), width=2 * s)
            draw.line((27 * s, 32 * s, 36 * s, 39 * s), fill=(20, 14, 10, 255), width=2 * s)
            # Exposed pale wood splinters
            draw.polygon([(19 * s, 16 * s), (23 * s, 19 * s), (20 * s, 22 * s)], fill=(176, 134, 86, 255))
            draw.polygon([(34 * s, 24 * s), (29 * s, 25 * s), (31 * s, 29 * s)], fill=(176, 134, 86, 255))

    img = supersample(48, 48, 2, draw_crate)
    return add_drop_shadow(img, offset=(2, 3), blur=2.5, alpha=115)


def make_torch_sheet() -> Image.Image:
    sheet = Image.new("RGBA", (48 * 4, 48), (0, 0, 0, 0))
    for i in range(4):
        def draw_t(img, draw, s, frame=i):
            cx, cy = 24 * s, 24 * s
            rng = random.Random(4000 + frame * 19)
            # Warm ambient glow halo
            draw_ellipse_c(draw, cx, cy, 19 * s, 19 * s, fill=(255, 140, 32, 48))
            draw_ellipse_c(draw, cx, cy, 14 * s, 14 * s, fill=(255, 175, 55, 72))

            # Iron brazier ring & crossbars
            draw_ellipse_c(draw, cx, cy, 11 * s, 11 * s, fill=(36, 38, 44, 255), outline=(14, 15, 18, 255), width=s)
            draw_ellipse_c(draw, cx, cy, 8.5 * s, 8.5 * s, fill=(58, 22, 12, 255))
            for ang in (0, math.pi / 4, math.pi / 2, 3 * math.pi / 4):
                dx, dy = math.cos(ang) * 11 * s, math.sin(ang) * 11 * s
                draw.line((cx - dx, cy - dy, cx + dx, cy + dy), fill=(48, 52, 58, 255), width=2 * s)

            # Flickering flame tongues
            flicker_x = math.cos(frame * 1.6) * 2.2 * s
            flicker_y = math.sin(frame * 1.9) * 2.2 * s
            rad_scale = 1.0 + 0.14 * math.sin(frame * math.pi * 0.5)

            # Outer deep orange flame
            pts = []
            for k in range(10):
                ang = (k / 10) * math.tau + frame * 0.45
                r = (9.0 if k % 2 == 0 else 5.8) * rad_scale * s * rng.uniform(0.88, 1.15)
                pts.append((cx + flicker_x + math.cos(ang) * r, cy + flicker_y + math.sin(ang) * r))
            draw.polygon(pts, fill=(242, 102, 20, 235))

            # Mid golden flame
            pts2 = []
            for k in range(8):
                ang = (k / 8) * math.tau - frame * 0.5
                r = (6.2 if k % 2 == 0 else 4.0) * rad_scale * s
                pts2.append((cx + flicker_x * 0.7 + math.cos(ang) * r, cy + flicker_y * 0.7 + math.sin(ang) * r))
            draw.polygon(pts2, fill=(255, 198, 56, 245))

            # Hot white-yellow core
            draw_ellipse_c(draw, cx + flicker_x * 0.4, cy + flicker_y * 0.4, 3.2 * s, 3.2 * s, fill=(255, 250, 215, 255))

            # Tiny sparks
            for _ in range(3):
                sx = cx + rng.uniform(-14, 14) * s
                sy = cy + rng.uniform(-14, 14) * s
                draw_ellipse_c(draw, sx, sy, 1.0 * s, 1.0 * s, fill=(255, 224, 120, 220))

        frame_img = supersample(48, 48, 2, draw_t)
        sheet.paste(frame_img, (i * 48, 0))
    return sheet


def make_bullet() -> Image.Image:
    def draw_b(img, draw, s):
        # Soft golden tracer trail
        draw_ellipse_c(draw, 10 * s, 4 * s, 9.5 * s, 3.4 * s, fill=(255, 192, 64, 120))
        draw.polygon(
            [(2 * s, 3 * s), (14 * s, 1.5 * s), (19 * s, 4 * s), (14 * s, 6.5 * s), (2 * s, 5 * s)],
            fill=(255, 226, 120, 255),
        )
        draw.polygon(
            [(6 * s, 3.4 * s), (15 * s, 2.6 * s), (18.5 * s, 4 * s), (15 * s, 5.4 * s), (6 * s, 4.6 * s)],
            fill=(255, 255, 240, 255),
        )
    return supersample(20, 8, 2, draw_b)


def make_pellet() -> Image.Image:
    def draw_p(img, draw, s):
        draw_ellipse_c(draw, 7 * s, 4 * s, 6.5 * s, 3.3 * s, fill=(255, 130, 32, 135))
        draw_ellipse_c(draw, 8.5 * s, 4 * s, 4.8 * s, 2.2 * s, fill=(255, 200, 68, 255))
        draw_ellipse_c(draw, 10.5 * s, 4 * s, 2.4 * s, 1.3 * s, fill=(255, 252, 228, 255))
    return supersample(14, 8, 2, draw_p)


def make_shovel_slash() -> Image.Image:
    """96x128 dramatic crescent melee arc facing right."""
    w, h = 96, 128
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    # Pivot near left-center so arc sweeps cleanly across right half
    px, py = 16.0, 64.0
    dx = xx - px
    dy = yy - py
    r = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)  # -pi..pi, 0 is straight right

    # Angular envelope: spans roughly -1.15 to +1.15 rad, tapered cleanly at tips
    ang_norm = np.abs(ang) / 1.15
    ang_mask = np.clip(1.0 - ang_norm * ang_norm, 0.0, 1.0) ** 1.25

    # Outer crisp steel edge at r ~ 68, motion trail extending inward to r ~ 32
    r_outer = 70.0 - 10.0 * (ang_norm ** 1.6)
    r_inner = 34.0 + 14.0 * (ang_norm ** 1.4)

    in_band = (r >= r_inner) & (r <= r_outer)
    t_rad = np.clip((r - r_inner) / np.maximum(1.0, r_outer - r_inner), 0.0, 1.0)

    # Smooth fade from inner trail to bright outer crescent
    rad_alpha = np.where(in_band, (t_rad ** 1.55) * np.clip((r_outer - r) * 0.45, 0.0, 1.0), 0.0)
    # Extra crisp specular edge near outer rim
    edge = np.exp(-((r - (r_outer - 3.5)) ** 2) / 10.0) * ang_mask

    alpha = np.clip((rad_alpha * 0.72 + edge * 0.65) * ang_mask, 0.0, 1.0)

    arr = np.zeros((h, w, 4), dtype=np.uint8)
    # Cool steel-blue trail transitioning to bright silver-white edge
    arr[..., 0] = np.clip(165 + edge * 90, 0, 255).astype(np.uint8)
    arr[..., 1] = np.clip(195 + edge * 60, 0, 255).astype(np.uint8)
    arr[..., 2] = np.clip(225 + edge * 30, 0, 255).astype(np.uint8)
    arr[..., 3] = np.clip(alpha * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def make_pickup_handgun() -> Image.Image:
    def draw_p(img, draw, s):
        ol = (18, 22, 28, 255)
        # Side-profile handgun
        # Grip
        draw.polygon([(11 * s, 21 * s), (18 * s, 21 * s), (15 * s, 34 * s), (8 * s, 33 * s)], fill=(62, 54, 48, 255), outline=ol)
        # Trigger guard
        draw.arc((16 * s, 20 * s, 24 * s, 28 * s), 0, 180, fill=ol, width=s)
        # Slide & barrel
        draw.rounded_rectangle((10 * s, 13 * s, 36 * s, 22 * s), radius=2 * s, fill=(76, 86, 98, 255), outline=ol, width=s)
        draw.line((12 * s, 15.5 * s, 34 * s, 15.5 * s), fill=(192, 208, 226, 240), width=s)
        # Iron sights
        draw.rectangle((33 * s, 11.5 * s, 35 * s, 13 * s), fill=(210, 220, 232, 255))
    base = supersample(44, 44, 2, draw_p)
    return add_glow_aura(base, (140, 210, 255), blur=4.0, strength=0.85)


def make_pickup_shotgun() -> Image.Image:
    def draw_p(img, draw, s):
        ol = (20, 18, 16, 255)
        # Wooden stock (angled down-left)
        draw.polygon([(5 * s, 26 * s), (17 * s, 21 * s), (18 * s, 26 * s), (6 * s, 33 * s)], fill=(138, 84, 46, 255), outline=ol)
        # Receiver
        draw.rectangle((16 * s, 19 * s, 26 * s, 25 * s), fill=(72, 78, 88, 255), outline=ol, width=s)
        # Long steel barrel + under-tube
        draw.rectangle((25 * s, 19 * s, 44 * s, 22.5 * s), fill=(84, 92, 104, 255), outline=ol, width=max(1, s // 2))
        draw.rectangle((25 * s, 22.5 * s, 39 * s, 25 * s), fill=(58, 64, 72, 255), outline=ol, width=max(1, s // 2))
        # Wooden pump forend
        draw.rounded_rectangle((28 * s, 22 * s, 37 * s, 26 * s), radius=1 * s, fill=(148, 92, 52, 255), outline=ol, width=max(1, s // 2))
        # Metallic top highlight
        draw.line((17 * s, 20 * s, 43 * s, 20 * s), fill=(205, 216, 230, 240), width=max(1, s // 2))
    base = supersample(48, 48, 2, draw_p)
    return add_glow_aura(base, (255, 205, 110), blur=4.0, strength=0.85)


def make_pickup_ammo() -> Image.Image:
    def draw_p(img, draw, s):
        ol = (22, 20, 16, 255)
        draw.rounded_rectangle((6 * s, 8 * s, 30 * s, 28 * s), radius=3 * s, fill=(84, 92, 58, 255), outline=ol, width=s)
        draw.rectangle((6 * s, 8 * s, 30 * s, 13 * s), fill=(108, 118, 76, 255), outline=ol, width=s)
        # Brass cartridge icons
        for bx in (11, 16, 21):
            draw.rectangle((bx * s, 16 * s, (bx + 3) * s, 25 * s), fill=(214, 174, 72, 255), outline=ol, width=max(1, s // 2))
            draw.polygon([((bx) * s, 16 * s), ((bx + 1.5) * s, 13.5 * s), ((bx + 3) * s, 16 * s)], fill=(238, 198, 102, 255))
    base = supersample(36, 36, 2, draw_p)
    return add_glow_aura(base, (245, 208, 96), blur=3.5, strength=0.8)


def make_pickup_shells() -> Image.Image:
    def draw_p(img, draw, s):
        ol = (24, 14, 14, 255)
        draw.rounded_rectangle((6 * s, 8 * s, 30 * s, 28 * s), radius=3 * s, fill=(148, 38, 38, 255), outline=ol, width=s)
        draw.rectangle((6 * s, 8 * s, 30 * s, 13 * s), fill=(182, 52, 48, 255), outline=ol, width=s)
        # Two shotgun shells with brass bases
        for bx in (11, 19):
            draw.rectangle((bx * s, 15 * s, (bx + 5) * s, 22 * s), fill=(216, 66, 56, 255), outline=ol, width=max(1, s // 2))
            draw.rectangle((bx * s, 22 * s, (bx + 5) * s, 25.5 * s), fill=(224, 184, 76, 255), outline=ol, width=max(1, s // 2))
    base = supersample(36, 36, 2, draw_p)
    return add_glow_aura(base, (255, 118, 84), blur=3.5, strength=0.8)


def make_pickup_medkit() -> Image.Image:
    def draw_p(img, draw, s):
        ol = (24, 26, 30, 255)
        # Handle
        draw.rounded_rectangle((13 * s, 5 * s, 25 * s, 11 * s), radius=2 * s, fill=(170, 178, 188, 255), outline=ol, width=s)
        # White case
        draw.rounded_rectangle((5 * s, 9 * s, 33 * s, 33 * s), radius=3 * s, fill=(236, 240, 244, 255), outline=ol, width=s)
        # Subtle shadow bottom
        draw.rectangle((6 * s, 29 * s, 32 * s, 32 * s), fill=(196, 204, 214, 255))
        # Bold red cross
        draw.rectangle((16 * s, 13 * s, 22 * s, 29 * s), fill=(214, 42, 46, 255))
        draw.rectangle((11 * s, 18 * s, 27 * s, 24 * s), fill=(214, 42, 46, 255))
    base = supersample(38, 38, 2, draw_p)
    return add_glow_aura(base, (255, 130, 130), blur=3.5, strength=0.8)


def make_pickup_flashlight() -> Image.Image:
    def draw_p(img, draw, s):
        ol = (16, 18, 22, 255)
        cx, cy = 22 * s, 22 * s
        ang = -math.pi / 4.0
        # Soft yellow light beam hint emerging from lens
        beam = rot_pts([(8 * s, -4 * s), (20 * s, -10 * s), (20 * s, 10 * s), (8 * s, 4 * s)], cx, cy, ang)
        draw.polygon(beam, fill=(255, 240, 145, 95))
        # Knurled metal barrel
        body = rect_poly(-14 * s, -3.5 * s, 20 * s, 7 * s, cx, cy, ang)
        draw.polygon(body, fill=(68, 76, 86, 255), outline=ol)
        # Flared bezel head
        head = rot_pts([(5 * s, -4 * s), (11 * s, -5.5 * s), (11 * s, 5.5 * s), (5 * s, 4 * s)], cx, cy, ang)
        draw.polygon(head, fill=(92, 102, 114, 255), outline=ol)
        # Glowing yellow lens
        lens = rot_pts([(10 * s, -4.5 * s), (12.5 * s, -4.5 * s), (12.5 * s, 4.5 * s), (10 * s, 4.5 * s)], cx, cy, ang)
        draw.polygon(lens, fill=(255, 244, 160, 255))
        # Red power switch dot
        sw = rot_pts([(-2 * s, -1.2 * s), (1 * s, -1.2 * s), (1 * s, 1.2 * s), (-2 * s, 1.2 * s)], cx, cy, ang)
        draw.polygon(sw, fill=(214, 62, 54, 255))
    base = supersample(44, 44, 2, draw_p)
    return add_glow_aura(base, (255, 232, 130), blur=4.0, strength=0.85)


def generate_props_and_pickups() -> None:
    save_png(make_crate(False), "crate.png")
    save_png(make_crate(True), "crate_damaged.png")
    save_png(make_torch_sheet(), "torch_sheet.png")
    save_png(make_bullet(), "bullet.png")
    save_png(make_pellet(), "pellet.png")
    save_png(make_shovel_slash(), "shovel_slash.png")
    save_png(make_pickup_handgun(), "pickup_handgun.png")
    save_png(make_pickup_shotgun(), "pickup_shotgun.png")
    save_png(make_pickup_ammo(), "pickup_ammo.png")
    save_png(make_pickup_shells(), "pickup_shells.png")
    save_png(make_pickup_medkit(), "pickup_medkit.png")
    save_png(make_pickup_flashlight(), "pickup_flashlight.png")


# =============================================================================
# 7. Particles, Seamless Fog Layers & Crosshair
# =============================================================================

def make_particle_soft() -> Image.Image:
    sz = 32
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32)
    c = (sz - 1) / 2.0
    d2 = ((xx - c) ** 2 + (yy - c) ** 2) / ((sz * 0.28) ** 2)
    # Smooth Gaussian fading strictly to 0 at border
    rad = np.hypot(xx - c, yy - c) / (sz * 0.48)
    edge_fade = np.clip(1.0 - rad ** 4, 0.0, 1.0)
    a = np.exp(-d2) * edge_fade
    arr = np.zeros((sz, sz, 4), dtype=np.uint8)
    arr[..., 0] = 255
    arr[..., 1] = 255
    arr[..., 2] = 255
    arr[..., 3] = np.clip(a * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def make_particle_spark() -> Image.Image:
    def draw_s(img, draw, s):
        draw.polygon([(8 * s, 1 * s), (12 * s, 8 * s), (8 * s, 15 * s), (4 * s, 8 * s)], fill=(255, 220, 120, 210))
        draw.polygon([(8 * s, 3 * s), (10.5 * s, 8 * s), (8 * s, 13 * s), (5.5 * s, 8 * s)], fill=(255, 255, 245, 255))
    return supersample(16, 16, 2, draw_s)


def make_particle_wood() -> Image.Image:
    def draw_w(img, draw, s):
        draw.polygon(
            [(1 * s, 5 * s), (5 * s, 2 * s), (15 * s, 4 * s), (12 * s, 8 * s), (3 * s, 7 * s)],
            fill=(136, 92, 52, 255),
            outline=(42, 26, 14, 255),
        )
        draw.line((4 * s, 4 * s, 12 * s, 5 * s), fill=(176, 128, 80, 220), width=max(1, s // 2))
    return supersample(16, 10, 2, draw_w)


def make_particle_dirt() -> Image.Image:
    def draw_d(img, draw, s):
        draw.polygon(
            [(3 * s, 5 * s), (7 * s, 2 * s), (12 * s, 4 * s), (11 * s, 10 * s), (6 * s, 12 * s), (2 * s, 9 * s)],
            fill=(82, 64, 48, 255),
            outline=(36, 26, 18, 255),
        )
        draw_ellipse_c(draw, 6 * s, 5 * s, 2.2 * s, 1.6 * s, fill=(108, 86, 66, 220))
    return supersample(14, 14, 2, draw_d)


def make_particle_bone() -> Image.Image:
    def draw_b(img, draw, s):
        draw.polygon(
            [(2 * s, 3 * s), (13 * s, 2 * s), (14 * s, 6 * s), (9 * s, 8 * s), (2 * s, 7 * s)],
            fill=(232, 226, 212, 255),
            outline=(42, 38, 34, 255),
        )
        draw.line((4 * s, 4 * s, 11 * s, 4 * s), fill=(250, 248, 242, 230), width=max(1, s // 2))
    return supersample(16, 10, 2, draw_b)


def make_particle_blood() -> Image.Image:
    def draw_bl(img, draw, s):
        draw_ellipse_c(draw, 8 * s, 9 * s, 5.2 * s, 5.0 * s, fill=(116, 28, 34, 235), outline=(48, 14, 18, 220))
        draw_ellipse_c(draw, 6.5 * s, 7.5 * s, 2.0 * s, 1.8 * s, fill=(168, 56, 52, 210))
    return supersample(16, 16, 2, draw_bl)


def make_particle_casing() -> Image.Image:
    def draw_c(img, draw, s):
        draw.rectangle((1 * s, 1 * s, 9 * s, 5 * s), fill=(214, 174, 72, 255), outline=(64, 48, 18, 255))
        draw.rectangle((1 * s, 1 * s, 2.5 * s, 5 * s), fill=(180, 140, 52, 255))
        draw.line((2 * s, 2 * s, 8 * s, 2 * s), fill=(252, 230, 142, 240), width=max(1, s // 2))
    return supersample(10, 6, 2, draw_c)


def make_seamless_fog(seed: int, base_grid: int, max_alpha: float, wispy: bool) -> Image.Image:
    sz = 512
    f1 = periodic_fbm(sz, sz, base_grid=base_grid, octaves=5, persistence=0.52, seed=seed)
    if wispy:
        # Domain-warped periodic wisps for foreground tendrils
        wx = periodic_fbm(sz, sz, base_grid=3, octaves=3, persistence=0.5, seed=seed + 101)
        wy = periodic_fbm(sz, sz, base_grid=3, octaves=3, persistence=0.5, seed=seed + 202)
        yy, xx = np.mgrid[0:sz, 0:sz]
        sx = (xx + (wx - 0.5) * 90.0).astype(np.int32) % sz
        sy = (yy + (wy - 0.5) * 55.0).astype(np.int32) % sz
        f2 = f1[sy, sx]
        density = np.clip((f2 - 0.42) / 0.50, 0.0, 1.0) ** 1.45
        rgb = (218, 230, 246)
    else:
        density = np.clip((f1 - 0.34) / 0.58, 0.0, 1.0) ** 1.35
        rgb = (206, 222, 240)

    arr = np.zeros((sz, sz, 4), dtype=np.uint8)
    arr[..., 0] = rgb[0]
    arr[..., 1] = rgb[1]
    arr[..., 2] = rgb[2]
    arr[..., 3] = np.clip(density * max_alpha * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def make_crosshair() -> Image.Image:
    def draw_ch(img, draw, s):
        cx, cy = 18 * s, 18 * s
        ol = (10, 14, 18, 225)
        fg = (242, 248, 255, 245)
        accent = (255, 212, 118, 255)

        # Subtle outer ring
        draw_ellipse_c(draw, cx, cy, 11 * s, 11 * s, outline=ol, width=3 * s)
        draw_ellipse_c(draw, cx, cy, 11 * s, 11 * s, outline=(210, 232, 255, 145), width=s)

        # 4 crisp tactical ticks
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            p0 = (cx + dx * 6 * s, cy + dy * 6 * s)
            p1 = (cx + dx * 15 * s, cy + dy * 15 * s)
            draw.line((p0, p1), fill=ol, width=4 * s)
            draw.line((p0, p1), fill=fg, width=2 * s)

        # Center dot
        draw_ellipse_c(draw, cx, cy, 2.3 * s, 2.3 * s, fill=ol)
        draw_ellipse_c(draw, cx, cy, 1.4 * s, 1.4 * s, fill=accent)

    base = supersample(36, 36, 2, draw_ch)
    return add_glow_aura(base, (180, 225, 255), blur=2.2, strength=0.45)


def generate_particles_and_fx() -> None:
    save_png(make_particle_soft(), "particle_soft.png")
    save_png(make_particle_spark(), "particle_spark.png")
    save_png(make_particle_wood(), "particle_wood.png")
    save_png(make_particle_dirt(), "particle_dirt.png")
    save_png(make_particle_bone(), "particle_bone.png")
    save_png(make_particle_blood(), "particle_blood.png")
    save_png(make_particle_casing(), "particle_casing.png")
    save_png(make_seamless_fog(5001, base_grid=4, max_alpha=0.38, wispy=False), "fog_0.png")
    save_png(make_seamless_fog(5002, base_grid=5, max_alpha=0.30, wispy=True), "fog_1.png")
    save_png(make_crosshair(), "crosshair.png")


# =============================================================================
# Main & Verification
# =============================================================================

EXPECTED_ASSETS = {
    "village_tileset.png": (768, 48),
    "player_shovel.png": (64, 64),
    "player_handgun.png": (64, 64),
    "player_shotgun.png": (64, 64),
    "zombie_sheet.png": (256, 64),
    "skeleton_sheet.png": (256, 64),
    "brute_sheet.png": (320, 80),
    "emerge_mound.png": (256, 64),
    "building_0.png": (192, 144),
    "building_1.png": (240, 168),
    "building_2.png": (160, 160),
    "tree_0.png": (112, 112),
    "tree_1.png": (128, 128),
    "tree_2.png": (96, 96),
    "shrub_0.png": (56, 56),
    "shrub_1.png": (64, 64),
    "boulder_0.png": (72, 72),
    "boulder_1.png": (96, 84),
    "crate.png": (48, 48),
    "crate_damaged.png": (48, 48),
    "torch_sheet.png": (192, 48),
    "bullet.png": (20, 8),
    "pellet.png": (14, 8),
    "shovel_slash.png": (96, 128),
    "pickup_handgun.png": (44, 44),
    "pickup_shotgun.png": (48, 48),
    "pickup_ammo.png": (36, 36),
    "pickup_shells.png": (36, 36),
    "pickup_medkit.png": (38, 38),
    "pickup_flashlight.png": (44, 44),
    "particle_soft.png": (32, 32),
    "particle_spark.png": (16, 16),
    "particle_wood.png": (16, 10),
    "particle_dirt.png": (14, 14),
    "particle_bone.png": (16, 10),
    "particle_blood.png": (16, 16),
    "particle_casing.png": (10, 6),
    "fog_0.png": (512, 512),
    "fog_1.png": (512, 512),
    "crosshair.png": (36, 36),
}


def verify_all() -> None:
    errors = []
    for fname, expected_size in EXPECTED_ASSETS.items():
        path = OUT_DIR / fname
        if not path.exists():
            errors.append(f"MISSING: {fname}")
            continue
        fsize = os.path.getsize(path)
        if fsize == 0:
            errors.append(f"EMPTY: {fname}")
            continue
        with Image.open(path) as im:
            if im.size != expected_size:
                errors.append(f"SIZE MISMATCH {fname}: got {im.size}, expected {expected_size}")
    if errors:
        raise RuntimeError("Asset verification failed:\n" + "\n".join(errors))
    print(f"OK: Verified all {len(EXPECTED_ASSETS)} PNG assets in {OUT_DIR}")


def main() -> None:
    generate_tileset()
    generate_player_sprites()
    generate_enemy_sheets()
    generate_buildings()
    generate_foliage_and_rocks()
    generate_props_and_pickups()
    generate_particles_and_fx()
    verify_all()


if __name__ == "__main__":
    main()
