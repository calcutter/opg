#!/usr/bin/env python3
"""Emit correctly-sized flat placeholder PNGs/WAVs for every manifest entry.

This exists so the game is runnable before the real art/audio generators land.
`gen_art.py` / `gen_audio.py` overwrite these with the real thing.
Run with --missing-only to leave real assets alone.
"""
import json, math, os, struct, sys, wave
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAN = json.load(open(os.path.join(ROOT, "src", "assets.manifest.json")))
ART = os.path.join(ROOT, "public", "assets", "art")
AUD = os.path.join(ROOT, "public", "assets", "audio")
os.makedirs(ART, exist_ok=True); os.makedirs(AUD, exist_ok=True)
MISSING_ONLY = "--missing-only" in sys.argv

P = MAN["palette"]
def hx(c):
    c = c.lstrip("#")
    return tuple(int(c[i:i+2], 16) for i in (0, 2, 4))

def pick(key):
    k = key.lower()
    table = [
        ("tree", "pine_md"), ("pine", "pine_md"), ("shrub", "grass_lt"),
        ("rock", "rock_md"), ("boulder", "rock_lt"), ("stump", "wood_md"),
        ("fence", "wood_lt"), ("hay", "dirt_lt"), ("grave", "rock_lt"),
        ("cart", "wood_md"), ("well", "rock_md"), ("barrel", "wood_md"),
        ("log", "wood_dk"), ("bridge", "wood_lt"), ("building", "roof_md"),
        ("crate", "wood_lt"), ("torch", "fire_md"), ("player", "player_md"),
        ("zombie", "flesh_md"), ("skeleton", "bone_md"), ("brute", "flesh_dk"),
        ("muzzle", "fire_core"), ("slash", "metal_hi"), ("blood", "blood"),
        ("light", "snow_hi"), ("pickup", "ui_accent"), ("icon", "ui_text"),
        ("font", "ui_text"), ("shovel", "metal_md"), ("handgun", "metal_dk"),
        ("shotgun", "metal_dk"), ("flashlight", "ui_accent"), ("bullet", "fire_core"),
        ("pellet", "fire_md"), ("fog", "snow_dk"), ("noise", "path_md"),
        ("moon", "snow_hi"), ("sun", "fire_md"), ("title", "ui_accent"),
        ("panel", "ui_panel"), ("vignette", "night"), ("joy", "ui_edge"),
        ("crosshair", "ui_accent"), ("btn", "ui_edge"), ("ember", "fire_md"),
        ("ground_crack", "dirt_dk"), ("p_spark", "fire_core"), ("p_blood", "blood"),
        ("p_bone", "bone_md"), ("p_wood", "wood_md"), ("p_dirt", "dirt_dk"),
        ("p_smoke", "path_md"), ("p_dust", "path_lt"), ("p_casing", "ui_accent"),
        ("p_leaf", "pine_lt"), ("p_glow", "snow_hi"),
    ]
    for frag, col in table:
        if frag in k:
            return hx(P[col])
    return hx(P["ui_dim"])

def exists(path):
    return MISSING_ONLY and os.path.exists(path)

def flat(key, w, h, alpha=255, label=True):
    path = os.path.join(ART, f"{key}.png")
    if exists(path): return 0
    c = pick(key)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([1, 1, w - 2, h - 2], fill=c + (alpha,),
                outline=tuple(min(255, int(v * 1.5)) for v in c) + (alpha,))
    im.save(path)
    return 1

n = 0
# tileset
ts = MAN["tileset"]
tw, th, cols, rows = ts["tileWidth"], ts["tileHeight"], ts["cols"], ts["rows"]
tpath = os.path.join(ART, "tiles.png")
if not exists(tpath):
    im = Image.new("RGBA", (cols * tw, rows * th), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rowcols = ["grass_md", "dirt_md", "snow_md", "water_md",
               "dirt_lt", "snow_hi", "water_lt", "path_md"]
    for r in range(rows):
        base = hx(P[rowcols[r]])
        for c in range(cols):
            k = 1.0 + ((c % 4) - 1.5) * 0.06
            col = tuple(max(0, min(255, int(v * k))) for v in base)
            d.rectangle([c * tw, r * th, c * tw + tw - 1, r * th + th - 1], fill=col + (255,))
    im.save(tpath); n += 1

for e in MAN["props"] + MAN["images"] + MAN["particles"]["items"]:
    n += flat(e["key"], e["w"], e["h"])

for s in MAN["spritesheets"]:
    path = os.path.join(ART, f"{s['key']}.png")
    if exists(path): continue
    fw, fh, nf = s["frameWidth"], s["frameHeight"], s["frames"]
    cols = s.get("cols") or nf
    rows = math.ceil(nf / cols)
    im = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    base = pick(s["key"])
    for i in range(nf):
        cx, cy = (i % cols) * fw, (i // cols) * fh
        k = 1.0 + (i % 4) * 0.08
        col = tuple(max(0, min(255, int(v * k))) for v in base)
        d.rectangle([cx + 1, cy + 1, cx + fw - 2, cy + fh - 2], fill=col + (255,))
    im.save(path); n += 1

# radial masks need real falloff or lighting looks broken even as a placeholder
for key, size in (("light_radial", 256), ("light_soft", 128)):
    path = os.path.join(ART, f"{key}.png")
    if exists(path): continue
    im = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    px = im.load()
    r = size / 2
    for y in range(size):
        for x in range(size):
            dd = math.hypot(x - r + 0.5, y - r + 0.5) / r
            a = max(0.0, 1.0 - dd)
            px[x, y] = (255, 255, 255, int(255 * a * a))
    im.save(path)

# silent, correctly-named audio so the loader never 404s
def silent_wav(path, dur, sr=44100):
    if exists(path): return
    with wave.open(path, "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(b"\x00\x00" * int(sr * dur))

for a in MAN["audio"]["sfx"]:
    silent_wav(os.path.join(AUD, f"{a['key']}.wav"), min(a["dur"], 0.3))
    n += 1
for m in MAN["audio"]["music"]:
    for ext in ("m4a", "ogg"):
        p = os.path.join(AUD, f"{m['key']}.{ext}")
        if not os.path.exists(p):
            silent_wav(p.replace(ext, "wav"), 1.0)
            os.replace(p.replace("." + ext, ".wav"), p)
    n += 1

print(f"placeholders written: {n}")
