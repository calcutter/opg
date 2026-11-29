/**
 * OPG — central tuning. Every balance number lives here so systems never hard-code magic values.
 * Times are in SECONDS unless the name ends in Ms.
 */

export const TILE = 32;
export const MAP_W = 160;
export const MAP_H = 100;
export const WORLD_W = MAP_W * TILE; // 5120
export const WORLD_H = MAP_H * TILE; // 3200

/** Logical render size. Height is fixed; width flexes with the device aspect ratio. */
export const VIEW = {
  designWidth: 1440,
  designHeight: 900,
  minWidth: 1200,
  maxWidth: 2000,
};

/** Depth bands. Entities use ENTITY + y so they y-sort against props automatically. */
export const DEPTH = {
  GROUND: 0,
  GROUND_DECAL: 10,
  WATER_FX: 20,
  SHADOW: 30,
  FLAT_PROP: 40,
  ENTITY: 1000, // + y  (y is 0..3200)
  CANOPY: 5000, // + y
  PROJECTILE: 7000,
  FX: 7500,
  FX_ABOVE: 7800,
  LIGHT_ADD: 8000,
  DARKNESS: 8100,
  FOG: 8300,
  SCREEN_FX: 8600,
  UI: 9000,
} as const;

export const RUN = {
  /** Survive this long (seconds) and the sun comes up. */
  duration: 300,
  /** Dawn starts lifting the darkness at this time. */
  dawnStart: 225,
  /** Music swaps to the hopeful track here. */
  dawnMusicAt: 225,
  /** Darkness at full night (0 = bright, 1 = pitch black). */
  nightDarkness: 0.94,
  /** Darkness once the sun is fully up. */
  dayDarkness: 0.0,
};

export const PLAYER = {
  maxHp: 100,
  speed: 232,
  radius: 11,
  bodyW: 20,
  bodyH: 18,
  invulnMs: 620,
  /** Personal light so you can always see your feet. */
  lightRadius: 190,
  lightColor: 0x9fc4ff,
  lightIntensity: 0.62,
  /** Flashlight cone, once picked up. */
  flashRange: 620,
  flashColor: 0xfff0c4,
  flashIntensity: 0.95,
  footstepIntervalMs: 290,
  /** Brief speed penalty while swinging/firing. */
  fireMoveScale: 0.78,
};

export type WeaponId = 'shovel' | 'handgun' | 'shotgun';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  kind: 'melee' | 'gun';
  /** Infinite-ammo weapons report ammo as -1. */
  infinite: boolean;
  damage: number;
  /** Seconds between shots/swings. */
  cooldown: number;
  /** Melee only. */
  arcDeg?: number;
  reach?: number;
  knockback: number;
  /** Gun only. */
  pellets?: number;
  spreadDeg?: number;
  muzzleSpeed?: number;
  /** Seconds a projectile lives — this is what makes the shotgun short-ranged. */
  projectileLifeMs?: number;
  ammoMax?: number;
  ammoPerPickup?: number;
  startAmmo?: number;
  shake: number;
  recoil: number;
  heldSprite: string;
  muzzleOffset: [number, number];
  sfx: string;
  lightRadius?: number;
  lightColor?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  shovel: {
    id: 'shovel', name: 'SHOVEL', kind: 'melee', infinite: true,
    damage: 55, cooldown: 0.42, arcDeg: 112, reach: 76, knockback: 300,
    shake: 0.004, recoil: 0, heldSprite: 'shovel', muzzleOffset: [26, 2],
    sfx: 'shovel_swing',
  },
  handgun: {
    id: 'handgun', name: 'HANDGUN', kind: 'gun', infinite: false,
    damage: 18, cooldown: 0.11, knockback: 70,
    pellets: 1, spreadDeg: 2.6, muzzleSpeed: 980, projectileLifeMs: 1100,
    ammoMax: 180, ammoPerPickup: 56, startAmmo: 72,
    shake: 0.0035, recoil: 2.2, heldSprite: 'handgun', muzzleOffset: [20, 1],
    sfx: 'handgun_shot', lightRadius: 150, lightColor: 0xffd9a0,
  },
  shotgun: {
    id: 'shotgun', name: 'SHOTGUN', kind: 'gun', infinite: false,
    damage: 16, cooldown: 0.86, knockback: 240,
    pellets: 8, spreadDeg: 26, muzzleSpeed: 860, projectileLifeMs: 480,
    ammoMax: 40, ammoPerPickup: 12, startAmmo: 10,
    shake: 0.012, recoil: 7.5, heldSprite: 'shotgun', muzzleOffset: [32, 1],
    sfx: 'shotgun_shot', lightRadius: 280, lightColor: 0xffc070,
  },
};

export type EnemyType = 'zombie' | 'skeleton' | 'brute';

