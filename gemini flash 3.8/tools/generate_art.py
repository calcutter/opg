#!/usr/bin/env python3
import os
import math
import random
from PIL import Image, ImageDraw, ImageFilter

ART_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "art")
os.makedirs(ART_DIR, exist_ok=True)

def save_img(img, filename):
    img.save(os.path.join(ART_DIR, filename), "PNG")
    print(f"Saved: {filename}")

# --- TILES (tiles.png - 256x256 tileset containing 16 tiles of 64x64) ---
# Grid: 4x4 tiles of 64x64 each
# Tile 0: Grass normal
# Tile 1: Grass dark / mountain meadow
# Tile 2: Dirt path
# Tile 3: Dirt path edge / gravel
# Tile 4: Cobblestone
# Tile 5: Cobblestone worn
# Tile 6: Stream water center
# Tile 7: Stream water edge with foam
# Tile 8: Bridge wood planks horizontal
# Tile 9: Bridge wood planks vertical
# Tile 10: Wood cabin flooring
# Tile 11: Dark mountain soil
# Tile 12: Sparse grass with rocks
# Tile 13: Water deep
# Tile 14: Cliff / stone trim
# Tile 15: Mud / wet dirt
def gen_tileset():
    w, h = 256, 256
    tile_size = 64
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    for ty in range(4):
        for tx in range(4):
            idx = ty * 4 + tx
            x0 = tx * tile_size
            y0 = ty * tile_size
            x1 = x0 + tile_size
            y1 = y0 + tile_size

            # Base colors and texture
            if idx == 0: # Grass normal
                base = (45, 75, 40, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                # grass tufts
                r = random.Random(idx)
                for _ in range(30):
                    px = x0 + r.randint(4, 58)
                    py = y0 + r.randint(4, 58)
                    shade = (55 + r.randint(-8, 12), 90 + r.randint(-10, 15), 45 + r.randint(-6, 10), 255)
                    draw.line([px, py, px, py - 3], fill=shade, width=1)
            elif idx == 1: # Grass dark / moss
                base = (32, 58, 30, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                r = random.Random(idx)
                for _ in range(40):
                    px = x0 + r.randint(2, 60)
                    py = y0 + r.randint(2, 60)
                    draw.point((px, py), fill=(25, 45, 22, 255))
            elif idx == 2: # Dirt path
                base = (92, 70, 52, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                r = random.Random(idx)
                for _ in range(50):
                    px = x0 + r.randint(2, 60)
                    py = y0 + r.randint(2, 60)
                    g = r.randint(0, 20)
                    draw.point((px, py), fill=(80 + g, 60 + g, 45 + g, 255))
            elif idx == 3: # Gravel path
                base = (80, 68, 58, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                r = random.Random(idx)
                for _ in range(40):
                    px = x0 + r.randint(3, 59)
                    py = y0 + r.randint(3, 59)
                    draw.rectangle([px, py, px+1, py+1], fill=(110 + r.randint(-15, 15), 98, 85, 255))
            elif idx == 4: # Cobblestone
                base = (60, 64, 68, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                # cobblestone grid
                for cy in range(0, 64, 16):
                    offset = 8 if (cy // 16) % 2 == 1 else 0
                    for cx in range(-8, 64, 16):
                        sx = x0 + cx + offset
                        sy = y0 + cy
                        draw.rectangle([sx+1, sy+1, sx+14, sy+14], fill=(75, 80, 85, 255), outline=(45, 48, 52, 255))
            elif idx == 5: # Cobblestone worn / overgrown
                base = (50, 56, 52, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                for cy in range(0, 64, 16):
                    offset = 8 if (cy // 16) % 2 == 1 else 0
                    for cx in range(-8, 64, 16):
                        sx = x0 + cx + offset
                        sy = y0 + cy
                        draw.rectangle([sx+1, sy+1, sx+14, sy+14], fill=(62, 68, 65, 255), outline=(38, 42, 40, 255))
                # moss patches
                r = random.Random(idx)
                for _ in range(20):
                    draw.point((x0 + r.randint(2, 60), y0 + r.randint(2, 60)), fill=(35, 60, 30, 255))
            elif idx == 6: # Stream water center
                base = (30, 70, 110, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                # subtle wave ripples
                for wy in range(8, 60, 12):
                    draw.arc([x0+4, y0+wy, x0+28, y0+wy+6], 180, 360, fill=(45, 95, 140, 255), width=2)
                    draw.arc([x0+34, y0+wy+4, x0+58, y0+wy+10], 180, 360, fill=(45, 95, 140, 255), width=2)
            elif idx == 7: # Stream water foam / edge
                base = (35, 78, 120, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                draw.line([x0, y0+2, x1, y0+2], fill=(130, 180, 220, 255), width=2)
                draw.line([x0, y0+5, x1, y0+5], fill=(70, 120, 170, 255), width=1)
            elif idx == 8: # Wood bridge horizontal
                base = (78, 52, 32, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                # horizontal planks
                for py in range(0, 64, 16):
                    draw.rectangle([x0, y0+py, x1, y0+py+14], fill=(105, 72, 45, 255), outline=(55, 36, 22, 255))
                    draw.line([x0+8, y0+py+4, x0+8, y0+py+10], fill=(40, 26, 16, 255))
                    draw.line([x1-8, y0+py+4, x1-8, y0+py+10], fill=(40, 26, 16, 255))
            elif idx == 9: # Wood bridge vertical
                base = (78, 52, 32, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                # vertical planks
                for px in range(0, 64, 16):
                    draw.rectangle([x0+px, y0, x0+px+14, y1], fill=(105, 72, 45, 255), outline=(55, 36, 22, 255))
            elif idx == 10: # Cabin wood floor
                base = (85, 60, 40, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                for py in range(0, 64, 12):
                    draw.line([x0, y0+py, x1, y0+py], fill=(50, 35, 22, 255), width=1)
            elif idx == 11: # Dark mountain soil / mud
                base = (42, 34, 28, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                r = random.Random(idx)
                for _ in range(40):
                    px = x0 + r.randint(2, 60)
                    py = y0 + r.randint(2, 60)
                    draw.point((px, py), fill=(55, 45, 38, 255))
            elif idx == 12: # Sparse grass / dirt blend
                base = (65, 60, 42, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                r = random.Random(idx)
                for _ in range(25):
                    px = x0 + r.randint(4, 58)
                    py = y0 + r.randint(4, 58)
                    draw.line([px, py, px, py - 3], fill=(48, 75, 40, 255), width=1)
            elif idx == 13: # Deep water
                base = (20, 45, 75, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
            elif idx == 14: # Stone trim / rock wall tile
                base = (45, 48, 52, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)
                for sx in range(0, 64, 16):
                    for sy in range(0, 64, 16):
                        draw.rectangle([x0+sx+1, y0+sy+1, x0+sx+14, y0+sy+14], fill=(65, 70, 75, 255), outline=(32, 34, 38, 255))
            else: # Muddy grass edge
                base = (55, 55, 35, 255)
                draw.rectangle([x0, y0, x1, y1], fill=base)

    save_img(img, "tiles.png")

# --- CHARACTERS ---
def gen_player():
    # 64x64 top down survivor
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Shadow
    draw.ellipse([14, 14, 50, 50], fill=(0, 0, 0, 90))

    # Shoulders / Jacket (dark brown/khaki rugged winter jacket)
    draw.ellipse([16, 20, 48, 44], fill=(70, 52, 38, 255), outline=(42, 30, 22, 255), width=2)

    # Backpack straps
    draw.line([22, 20, 26, 44], fill=(40, 30, 20, 255), width=3)
    draw.line([42, 20, 38, 44], fill=(40, 30, 20, 255), width=3)

    # Head / Cap (survivor wool beanie or cap, facing east / right by default)
    # Beanie: dark charcoal/green
    draw.ellipse([24, 22, 40, 42], fill=(35, 42, 38, 255), outline=(20, 25, 22, 255), width=2)
    # Head / skin peek
    draw.ellipse([34, 26, 42, 38], fill=(225, 185, 150, 255))

    # Hands extended forward (right side, for holding weapon)
    # Left hand
    draw.ellipse([42, 20, 50, 28], fill=(220, 180, 145, 255), outline=(40, 30, 20, 255), width=1)
    # Right hand
    draw.ellipse([42, 36, 50, 44], fill=(220, 180, 145, 255), outline=(40, 30, 20, 255), width=1)

    save_img(img, "player.png")

def gen_zombie():
    # 64x64 decaying undead
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Shadow
    draw.ellipse([14, 14, 50, 50], fill=(0, 0, 0, 90))

    # Torso: ragged rotten jacket
    draw.ellipse([16, 18, 48, 46], fill=(45, 55, 48, 255), outline=(25, 32, 28, 255), width=2)
    # Rotting tears with dried blood
    draw.line([24, 24, 30, 32], fill=(85, 20, 20, 255), width=2)
    draw.line([38, 30, 44, 22], fill=(85, 20, 20, 255), width=2)

    # Head: pale necrotic greenish skin
    draw.ellipse([24, 22, 40, 42], fill=(105, 135, 105, 255), outline=(45, 65, 45, 255), width=2)
    # Eyes: hollow sunken dark sockets with tiny sickly yellow dots
    draw.ellipse([36, 26, 40, 30], fill=(20, 25, 20, 255))
    draw.point((38, 28), fill=(240, 230, 100, 255))
    draw.ellipse([36, 34, 40, 38], fill=(20, 25, 20, 255))
    draw.point((38, 36), fill=(240, 230, 100, 255))

    # Outstretched clutching claw hands
    draw.ellipse([44, 16, 54, 25], fill=(100, 130, 100, 255), outline=(35, 50, 35, 255), width=1)
    draw.ellipse([44, 39, 54, 48], fill=(100, 130, 100, 255), outline=(35, 50, 35, 255), width=1)

    save_img(img, "zombie.png")

def gen_skeleton():
    # 64x64 clattering skeleton
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Shadow
    draw.ellipse([16, 16, 48, 48], fill=(0, 0, 0, 80))

    # Spine and ribs (top down)
    draw.line([20, 32, 42, 32], fill=(210, 205, 195, 255), width=4) # spine
    # Rib curves
    for rx in [24, 28, 32, 36]:
        draw.line([rx, 22, rx, 42], fill=(195, 190, 180, 255), width=3)

    # Skull
    draw.ellipse([26, 24, 42, 40], fill=(230, 225, 215, 255), outline=(140, 135, 125, 255), width=2)
    # Glowing evil red eye sockets
    draw.ellipse([37, 27, 41, 31], fill=(15, 0, 0, 255))
    draw.point((39, 29), fill=(255, 40, 40, 255))
    draw.ellipse([37, 33, 41, 37], fill=(15, 0, 0, 255))
    draw.point((39, 35), fill=(255, 40, 40, 255))

    # Bony reaching arms
    draw.line([30, 18, 48, 16], fill=(215, 210, 200, 255), width=3)
    draw.line([48, 16, 54, 18], fill=(230, 225, 215, 255), width=2)
    draw.line([30, 46, 48, 48], fill=(215, 210, 200, 255), width=3)
    draw.line([48, 48, 54, 46], fill=(230, 225, 215, 255), width=2)

    save_img(img, "skeleton.png")

def gen_brute():
    # 80x80 giant mutated undead
    img = Image.new("RGBA", (80, 80), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Shadow
    draw.ellipse([14, 14, 66, 66], fill=(0, 0, 0, 110))

    # Massive muscular decayed shoulders
    draw.ellipse([16, 16, 64, 64], fill=(60, 75, 65, 255), outline=(30, 40, 35, 255), width=3)
    # Muscle veins & gore
    draw.line([25, 25, 45, 55], fill=(110, 30, 30, 255), width=3)
    draw.line([45, 25, 25, 55], fill=(30, 100, 60, 255), width=2)

    # Head (embedded between massive shoulders)
    draw.ellipse([32, 28, 52, 52], fill=(95, 120, 95, 255), outline=(40, 55, 40, 255), width=2)
    # Glowing toxic orange eye
    draw.ellipse([46, 36, 52, 44], fill=(255, 120, 20, 255))

    # Heavy fists
    draw.ellipse([54, 12, 70, 28], fill=(80, 105, 80, 255), outline=(30, 40, 30, 255), width=2)
    draw.ellipse([54, 52, 70, 68], fill=(80, 105, 80, 255), outline=(30, 40, 30, 255), width=2)

    save_img(img, "brute.png")

def gen_dirt_emerge():
    # 64x64 ground crack / emergence mound
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Outer cracked earth
    draw.ellipse([12, 16, 52, 48], fill=(35, 26, 18, 220), outline=(20, 14, 10, 255), width=2)
    # Inner dark fissure hole
    draw.ellipse([20, 24, 44, 40], fill=(12, 8, 5, 255))
    # Cracks radiating outwards
    draw.line([12, 32, 4, 30], fill=(25, 18, 12, 255), width=2)
    draw.line([52, 32, 60, 35], fill=(25, 18, 12, 255), width=2)
    draw.line([32, 16, 30, 6], fill=(25, 18, 12, 255), width=2)
    draw.line([32, 48, 36, 58], fill=(25, 18, 12, 255), width=2)
    draw.line([22, 20, 15, 14], fill=(25, 18, 12, 255), width=2)
    draw.line([42, 44, 50, 52], fill=(25, 18, 12, 255), width=2)

    save_img(img, "dirt_emerge.png")

# --- WEAPONS & FX ---
def gen_weapons_and_fx():
    # 1. Shovel (48x48)
    img_sh = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_sh)
    # Long wooden shaft
    d.line([8, 24, 34, 24], fill=(130, 88, 55, 255), width=4)
    # Handle grip at rear
    d.rectangle([4, 20, 8, 28], fill=(90, 60, 38, 255), outline=(50, 35, 20, 255))
    # Metal shovel head / spade blade
    d.polygon([(34, 16), (46, 24), (34, 32), (32, 24)], fill=(180, 188, 196, 255), outline=(100, 108, 115, 255))
    d.line([(34, 24), (44, 24)], fill=(225, 235, 245, 255), width=2)
    save_img(img_sh, "shovel.png")

    # 2. Slash swing effect (96x96)
    img_sl = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_sl)
    # Crescent swing arc
    for i in range(12):
        alpha = int(255 * (1 - i / 12))
        radius = 42 - i * 1.5
        d.arc([48 - radius, 48 - radius, 48 + radius, 48 + radius], -60 + i*2, 60 - i*2, fill=(240, 245, 255, alpha), width=3)
    save_img(img_sl, "slash.png")

    # 3. Handgun (36x24)
    img_hg = Image.new("RGBA", (36, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_hg)
    # Grip
    d.rectangle([8, 10, 16, 20], fill=(45, 45, 48, 255), outline=(20, 20, 22, 255))
    # Slide / barrel
    d.rectangle([8, 6, 32, 12], fill=(85, 90, 95, 255), outline=(40, 42, 45, 255))
    # Highlight
    d.line([10, 7, 30, 7], fill=(150, 160, 170, 255), width=1)
    save_img(img_hg, "handgun.png")

    # 4. Shotgun (52x24)
    img_sg = Image.new("RGBA", (52, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_sg)
    # Wooden buttstock
    d.polygon([(4, 10), (16, 8), (18, 16), (4, 16)], fill=(120, 75, 45, 255), outline=(60, 35, 20, 255))
    # Receiver
    d.rectangle([16, 8, 26, 14], fill=(50, 55, 60, 255), outline=(25, 28, 30, 255))
    # Metal barrel
    d.rectangle([26, 8, 48, 12], fill=(95, 100, 105, 255), outline=(40, 42, 45, 255))
    # Pump grip under barrel
    d.rectangle([30, 12, 40, 15], fill=(130, 85, 50, 255), outline=(60, 35, 20, 255))
    save_img(img_sg, "shotgun.png")

    # 5. Bullet (16x16)
    img_b = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_b)
    d.line([2, 8, 14, 8], fill=(255, 230, 120, 255), width=3)
    d.ellipse([10, 6, 15, 10], fill=(255, 255, 220, 255))
    save_img(img_b, "bullet.png")

    # 6. Pellet (12x12)
    img_p = Image.new("RGBA", (12, 12), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_p)
    d.ellipse([3, 3, 9, 9], fill=(255, 180, 60, 255), outline=(255, 80, 20, 255))
    d.point((6, 6), fill=(255, 255, 220, 255))
    save_img(img_p, "pellet.png")

    # 7. Muzzle Flash (32x32)
    img_mf = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_mf)
    # Bright burst
    d.polygon([(16, 4), (19, 13), (28, 16), (19, 19), (16, 28), (13, 19), (4, 16), (13, 13)], fill=(255, 240, 150, 255))
    d.polygon([(16, 8), (18, 14), (24, 16), (18, 18), (16, 24), (14, 18), (8, 16), (14, 14)], fill=(255, 255, 255, 255))
    save_img(img_mf, "muzzle_flash.png")

# --- PROPS & PICKUPS ---
def gen_props_and_pickups():
    # 1. Crate (48x48)
    img_cr = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_cr)
    # Drop shadow
    d.rectangle([2, 4, 46, 46], fill=(0, 0, 0, 70))
    # Wood base
    d.rectangle([2, 2, 44, 44], fill=(145, 102, 65, 255), outline=(75, 50, 30, 255), width=2)
    # Wood planks
    d.line([2, 16, 44, 16], fill=(95, 65, 40, 255), width=2)
    d.line([2, 30, 44, 30], fill=(95, 65, 40, 255), width=2)
    # Diagonal braces
    d.line([4, 4, 42, 42], fill=(120, 82, 50, 255), width=3)
    d.line([4, 42, 42, 4], fill=(120, 82, 50, 255), width=3)
    # Iron corner brackets
    for cx in [2, 36]:
        for cy in [2, 36]:
            d.rectangle([cx, cy, cx+8, cy+8], fill=(65, 70, 75, 255), outline=(35, 38, 40, 255))
    save_img(img_cr, "crate.png")

    # 2. Barrel (40x40)
    img_bar = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_bar)
    d.ellipse([2, 4, 38, 38], fill=(0, 0, 0, 70))
    d.ellipse([2, 2, 38, 38], fill=(130, 90, 55, 255), outline=(70, 45, 25, 255), width=2)
    # Iron hoops
    d.ellipse([6, 6, 34, 34], outline=(60, 65, 70, 255), width=3)
    d.ellipse([12, 12, 28, 28], outline=(100, 70, 40, 255), width=2)
    save_img(img_bar, "barrel.png")

    # 3. Torch (32x48)
    img_tc = Image.new("RGBA", (32, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_tc)
    # Shadow
    d.ellipse([8, 38, 24, 46], fill=(0, 0, 0, 80))
    # Wooden pole
    d.rectangle([14, 16, 18, 42], fill=(100, 68, 42, 255), outline=(55, 35, 20, 255))
    # Iron sconce / brazier bowl
    d.polygon([(10, 14), (22, 14), (18, 20), (14, 20)], fill=(75, 80, 85, 255), outline=(40, 42, 45, 255))
    # Flame (layered teardrop/polygon)
    d.polygon([(16, 2), (23, 10), (20, 16), (12, 16), (9, 10)], fill=(255, 120, 20, 255))
    d.polygon([(16, 5), (20, 11), (18, 15), (14, 15), (12, 11)], fill=(255, 220, 50, 255))
    d.polygon([(16, 8), (18, 12), (16, 15), (14, 12)], fill=(255, 255, 220, 255))
    save_img(img_tc, "torch.png")

    # 4. Flashlight pickup (40x40)
    img_fl = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_fl)
    # Pulsing glow ring
    d.ellipse([2, 2, 38, 38], fill=(255, 230, 80, 40), outline=(255, 230, 80, 180), width=2)
    # Flashlight body
    d.rectangle([10, 16, 26, 24], fill=(45, 50, 55, 255), outline=(20, 22, 25, 255))
    # Flashlight head / lens
    d.polygon([(26, 13), (32, 10), (32, 30), (26, 27)], fill=(80, 90, 100, 255), outline=(30, 35, 40, 255))
    d.line([32, 12, 32, 28], fill=(255, 255, 200, 255), width=2)
    save_img(img_fl, "pickup_flashlight.png")

    # 5. Handgun pickup (40x40)
    img_phg = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_phg)
    d.ellipse([2, 2, 38, 38], fill=(80, 200, 255, 40), outline=(80, 200, 255, 180), width=2)
    d.rectangle([12, 18, 18, 26], fill=(40, 45, 50, 255))
    d.rectangle([12, 14, 28, 20], fill=(90, 100, 110, 255))
    save_img(img_phg, "pickup_handgun.png")

    # 6. Shotgun pickup (40x40)
    img_psg = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_psg)
    d.ellipse([2, 2, 38, 38], fill=(255, 140, 50, 40), outline=(255, 140, 50, 180), width=2)
    d.polygon([(8, 22), (16, 18), (18, 24), (8, 26)], fill=(120, 75, 45, 255))
    d.rectangle([16, 17, 32, 21], fill=(85, 90, 95, 255))
    save_img(img_psg, "pickup_shotgun.png")

    # 7. Ammo pickup (36x36)
    img_am = Image.new("RGBA", (36, 36), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_am)
    d.ellipse([2, 2, 34, 34], fill=(120, 220, 80, 40), outline=(120, 220, 80, 180), width=2)
    d.rectangle([8, 10, 28, 26], fill=(60, 80, 50, 255), outline=(35, 48, 28, 255), width=2)
    # Bullet icon
    d.rectangle([15, 14, 21, 22], fill=(240, 200, 60, 255))
    save_img(img_am, "pickup_ammo.png")

    # 8. Health pickup (36x36)
    img_hp = Image.new("RGBA", (36, 36), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_hp)
    d.ellipse([2, 2, 34, 34], fill=(255, 80, 80, 40), outline=(255, 80, 80, 180), width=2)
    d.rectangle([8, 10, 28, 26], fill=(235, 240, 245, 255), outline=(160, 170, 180, 255), width=2)
    # Red cross
    d.rectangle([16, 13, 20, 23], fill=(225, 40, 40, 255))
    d.rectangle([13, 16, 23, 20], fill=(225, 40, 40, 255))
    save_img(img_hp, "pickup_health.png")

# --- SCENERY & STRUCTURES ---
def gen_scenery():
    # 1. Pine Tree 1 (96x128)
    img_p1 = Image.new("RGBA", (96, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_p1)
    # Shadow
    d.ellipse([16, 90, 80, 122], fill=(0, 0, 0, 95))
    # Trunk
    d.rectangle([43, 85, 53, 115], fill=(70, 45, 25, 255), outline=(40, 25, 15, 255))
    # Foliage tiers (bottom to top)
    tiers = [
        ([(12, 92), (84, 92), (48, 62)], (25, 55, 30, 255), (15, 38, 20, 255)),
        ([(18, 72), (78, 72), (48, 45)], (32, 68, 38, 255), (20, 48, 25, 255)),
        ([(24, 52), (72, 52), (48, 28)], (38, 80, 44, 255), (25, 55, 30, 255)),
        ([(30, 32), (66, 32), (48, 10)], (45, 95, 52, 255), (30, 65, 36, 255)),
    ]
    for poly, fill_col, out_col in tiers:
        d.polygon(poly, fill=fill_col, outline=out_col, width=2)
    save_img(img_p1, "tree_pine_1.png")

    # 2. Pine Tree 2 (80x112)
    img_p2 = Image.new("RGBA", (80, 112), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_p2)
    d.ellipse([14, 78, 66, 106], fill=(0, 0, 0, 95))
    d.rectangle([36, 75, 44, 100], fill=(65, 40, 22, 255))
    tiers2 = [
        ([(10, 80), (70, 80), (40, 52)], (22, 50, 28, 255)),
        ([(16, 60), (64, 60), (40, 35)], (30, 65, 35, 255)),
        ([(22, 42), (58, 42), (40, 16)], (40, 85, 46, 255)),
    ]
    for poly, col in tiers2:
        d.polygon(poly, fill=col, outline=(15, 35, 18, 255), width=2)
    save_img(img_p2, "tree_pine_2.png")

    # 3. Dead Tree (80x96)
    img_dt = Image.new("RGBA", (80, 96), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_dt)
    d.ellipse([16, 72, 64, 92], fill=(0, 0, 0, 80))
    # Gnarled trunk and branches
    d.line([(40, 85), (40, 50), (28, 30), (16, 18)], fill=(45, 38, 32, 255), width=6)
    d.line([(40, 50), (52, 32), (64, 20)], fill=(45, 38, 32, 255), width=5)
    d.line([(28, 30), (34, 18)], fill=(45, 38, 32, 255), width=3)
    d.line([(52, 32), (46, 16)], fill=(45, 38, 32, 255), width=3)
    save_img(img_dt, "tree_dead.png")

    # 4. Shrub (48x48)
    img_sh = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_sh)
    d.ellipse([4, 20, 44, 44], fill=(0, 0, 0, 70))
    d.ellipse([4, 8, 44, 42], fill=(38, 68, 34, 255), outline=(22, 42, 20, 255), width=2)
    d.ellipse([10, 12, 38, 36], fill=(50, 85, 44, 255))
    save_img(img_sh, "shrub.png")

    # 5. Large Boulder (80x72)
    img_bl = Image.new("RGBA", (80, 72), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_bl)
    d.ellipse([4, 30, 76, 68], fill=(0, 0, 0, 85))
    d.polygon([(12, 40), (24, 18), (56, 14), (72, 36), (64, 58), (20, 60)], fill=(85, 90, 95, 255), outline=(48, 52, 56, 255), width=3)
    # Highlight facets & moss
    d.polygon([(26, 20), (54, 16), (48, 35), (28, 38)], fill=(110, 115, 122, 255))
    d.polygon([(14, 42), (24, 28), (28, 45)], fill=(55, 75, 45, 255)) # moss
    save_img(img_bl, "boulder_large.png")

    # 6. Small Boulder (48x40)
    img_bs = Image.new("RGBA", (48, 40), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_bs)
    d.ellipse([4, 16, 44, 36], fill=(0, 0, 0, 80))
    d.polygon([(8, 22), (18, 8), (34, 10), (42, 24), (32, 34), (12, 32)], fill=(90, 95, 100, 255), outline=(50, 54, 58, 255), width=2)
    d.polygon([(18, 10), (32, 12), (28, 22), (16, 20)], fill=(115, 122, 128, 255))
    save_img(img_bs, "boulder_small.png")

    # 7. Cabin (180x160)
    img_cb = Image.new("RGBA", (180, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_cb)
    # Shadow
    d.rectangle([10, 20, 175, 155], fill=(0, 0, 0, 95))
    # Main roof (peaked shingle roof)
    d.rectangle([10, 10, 170, 145], fill=(115, 65, 45, 255), outline=(65, 35, 22, 255), width=4)
    # Roof ridge
    d.line([10, 77, 170, 77], fill=(145, 85, 60, 255), width=5)
    # Shingle rows
    for sy in range(20, 140, 15):
        if sy != 75:
            d.line([10, sy, 170, sy], fill=(85, 48, 32, 255), width=2)
    # Stone Chimney
    d.rectangle([130, 25, 152, 45], fill=(80, 85, 90, 255), outline=(45, 48, 52, 255), width=2)
    # Front porch canopy
    d.rectangle([55, 140, 125, 155], fill=(90, 55, 35, 255), outline=(50, 30, 18, 255), width=2)
    save_img(img_cb, "cabin.png")

    # 8. Barn (220x180)
    img_bn = Image.new("RGBA", (220, 180), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_bn)
    d.rectangle([10, 20, 215, 175], fill=(0, 0, 0, 95))
    # Red barn roof
    d.rectangle([10, 10, 210, 165], fill=(135, 42, 38, 255), outline=(75, 20, 18, 255), width=4)
    # Center ridge
    d.line([10, 87, 210, 87], fill=(170, 60, 52, 255), width=6)
    # Slats
    for sy in range(22, 160, 18):
        d.line([10, sy, 210, sy], fill=(100, 30, 26, 255), width=2)
    # Double door overhang
    d.rectangle([75, 158, 145, 175], fill=(90, 55, 35, 255), outline=(50, 30, 18, 255), width=2)
    save_img(img_bn, "barn.png")

    # 9. Chapel / Church (190x190)
    img_ch = Image.new("RGBA", (190, 190), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_ch)
    d.rectangle([10, 20, 185, 185], fill=(0, 0, 0, 100))
    # Stone slate roof
    d.rectangle([10, 10, 180, 175], fill=(70, 75, 82, 255), outline=(40, 44, 48, 255), width=4)
    d.line([10, 92, 180, 92], fill=(95, 100, 110, 255), width=5)
    # Cross at west end
    d.line([30, 92, 50, 92], fill=(220, 200, 120, 255), width=4)
    d.line([38, 82, 38, 102], fill=(220, 200, 120, 255), width=4)
    # Small bell tower steeple in center
    d.rectangle([80, 75, 110, 110], fill=(55, 60, 65, 255), outline=(30, 34, 38, 255), width=2)
    d.ellipse([88, 83, 102, 97], fill=(210, 190, 90, 255)) # bell
    save_img(img_ch, "chapel.png")

    # 10. Shed (100x100)
    img_sd = Image.new("RGBA", (100, 100), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_sd)
    d.rectangle([6, 12, 96, 96], fill=(0, 0, 0, 90))
    d.rectangle([6, 6, 92, 90], fill=(100, 68, 48, 255), outline=(55, 36, 25, 255), width=3)
    d.line([6, 48, 92, 48], fill=(130, 88, 62, 255), width=4)
    save_img(img_sd, "shed.png")

    # 11. Fence Horizontal (64x24)
    img_fh = Image.new("RGBA", (64, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_fh)
    d.line([2, 8, 62, 8], fill=(110, 75, 48, 255), width=3)
    d.line([2, 16, 62, 16], fill=(110, 75, 48, 255), width=3)
    for px in [4, 32, 60]:
        d.rectangle([px-3, 4, px+3, 20], fill=(135, 95, 60, 255), outline=(65, 42, 25, 255))
    save_img(img_fh, "fence_h.png")

    # 12. Fence Vertical (24x64)
    img_fv = Image.new("RGBA", (24, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_fv)
    d.line([8, 2, 8, 62], fill=(110, 75, 48, 255), width=3)
    d.line([16, 2, 16, 62], fill=(110, 75, 48, 255), width=3)
    for py in [4, 32, 60]:
        d.rectangle([4, py-3, 20, py+3], fill=(135, 95, 60, 255), outline=(65, 42, 25, 255))
    save_img(img_fv, "fence_v.png")

    # 13. Well (64x64)
    img_wl = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_wl)
    d.ellipse([4, 6, 60, 62], fill=(0, 0, 0, 85))
    d.ellipse([4, 4, 60, 60], fill=(85, 90, 95, 255), outline=(45, 48, 52, 255), width=4)
    d.ellipse([14, 14, 50, 50], fill=(18, 35, 55, 255), outline=(30, 32, 35, 255), width=2)
    # Wooden roof beam across
    d.rectangle([6, 28, 58, 36], fill=(115, 78, 48, 255), outline=(60, 38, 22, 255))
    save_img(img_wl, "well.png")

    # 14. Haystack (64x64)
    img_hs = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_hs)
    d.ellipse([4, 6, 60, 62], fill=(0, 0, 0, 75))
    d.ellipse([4, 4, 60, 60], fill=(185, 155, 55, 255), outline=(125, 100, 32, 255), width=3)
    d.ellipse([12, 12, 52, 52], fill=(215, 185, 75, 255))
    save_img(img_hs, "haystack.png")

# --- LIGHTING MASKS & ATMOSPHERE ---
def gen_lighting():
    # 1. Torch radial light (256x256)
    img_tl = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    center = 128
    radius = 120
    for y in range(256):
        for x in range(256):
            dist = math.hypot(x - center, y - center)
            if dist <= radius:
                # Quadratic falloff
                factor = 1.0 - (dist / radius)
                factor = factor * factor
                alpha = int(255 * factor)
                # Warm orange/amber torchlight
                img_tl.putpixel((x, y), (255, 175, 70, alpha))
    save_img(img_tl, "light_torch.png")

    # 2. Player radial light (220x220)
    img_pl = Image.new("RGBA", (220, 220), (0, 0, 0, 0))
    center = 110
    radius = 100
    for y in range(220):
        for x in range(220):
            dist = math.hypot(x - center, y - center)
            if dist <= radius:
                factor = 1.0 - (dist / radius)
                factor = factor * factor
                alpha = int(240 * factor)
                # Soft neutral lantern glow
                img_pl.putpixel((x, y), (230, 240, 255, alpha))
    save_img(img_pl, "light_player.png")

    # 3. Flashlight cone (512x512)
    # Origin at (64, 256), pointing +X (0 deg angle)
    img_fl = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    ox, oy = 64, 256
    max_range = 420.0
    half_angle = math.radians(32.0) # 64-degree wide beam

    for y in range(512):
        for x in range(ox, 512):
            dx = x - ox
            dy = y - oy
            dist = math.hypot(dx, dy)
            if 0 < dist <= max_range:
                angle = abs(math.atan2(dy, dx))
                if angle <= half_angle:
                    # Radial falloff
                    dist_factor = 1.0 - (dist / max_range)
                    # Angular falloff
                    angle_factor = math.cos((angle / half_angle) * (math.pi / 2))
                    factor = dist_factor * angle_factor
                    alpha = int(255 * min(1.0, factor * 1.4))
                    img_fl.putpixel((x, y), (245, 250, 255, alpha))
    # Soften edges
    img_fl = img_fl.filter(ImageFilter.GaussianBlur(radius=3))
    save_img(img_fl, "light_flashlight.png")

    # 4. Fog texture (512x512 seamless procedural noise/cloud)
    img_fog = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    r = random.Random(42)
    # Generate layered sine/cosine clouds
    for y in range(512):
        for x in range(512):
            val1 = math.sin(x * 0.02) + math.cos(y * 0.02)
            val2 = math.sin((x + y) * 0.015) + math.cos((x - y) * 0.015)
            val3 = math.sin(x * 0.04 + y * 0.01) * 0.5
            total = (val1 + val2 + val3 + 2.5) / 5.0
            total = max(0.0, min(1.0, total))
            alpha = int(60 * (total ** 1.8))
            img_fog.putpixel((x, y), (200, 215, 235, alpha))
    img_fog = img_fog.filter(ImageFilter.GaussianBlur(radius=4))
    save_img(img_fog, "fog.png")

    # 5. Vignette (1440x900)
    img_vig = Image.new("RGBA", (1440, 900), (0, 0, 0, 0))
    cx, cy = 720, 450
    max_d = math.hypot(cx, cy)
    for y in range(0, 900, 4):
        for x in range(0, 1440, 4):
            d = math.hypot(x - cx, y - cy)
            norm = d / max_d
            if norm > 0.4:
                factor = (norm - 0.4) / 0.6
                alpha = int(220 * (factor ** 2))
                for dy in range(4):
                    for dx in range(4):
                        if x+dx < 1440 and y+dy < 900:
                            img_vig.putpixel((x+dx, y+dy), (0, 0, 0, min(255, alpha)))
    save_img(img_vig, "vignette.png")

# --- PARTICLES ---
def gen_particles():
    # p_blood (8x8)
    p_b = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(p_b)
    d.ellipse([1, 1, 7, 7], fill=(185, 20, 20, 240))
    save_img(p_b, "p_blood.png")

    # p_bone (8x8)
    p_bn = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(p_bn)
    d.rectangle([1, 1, 6, 6], fill=(225, 220, 210, 255), outline=(160, 155, 145, 255))
    save_img(p_bn, "p_bone.png")

    # p_wood (8x8)
    p_w = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(p_w)
    d.rectangle([1, 2, 7, 5], fill=(135, 95, 60, 255), outline=(70, 45, 25, 255))
    save_img(p_w, "p_wood.png")

    # p_spark (8x8)
    p_s = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(p_s)
    d.ellipse([1, 1, 7, 7], fill=(255, 240, 150, 255))
    save_img(p_s, "p_spark.png")

    # p_smoke (16x16)
    p_sm = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(p_sm)
    d.ellipse([2, 2, 14, 14], fill=(160, 170, 180, 140))
    save_img(p_sm, "p_smoke.png")

    # p_dirt (8x8)
    p_d = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(p_d)
    d.ellipse([1, 1, 7, 7], fill=(85, 60, 42, 240))
    save_img(p_d, "p_dirt.png")

    # p_ember (8x8)
    p_e = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(p_e)
    d.ellipse([1, 1, 7, 7], fill=(255, 130, 30, 255))
    save_img(p_e, "p_ember.png")

# --- UI ASSETS ---
def gen_ui():
    # 1. Logo "OPG" (500x160)
    img_lg = Image.new("RGBA", (500, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_lg)
    # Survivor styled block letters for O, P, G
    # Letter O
    d.rectangle([40, 25, 150, 135], fill=(225, 60, 45, 255), outline=(120, 25, 20, 255), width=6)
    d.rectangle([75, 55, 115, 105], fill=(0, 0, 0, 0))
    # Letter P
    d.rectangle([180, 25, 290, 135], fill=(235, 160, 40, 255), outline=(130, 85, 20, 255), width=6)
    d.rectangle([220, 55, 290, 85], fill=(0, 0, 0, 0))
    d.rectangle([220, 105, 290, 135], fill=(0, 0, 0, 0))
    # Letter G
    d.rectangle([320, 25, 430, 135], fill=(220, 45, 45, 255), outline=(120, 20, 20, 255), width=6)
    d.rectangle([360, 55, 430, 105], fill=(0, 0, 0, 0))
    d.rectangle([390, 75, 430, 105], fill=(220, 45, 45, 255))
    save_img(img_lg, "logo.png")

    # 2. Joystick base (160x160)
    img_jb = Image.new("RGBA", (160, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_jb)
    d.ellipse([4, 4, 156, 156], fill=(20, 30, 45, 130), outline=(100, 160, 220, 200), width=4)
    d.ellipse([30, 30, 130, 130], outline=(70, 110, 150, 120), width=2)
    save_img(img_jb, "joy_base.png")

    # 3. Joystick thumb (80x80)
    img_jt = Image.new("RGBA", (80, 80), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_jt)
    d.ellipse([4, 4, 76, 76], fill=(50, 120, 200, 210), outline=(140, 200, 255, 240), width=3)
    d.ellipse([24, 24, 56, 56], fill=(100, 170, 240, 230))
    save_img(img_jt, "joy_thumb.png")

    # 4. Crosshair (48x48)
    img_ch = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_ch)
    d.ellipse([14, 14, 34, 34], outline=(255, 60, 60, 230), width=2)
    d.point((24, 24), fill=(255, 255, 255, 255))
    d.line([24, 4, 24, 12], fill=(255, 80, 80, 240), width=2)
    d.line([24, 36, 24, 44], fill=(255, 80, 80, 240), width=2)
    d.line([4, 24, 12, 24], fill=(255, 80, 80, 240), width=2)
    d.line([36, 24, 44, 24], fill=(255, 80, 80, 240), width=2)
    save_img(img_ch, "crosshair.png")

    # 5. UI Button (220x64)
    img_btn = Image.new("RGBA", (220, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_btn)
    d.rounded_rectangle([2, 2, 218, 62], radius=10, fill=(35, 45, 60, 235), outline=(90, 130, 175, 240), width=3)
    save_img(img_btn, "ui_button.png")

    # 6. Icons: Shovel, Handgun, Shotgun, Flashlight, Heart, Skull, Sun, Moon
    # Icon Heart (32x32)
    img_ih = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_ih)
    d.polygon([(16, 28), (4, 16), (4, 10), (10, 4), (16, 10), (22, 4), (28, 10), (28, 16)], fill=(235, 45, 45, 255), outline=(140, 20, 20, 255), width=2)
    save_img(img_ih, "icon_heart.png")

    # Icon Skull (32x32)
    img_is = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_is)
    d.ellipse([6, 4, 26, 22], fill=(220, 220, 215, 255), outline=(130, 130, 125, 255), width=2)
    d.rectangle([11, 20, 21, 27], fill=(220, 220, 215, 255), outline=(130, 130, 125, 255), width=2)
    d.ellipse([10, 11, 14, 16], fill=(30, 30, 30, 255))
    d.ellipse([18, 11, 22, 16], fill=(30, 30, 30, 255))
    save_img(img_is, "icon_skull.png")

    # Icon Sun (32x32)
    img_sun = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_sun)
    d.ellipse([8, 8, 24, 24], fill=(255, 215, 50, 255), outline=(215, 140, 20, 255), width=2)
    for a in range(0, 360, 45):
        rad = math.radians(a)
        x1 = 16 + math.cos(rad) * 13
        y1 = 16 + math.sin(rad) * 13
        x2 = 16 + math.cos(rad) * 16
        y2 = 16 + math.sin(rad) * 16
        d.line([(x1, y1), (x2, y2)], fill=(255, 190, 40, 255), width=2)
    save_img(img_sun, "icon_sun.png")

    # Icon Moon (32x32)
    img_moon = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(img_moon)
    d.ellipse([4, 4, 26, 26], fill=(210, 225, 245, 255))
    d.ellipse([10, 2, 30, 24], fill=(0, 0, 0, 0))
    save_img(img_moon, "icon_moon.png")

if __name__ == "__main__":
    print("Generating Tileset...")
    gen_tileset()
    print("Generating Characters...")
    gen_player()
    gen_zombie()
    gen_skeleton()
    gen_brute()
    gen_dirt_emerge()
    print("Generating Weapons and FX...")
    gen_weapons_and_fx()
    print("Generating Props and Pickups...")
    gen_props_and_pickups()
    print("Generating Scenery...")
    gen_scenery()
    print("Generating Lighting Masks...")
    gen_lighting()
    print("Generating Particles...")
    gen_particles()
    print("Generating UI...")
    gen_ui()
    print("All art assets generated successfully!")
