import { WeaponConfig, WeaponId } from '../types/game';

export const GAME_WIDTH = 1440;
export const GAME_HEIGHT = 900;

export const TILE_SIZE = 48;
export const MAP_TILES_W = 108; // 5184 px (~3.6x 1440)
export const MAP_TILES_H = 68; // 3264 px (~3.6x 900)
export const WORLD_WIDTH = MAP_TILES_W * TILE_SIZE;
export const WORLD_HEIGHT = MAP_TILES_H * TILE_SIZE;

export const SURVIVE_DURATION_SEC = 300; // 5 minutes to sunrise

export const PLAYER_MAX_HP = 100;
export const PLAYER_SPEED = 245;
export const PLAYER_RADIUS = 16;
export const PLAYER_INVULN_MS = 650;

export const WEAPONS: Record<WeaponId, WeaponConfig> = {
  shovel: {
    id: 'shovel',
    name: 'SHOVEL',
    fireRateMs: 420,
    damage: 34,
    range: 86,
    knockback: 320,
    spreadRad: 1.85, // ~106 deg melee arc
    pellets: 1,
    projectileSpeed: 0,
    infiniteAmmo: true,
    startAmmo: 0,
    pickupAmmo: 0,
    maxAmmo: 0,
    muzzleLightRadius: 0,
    muzzleLightIntensity: 0,
    screenShake: 0.003,
  },
  handgun: {
    id: 'handgun',
    name: 'HANDGUN',
    fireRateMs: 175,
    damage: 20,
    range: 680,
    knockback: 115,
    spreadRad: 0.06,
    pellets: 1,
    projectileSpeed: 980,
    infiniteAmmo: false,
    startAmmo: 36,
    pickupAmmo: 24,
    maxAmmo: 160,
    muzzleLightRadius: 190,
    muzzleLightIntensity: 1.0,
    screenShake: 0.0025,
  },
  shotgun: {
    id: 'shotgun',
    name: 'SHOTGUN',
    fireRateMs: 780,
    damage: 26, // per pellet x 7 = 182 point blank!
    range: 340,
    knockback: 380,
    spreadRad: 0.42,
    pellets: 7,
    projectileSpeed: 860,
    infiniteAmmo: false,
    startAmmo: 14,
    pickupAmmo: 8,
    maxAmmo: 64,
    muzzleLightRadius: 290,
    muzzleLightIntensity: 1.35,
    screenShake: 0.0085,
  },
};

export const TILE_INDICES = {
  GRASS_0: 0,
  GRASS_1: 1,
  GRASS_2: 2,
  GRASS_3: 3,
  DIRT_0: 4,
  DIRT_1: 5,
  COBBLE_0: 6,
  COBBLE_1: 7,
  WATER_0: 8,
  WATER_1: 9,
  BRIDGE_H: 10,
  BRIDGE_V: 11,
  ROCK_FLOOR: 12,
  MOSS_GRASS: 13,
  DIRT_EDGE: 14,
  DARK_GRASS: 15,
} as const;

export const DEPTH = {
  GROUND: 0,
  DECAL: 5,
  BRIDGE: 8,
  EMERGE_MOUND: 15,
  PICKUP: 20,
  CRATE: 25,
  TORCH: 28,
  ENEMY: 35,
  PLAYER: 40,
  SLASH_FX: 45,
  PROJECTILE: 48,
  PARTICLES: 55,
  BUILDING: 60,
  TREE_CANOPY: 70,
  FOG_BACK: 90,
  FOG_FRONT: 95,
  FLOATING_TEXT: 110,
} as const;

export const ASSET_KEYS = {
  TILESET: 'village_tileset',
  PLAYER_SHOVEL: 'player_shovel',
  PLAYER_HANDGUN: 'player_handgun',
  PLAYER_SHOTGUN: 'player_shotgun',
  ZOMBIE_SHEET: 'zombie_sheet',
  SKELETON_SHEET: 'skeleton_sheet',
  BRUTE_SHEET: 'brute_sheet',
  EMERGE_MOUND: 'emerge_mound',
  BUILDING_0: 'building_0',
  BUILDING_1: 'building_1',
  BUILDING_2: 'building_2',
  TREE_0: 'tree_0',
  TREE_1: 'tree_1',
  TREE_2: 'tree_2',
  SHRUB_0: 'shrub_0',
  SHRUB_1: 'shrub_1',
  BOULDER_0: 'boulder_0',
  BOULDER_1: 'boulder_1',
  CRATE: 'crate',
  CRATE_DAMAGED: 'crate_damaged',
  TORCH_SHEET: 'torch_sheet',
  BULLET: 'bullet',
  PELLET: 'pellet',
  SHOVEL_SLASH: 'shovel_slash',
  PICKUP_HANDGUN: 'pickup_handgun',
  PICKUP_SHOTGUN: 'pickup_shotgun',
  PICKUP_AMMO: 'pickup_ammo',
  PICKUP_SHELLS: 'pickup_shells',
  PICKUP_MEDKIT: 'pickup_medkit',
  PICKUP_FLASHLIGHT: 'pickup_flashlight',
  PARTICLE_SOFT: 'particle_soft',
  PARTICLE_SPARK: 'particle_spark',
  PARTICLE_WOOD: 'particle_wood',
  PARTICLE_DIRT: 'particle_dirt',
  PARTICLE_BONE: 'particle_bone',
  PARTICLE_BLOOD: 'particle_blood',
  PARTICLE_CASING: 'particle_casing',
  FOG_0: 'fog_0',
  FOG_1: 'fog_1',
  CROSSHAIR: 'crosshair',
} as const;

export const AUDIO_KEYS = {
  MUSIC_NIGHT: 'music_night',
  SFX_SHOVEL_SWING: 'sfx_shovel_swing',
  SFX_SHOVEL_HIT: 'sfx_shovel_hit',
  SFX_HANDGUN: 'sfx_handgun',
  SFX_SHOTGUN: 'sfx_shotgun',
  SFX_EMPTY: 'sfx_empty',
  SFX_CRATE_HIT: 'sfx_crate_hit',
  SFX_CRATE_BREAK: 'sfx_crate_break',
  SFX_ZOMBIE_HIT: 'sfx_zombie_hit',
  SFX_ZOMBIE_DIE: 'sfx_zombie_die',
  SFX_SKELETON_HIT: 'sfx_skeleton_hit',
  SFX_SKELETON_DIE: 'sfx_skeleton_die',
  SFX_EMERGE: 'sfx_emerge',
  SFX_PICKUP: 'sfx_pickup',
  SFX_MEDKIT: 'sfx_medkit',
  SFX_FLASHLIGHT: 'sfx_flashlight',
  SFX_PLAYER_HURT: 'sfx_player_hurt',
  SFX_UI_CLICK: 'sfx_ui_click',
  SFX_VICTORY: 'sfx_victory',
  SFX_GAMEOVER: 'sfx_gameover',
} as const;

export const EVENTS = {
  HUD_UPDATE: 'opg:hud-update',
  OPEN_SETTINGS: 'opg:open-settings',
  CLOSE_SETTINGS: 'opg:close-settings',
  SETTINGS_CHANGED: 'opg:settings-changed',
  TOGGLE_PAUSE: 'opg:toggle-pause',
  SELECT_WEAPON: 'opg:select-weapon',
  TOGGLE_FLASHLIGHT: 'opg:toggle-flashlight',
  TOUCH_MOVE: 'opg:touch-move',
  TOUCH_AIM: 'opg:touch-aim',
  QUIT_TO_MENU: 'opg:quit-to-menu',
} as const;