export interface EnemyDef {
  type: EnemyType;
  texture: string;
  hp: number;
  speed: number;
  /** +/- random fraction applied to speed per instance so hordes don't move as one blob. */
  speedJitter: number;
  damage: number;
  attackCooldown: number;
  /** Distance between body centres at which it can hit you. */
  reach: number;
  radius: number;
  bodyW: number;
  bodyH: number;
  mass: number;
  /** Seconds of the climbing-out-of-the-ground animation. */
  emergeTime: number;
  /** Fraction of emergeTime during which it cannot be hurt. */
  emergeInvulnFrac: number;
  score: number;
  /** Chance of dropping a small pickup on death. */
  dropChance: number;
  walkFps: number;
  groanKeys: string[];
  hurtKeys: string[];
  dieKeys: string[];
  tintDeath: number;
  /** Earliest run time (s) at which this type can appear. */
  unlockAt: number;
  /** Relative spawn weight once unlocked. */
  weight: (t: number) => number;
}

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  zombie: {
    type: 'zombie', texture: 'zombie', hp: 62, speed: 64, speedJitter: 0.18,
    damage: 9, attackCooldown: 0.9, reach: 32, radius: 13, bodyW: 22, bodyH: 20, mass: 1,
    emergeTime: 0.95, emergeInvulnFrac: 0.5, score: 10, dropChance: 0.05, walkFps: 6,
    groanKeys: ['zombie_groan_a', 'zombie_groan_b', 'zombie_groan_c'],
    hurtKeys: ['zombie_hurt_a', 'zombie_hurt_b'],
    dieKeys: ['zombie_die_a', 'zombie_die_b'],
    tintDeath: 0x6f7f4f, unlockAt: 0, weight: () => 1.0,
  },
  skeleton: {
    type: 'skeleton', texture: 'skeleton', hp: 38, speed: 104, speedJitter: 0.22,
    damage: 7, attackCooldown: 0.72, reach: 30, radius: 12, bodyW: 20, bodyH: 18, mass: 0.8,
    emergeTime: 0.75, emergeInvulnFrac: 0.5, score: 14, dropChance: 0.05, walkFps: 9,
    groanKeys: ['skeleton_rattle_a', 'skeleton_rattle_b'],
    hurtKeys: ['bone_impact'],
    dieKeys: ['skeleton_die'],
    tintDeath: 0xc6bfa9, unlockAt: 40, weight: (t) => Math.min(0.95, (t - 40) / 150),
  },
  brute: {
    type: 'brute', texture: 'brute', hp: 300, speed: 52, speedJitter: 0.1,
    damage: 24, attackCooldown: 1.25, reach: 44, radius: 20, bodyW: 34, bodyH: 30, mass: 4,
    emergeTime: 1.4, emergeInvulnFrac: 0.55, score: 60, dropChance: 0.55, walkFps: 5,
    groanKeys: ['brute_roar'],
    hurtKeys: ['zombie_hurt_a'],
    dieKeys: ['zombie_die_a'],
    tintDeath: 0x7f6f4f, unlockAt: 140, weight: (t) => Math.min(0.14, (t - 140) / 900),
  },
};

export const SPAWN = {
  /** Enemies per second, interpolated across the run (see curve below). */
  rateCurve: [
    [0, 0.85],
    [30, 1.4],
    [75, 2.3],
    [120, 3.2],
    [150, 1.6], // deliberate lull before the second half
    [175, 4.0],
    [230, 5.2],
    [275, 6.4],
    [300, 7.0],
  ] as [number, number][],
  aliveCapCurve: [
    [0, 45],
    [60, 70],
    [120, 100],
    [180, 130],
    [240, 160],
    [300, 175],
  ] as [number, number][],
  /** Spawn ring around the player, in px. */
  minDist: 430,
  maxDist: 940,
  /** Never spawn closer than this to another fresh spawn. */
  clusterSize: [1, 4] as [number, number],
  clusterSpread: 70,
  maxPlacementTries: 28,
  /** A louder, telegraphed surge. */
  surgeTimes: [95, 150, 205, 258, 288],
  surgeCount: 26,
};

export const CRATE = {
  count: 74,
  hp: 40,
  /** Guaranteed weapon crates. */
  guaranteed: { handgun: 3, shotgun: 2, flashlight: 1 } as Record<string, number>,
  /** Loot weights for the remaining crates. */
  lootWeights: {
    ammo_light: 30,
    ammo_shell: 18,
    health: 20,
    handgun: 7,
    shotgun: 5,
    nothing: 20,
  } as Record<string, number>,
};

export const PICKUP = {
  healthAmount: 35,
  magnetRadius: 46,
  lifetimeMs: 0, // 0 = forever
  bobAmplitude: 3,
  bobSpeed: 0.004,
  glowRadius: 54,
};

export const TORCH = {
  count: 36,
  lightRadius: 250,
  lightColor: 0xffa43c,
  lightIntensity: 0.95,
  flicker: 0.1,
  emberRate: 14,
};

export const FOG = {
  layers: [
    { key: 'fog_a', alpha: 0.26, scrollFactor: 0.82, scale: 2.4, driftX: 9, driftY: 2.5, tint: 0x6a7ea8 },
    { key: 'fog_b', alpha: 0.2, scrollFactor: 0.9, scale: 1.7, driftX: 17, driftY: -4, tint: 0x8696c0 },
    { key: 'fog_c', alpha: 0.14, scrollFactor: 1.06, scale: 1.15, driftX: 31, driftY: 7, tint: 0xa8b6d8 },
  ],
  /** Fog gets thinner as dawn arrives. */
  dayScale: 0.35,
};

export const AUDIO = {
  defaultSfxVolume: 0.8,
  defaultMusicVolume: 0.55,
  /** Sounds further than this from the player are not played at all. */
  maxAudibleDist: 1150,
  /** Below this distance a sound plays at full volume. */
  fullVolumeDist: 260,
  maxConcurrentPerKey: 4,
};

export const COLORS = {
  night: 0x0a1020,
  dusk: 0x1b1d3a,
  dawn: 0x4a2c38,
  day: 0x203048,
  /** Camera colour-grade tint at night -> dawn -> day. */
  gradeNight: 0x8fa8d8,
  gradeDawn: 0xffc9a0,
  gradeDay: 0xffffff,
  uiAccent: 0xffb13b,
  uiDanger: 0xd8434f,
  uiGood: 0x5fd37a,
  uiText: 0xdfe6f2,
  uiDim: 0x8e9bb5,
  uiPanel: 0x1e2433,
  uiEdge: 0x49546e,
};

export const FONT_CHARSET =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_';
