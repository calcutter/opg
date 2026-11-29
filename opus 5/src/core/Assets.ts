import Phaser from 'phaser';
import manifest from '../assets.manifest.json';
import { FONT_CHARSET } from '../config';
import type { PropSpec } from './types';

type ImgEntry = {
  key: string; file: string; w: number; h: number; origin: number[];
  body?: number[]; canopy?: boolean; group?: string; desc?: string;
};
type SheetEntry = {
  key: string; file: string; frameWidth: number; frameHeight: number;
  frames: number; names?: string[]; cols?: number; desc?: string;
};

export const MANIFEST = manifest as unknown as {
  tileSize: number;
  palette: Record<string, string>;
  tileset: {
    key: string; file: string; tileWidth: number; tileHeight: number;
    cols: number; rows: number;
    groups: Record<string, number[] | number>;
  };
  props: ImgEntry[];
  spritesheets: SheetEntry[];
  images: ImgEntry[];
  particles: { items: ImgEntry[] };
  audio: {
    sfx: { key: string; dur: number; desc: string }[];
    music: { key: string; dur: number; desc: string }[];
  };
};

/** Fast lookup of a prop's authored metadata (origin, collision body, canopy flag). */
const propIndex = new Map<string, ImgEntry>();
for (const p of MANIFEST.props) propIndex.set(p.key, p);

export function propMeta(key: string): ImgEntry | undefined { return propIndex.get(key); }

export function propGroupKeys(group: string): string[] {
  return MANIFEST.props.filter((p) => p.group === group).map((p) => p.key);
}

export function tileGroup(name: string): number[] {
  const g = MANIFEST.tileset.groups[name];
  return Array.isArray(g) ? g : [];
}

export function edgeSetBase(name: string): number {
  const g = MANIFEST.tileset.groups[name];
  return typeof g === 'number' ? g : 0;
}

/** Build the world-space collision rect for a placed prop, from its manifest body. */
export function propBody(spec: PropSpec): { x: number; y: number; w: number; h: number } | null {
  if (spec.body) return spec.body;
  const meta = propIndex.get(spec.key);
  if (!meta?.body) return null;
  const [ox, oy] = meta.origin as [number, number];
  const [bcx, bcy, bw, bh] = meta.body;
  // The manifest authors `body` as [centreX, centreY, w, h] in px from the image
  // top-left. Convert the centre to world space via the origin, then return a
  // top-left rect, which is what every caller expects.
  return {
    x: spec.x - meta.w * ox + bcx - bw / 2,
    y: spec.y - meta.h * oy + bcy - bh / 2,
    w: bw,
    h: bh,
  };
}

const ASSET_ROOT = 'assets/';

/** Queue every manifest asset onto a loader. */
export function queueAll(load: Phaser.Loader.LoaderPlugin): void {
  const ts = MANIFEST.tileset;
  load.spritesheet(ts.key, ASSET_ROOT + ts.file, {
    frameWidth: ts.tileWidth, frameHeight: ts.tileHeight,
  });

  for (const e of [...MANIFEST.props, ...MANIFEST.images, ...MANIFEST.particles.items]) {
    load.image(e.key, ASSET_ROOT + e.file);
  }

  for (const s of MANIFEST.spritesheets) {
    load.spritesheet(s.key, ASSET_ROOT + s.file, {
      frameWidth: s.frameWidth, frameHeight: s.frameHeight,
    });
  }

  for (const a of MANIFEST.audio.sfx) {
    load.audio(a.key, [ASSET_ROOT + `audio/${a.key}.wav`]);
  }
  for (const m of MANIFEST.audio.music) {
    load.audio(m.key, [ASSET_ROOT + `audio/${m.key}.m4a`, ASSET_ROOT + `audio/${m.key}.ogg`]);
  }
}

/** Frame index for a named frame of a manifest spritesheet. */
const frameNameCache = new Map<string, number>();
export function frameOf(sheetKey: string, name: string): number {
  const ck = sheetKey + '/' + name;
  const hit = frameNameCache.get(ck);
  if (hit !== undefined) return hit;
  const sheet = MANIFEST.spritesheets.find((s) => s.key === sheetKey);
  const idx = sheet?.names?.indexOf(name) ?? -1;
  const v = idx < 0 ? 0 : idx;
  frameNameCache.set(ck, v);
  return v;
}

export const FONT_SMALL = 'fs';
export const FONT_BIG = 'fb';

/** Register the two RetroFonts and every shared animation. Call once, after preload. */
export function registerFontsAndAnims(scene: Phaser.Scene): void {
  if (!scene.cache.bitmapFont.exists(FONT_SMALL) && scene.textures.exists('font_small')) {
    scene.cache.bitmapFont.add(
      FONT_SMALL,
      Phaser.GameObjects.RetroFont.Parse(scene, {
        image: 'font_small',
        width: 8, height: 8,
        chars: FONT_CHARSET,
        charsPerRow: 16,
        'offset.x': 0, 'offset.y': 0,
        'spacing.x': 0, 'spacing.y': 0,
        lineSpacing: 0,
      }),
    );
  }
  if (!scene.cache.bitmapFont.exists(FONT_BIG) && scene.textures.exists('font_big')) {
    scene.cache.bitmapFont.add(
      FONT_BIG,
      Phaser.GameObjects.RetroFont.Parse(scene, {
        image: 'font_big',
        width: 16, height: 16,
        chars: FONT_CHARSET,
        charsPerRow: 16,
        'offset.x': 0, 'offset.y': 0,
        'spacing.x': 0, 'spacing.y': 0,
        lineSpacing: 0,
      }),
    );
  }

  const anims = scene.anims;
  const mk = (
    key: string, texture: string, frames: number[], frameRate: number, repeat: number,
  ) => {
    if (anims.exists(key)) return;
    if (!scene.textures.exists(texture)) return;
    anims.create({
      key,
      frames: frames.map((f) => ({ key: texture, frame: f })),
      frameRate,
      repeat,
    });
  };

  // Player
  mk('player-idle', 'player', [0], 1, -1);
  mk('player-walk', 'player', [1, 2, 3, 4], 9, -1);
  mk('player-hurt', 'player', [5], 1, 0);

  // Undead: frame roles are emerge0-3, walk0-3, attack, die
  for (const t of ['zombie', 'skeleton', 'brute'] as const) {
    const fps = t === 'skeleton' ? 9 : t === 'brute' ? 5 : 6;
    mk(`${t}-emerge`, t, [0, 1, 2, 3], 4.2, 0);
    mk(`${t}-walk`, t, [4, 5, 6, 7], fps, -1);
    mk(`${t}-attack`, t, [8], 1, 0);
    mk(`${t}-die`, t, [9], 1, 0);
  }

  mk('torch-burn', 'torch', [0, 1, 2, 3], 9, -1);
  mk('muzzle', 'muzzle_flash', [0, 1, 2, 3], 42, 0);
  mk('slash', 'slash', [0, 1, 2, 3, 4, 5], 26, 0);
  mk('crate-intact', 'crate', [0], 1, -1);
}
