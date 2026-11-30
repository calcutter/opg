#!/usr/bin/env python3
"""Generate the OPG app icon for every platform.

Renders a 1024x1024 icon (dark slate rounded square, amber crescent moon over a
mountain silhouette, bold "OPG" letters) and writes:

  build/icon.png                 1024 px (Linux / electron-builder source)
  build/icon.icns                via `iconutil` (macOS only; skipped elsewhere)
  build/icon.ico                 multi-size Windows icon
  public/favicon.png             64 px
  ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png   (if ios/ exists)
  android/app/src/main/res/mipmap-*/ic_launcher*.png                   (if android/ exists)

Usage:  python3 tools/gen_icons.py          (or: npm run icons)
Requires Pillow.
"""
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIZE = 1024
SS = 4  # supersampling factor for crisp edges

BG_TOP = (24, 30, 46)
BG_BOT = (7, 10, 20)
MOUNT_BACK = (34, 44, 66)
MOUNT_FRONT = (16, 21, 34)
AMBER = (255, 176, 48)
AMBER_GLOW = (255, 150, 30)
TEXT = (240, 232, 210)
TEXT_SHADOW = (0, 0, 0)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def find_font(size):
    candidates = [
        "/System/Library/Fonts/Supplemental/Impact.ttf",
        "/System/Library/Fonts/Supplemental/Arial Black.ttf",
        "/System/Library/Fonts/Supplemental/Futura.ttc",
        "/System/Library/Fonts/HelveticaNeue.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def render_square(size, rounded=True, pad_frac=0.0):
    """Render the icon as an RGBA image. pad_frac shrinks the content for adaptive icons."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    # Background: vertical gradient on a rounded square
    bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    grad = Image.new("RGBA", (1, S))
    for y in range(S):
        grad.putpixel((0, y), lerp(BG_TOP, BG_BOT, y / (S - 1)) + (255,))
    grad = grad.resize((S, S))
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    if rounded:
        md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
    else:
        md.rectangle([0, 0, S - 1, S - 1], fill=255)
    bg.paste(grad, (0, 0), mask)
    img = Image.alpha_composite(img, bg)

    # Content area (shrunk for adaptive foregrounds)
    pad = int(S * pad_frac)
    cx = S / 2

    # Moon glow
    moon_r = S * 0.19
    moon_cx, moon_cy = S * 0.62, S * 0.36
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([moon_cx - moon_r * 1.9, moon_cy - moon_r * 1.9, moon_cx + moon_r * 1.9, moon_cy + moon_r * 1.9],
               fill=AMBER_GLOW + (110,))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.06))
    img = Image.alpha_composite(img, glow)

    # Crescent moon: full disc minus an offset disc
    moon = Image.new("L", (S, S), 0)
    mdraw = ImageDraw.Draw(moon)
    mdraw.ellipse([moon_cx - moon_r, moon_cy - moon_r, moon_cx + moon_r, moon_cy + moon_r], fill=255)
    off = moon_r * 0.45
    mdraw.ellipse([moon_cx - moon_r + off, moon_cy - moon_r - off * 0.6,
                   moon_cx + moon_r + off, moon_cy + moon_r - off * 0.6], fill=0)
    moon_layer = Image.new("RGBA", (S, S), AMBER + (0,))
    moon_layer.putalpha(moon)
    img = Image.alpha_composite(img, moon_layer)

    # Mountains: back ridge and front ridge
    d = ImageDraw.Draw(img)
    base_y = S * 0.70
    back = [(pad, base_y), (S * 0.12, S * 0.52), (S * 0.26, S * 0.60), (S * 0.40, S * 0.44),
            (S * 0.55, S * 0.58), (S * 0.70, S * 0.47), (S * 0.86, S * 0.62), (S - pad, S * 0.55),
            (S - pad, base_y)]
    d.polygon(back, fill=MOUNT_BACK)
    front = [(pad, base_y + S * 0.02), (S * 0.08, S * 0.60), (S * 0.20, S * 0.66), (S * 0.33, S * 0.53),
             (S * 0.47, S * 0.65), (S * 0.62, S * 0.56), (S * 0.78, S * 0.68), (S * 0.92, S * 0.60),
             (S - pad, S * 0.66), (S - pad, base_y + S * 0.02)]
    d.polygon(front, fill=MOUNT_FRONT)
    # Snow caps on front peaks
    for px, py in [(S * 0.33, S * 0.53), (S * 0.62, S * 0.56)]:
        w = S * 0.035
        d.polygon([(px, py), (px - w, py + w * 1.1), (px - w * 0.4, py + w * 0.8), (px, py + w * 1.3),
                   (px + w * 0.4, py + w * 0.8), (px + w, py + w * 1.1)], fill=(205, 205, 220))

    # Ground band
    d.rectangle([0, base_y + S * 0.02, S, S], fill=BG_BOT)
    if rounded:
        # re-apply rounded mask so the ground band doesn't leak outside the corners
        final = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        final.paste(img, (0, 0), mask)
        img = final
        d = ImageDraw.Draw(img)

    # "OPG" letters
    font = find_font(int(S * 0.30))
    text = "OPG"
    bbox = d.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = cx - tw / 2 - bbox[0]
    ty = S * 0.86 - th / 2 - bbox[1] - S * 0.03
    sh = int(S * 0.012)
    d.text((tx + sh, ty + sh), text, font=font, fill=TEXT_SHADOW + (200,))
    d.text((tx, ty), text, font=font, fill=TEXT, stroke_width=int(S * 0.006), stroke_fill=(40, 30, 10))

    return img.resize((size, size), Image.LANCZOS)


def save(img, path, size=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    out = img if size is None or img.size[0] == size else img.resize((size, size), Image.LANCZOS)
    out.save(path, "PNG")
    print("wrote", os.path.relpath(path, ROOT))


def write_icns(master, out_path):
    if shutil.which("iconutil") is None:
        print("iconutil not found; skipping .icns")
        return
    tmp = tempfile.mkdtemp(prefix="opg_iconset_")
    iconset = os.path.join(tmp, "icon.iconset")
    os.makedirs(iconset)
    for base in (16, 32, 128, 256, 512):
        master.resize((base, base), Image.LANCZOS).save(os.path.join(iconset, f"icon_{base}x{base}.png"))
        master.resize((base * 2, base * 2), Image.LANCZOS).save(os.path.join(iconset, f"icon_{base}x{base}@2x.png"))
    subprocess.run(["iconutil", "-c", "icns", iconset, "-o", out_path], check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    print("wrote", os.path.relpath(out_path, ROOT))


def write_ico(master, out_path):
    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    master.resize((256, 256), Image.LANCZOS).save(out_path, format="ICO", sizes=sizes)
    print("wrote", os.path.relpath(out_path, ROOT))


def write_ios(master):
    appiconset = os.path.join(ROOT, "ios", "App", "App", "Assets.xcassets", "AppIcon.appiconset")
    if not os.path.isdir(os.path.dirname(appiconset)):
        print("ios/ project not present; skipping iOS icon")
        return
    os.makedirs(appiconset, exist_ok=True)
    # iOS app icons must be opaque (no alpha) - flatten onto the dark background.
    flat = Image.new("RGB", master.size, BG_BOT)
    flat.paste(master, (0, 0), master)
    # Use a non-rounded square for iOS: the system applies the mask itself.
    sq = render_square(SIZE, rounded=False)
    flat = Image.new("RGB", sq.size, BG_BOT)
    flat.paste(sq, (0, 0), sq)
    name = "AppIcon-512@2x.png"
    flat.save(os.path.join(appiconset, name), "PNG")
    contents = {
        "images": [{"filename": name, "idiom": "universal", "platform": "ios", "size": "1024x1024"}],
        "info": {"author": "xcode", "version": 1},
    }
    with open(os.path.join(appiconset, "Contents.json"), "w") as f:
        json.dump(contents, f, indent=2)
    print("wrote ios AppIcon")


def write_android(master):
    res = os.path.join(ROOT, "android", "app", "src", "main", "res")
    if not os.path.isdir(res):
        print("android/ project not present; skipping Android icons")
        return
    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    # Foreground for adaptive icons: 108dp canvas, content in the inner 72dp safe zone.
    fg_master = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    inner = render_square(int(SIZE * 0.66), rounded=True)
    fg_master.paste(inner, ((SIZE - inner.size[0]) // 2, (SIZE - inner.size[1]) // 2), inner)
    for dens, px in densities.items():
        d = os.path.join(res, f"mipmap-{dens}")
        os.makedirs(d, exist_ok=True)
        save(master, os.path.join(d, "ic_launcher.png"), px)
        # Round variant
        round_img = master.resize((px, px), Image.LANCZOS)
        m = Image.new("L", (px * 4, px * 4), 0)
        ImageDraw.Draw(m).ellipse([0, 0, px * 4 - 1, px * 4 - 1], fill=255)
        m = m.resize((px, px), Image.LANCZOS)
        r = Image.new("RGBA", (px, px), (0, 0, 0, 0))
        r.paste(round_img, (0, 0), m)
        r.save(os.path.join(d, "ic_launcher_round.png"), "PNG")
        fg_px = int(px * 108 / 48)
        save(fg_master, os.path.join(d, "ic_launcher_foreground.png"), fg_px)
    # Background colour for adaptive icons
    values = os.path.join(res, "values")
    os.makedirs(values, exist_ok=True)
    with open(os.path.join(values, "ic_launcher_background.xml"), "w") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
                '    <color name="ic_launcher_background">#070A14</color>\n</resources>\n')
    anydpi = os.path.join(res, "mipmap-anydpi-v26")
    os.makedirs(anydpi, exist_ok=True)
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        with open(os.path.join(anydpi, name), "w") as f:
            f.write('<?xml version="1.0" encoding="utf-8"?>\n'
                    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
                    '    <background android:drawable="@color/ic_launcher_background"/>\n'
                    '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
                    '</adaptive-icon>\n')
    print("wrote android mipmaps")


def main():
    master = render_square(SIZE, rounded=True)
    save(master, os.path.join(ROOT, "build", "icon.png"))
    save(master, os.path.join(ROOT, "public", "favicon.png"), 64)
    save(master, os.path.join(ROOT, "public", "icon.png"), 512)
    write_ico(master, os.path.join(ROOT, "build", "icon.ico"))
    if sys.platform == "darwin":
        write_icns(master, os.path.join(ROOT, "build", "icon.icns"))
    write_ios(master)
    write_android(master)


if __name__ == "__main__":
    main()
