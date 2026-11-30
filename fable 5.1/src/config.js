// ---------------------------------------------------------------------------
// OPG shared constants and asset manifest. This file is the contract between
// all systems: texture keys, audio keys, sizes, depths, tuning. Keep in sync
// with tools/gen_env.py, tools/gen_chars.py and tools/gen_audio.py.
// ---------------------------------------------------------------------------

export const GAME_W = 1440;
export const GAME_H = 900;

export const TILE = 48;            // world tile size in px
export const MAP_W = 104;          // tiles  -> 4992 px  (~3.5 screens)
export const MAP_H = 66;           // tiles  -> 3168 px  (~3.5 screens)
export const WORLD_W = MAP_W * TILE;
export const WORLD_H = MAP_H * TILE;

export const NIGHT_MS = 5 * 60 * 1000;   // survive this long to win

// Render depths (GameScene). Everything in the world lives below LIGHTMAP.
export const DEPTH = {
  GROUND: 0,
  DECAL: 2,
  SHADOW: 4,
  MOUND: 5,
  PICKUP: 8,
  PROP_LOW: 10,       // rocks, shrubs, crates, fences (y-sorted base)
  ENTITY: 20,         // player, enemies (y-sorted: depth = ENTITY + y / WORLD_H)
  BULLET: 30,
  PROP_HIGH: 40,      // tree canopies, building roofs that overlap entities
  PARTICLE: 45,
  TORCH_FLAME: 48,
  FOG: 60,
  LIGHTMAP: 100,      // multiply-blended lightmap RenderTexture
  OVERLAY: 110        // damage vignette etc. drawn in HUD scene instead
};

// Tileset layout: public/assets/textures/tiles.png, 48x48 tiles, 8 columns.
export const T = {
  GRASS_A: 0, GRASS_B: 1, GRASS_C: 2, GRASS_FLOWERS: 3, GRASS_DARK: 4,
  DIRT_A: 5, DIRT_B: 6, MUD: 7,
  PATH_A: 8, PATH_B: 9, GRAVEL: 10, ROCKY: 11,
  SNOW_A: 12, SNOW_B: 13, SAND: 14,
  WATER_A: 15, WATER_B: 16, WATER_C: 17, WATER_DEEP: 18,
  BRIDGE_H: 19, BRIDGE_V: 20,
  CLIFF: 21, GRAVE_DIRT: 22, NEEDLES: 23,
  // 24..31 reserved
};
export const TILESET_COLS = 8;
export const TILESET_ROWS = 4;
export const SOLID_TILES = [T.WATER_A, T.WATER_B, T.WATER_C, T.WATER_DEEP, T.CLIFF];
export const WATER_TILES = [T.WATER_A, T.WATER_B, T.WATER_C];

// Texture manifest: key -> { file, w, h, [frameW, frameH] }
// Files live in public/assets/textures/. Sizes are the authoritative spec for
// the art generators. If frameW is set the file is loaded as a spritesheet.
export const TEX = {
  // --- environment ---
  tiles:          { file: 'tiles.png', w: TILE * TILESET_COLS, h: TILE * TILESET_ROWS, frameW: TILE, frameH: TILE },
  tree_pine_1:    { file: 'tree_pine_1.png', w: 128, h: 128 },
  tree_pine_2:    { file: 'tree_pine_2.png', w: 128, h: 128 },
  tree_pine_3:    { file: 'tree_pine_3.png', w: 112, h: 112 },
  tree_oak:       { file: 'tree_oak.png', w: 128, h: 128 },
  tree_dead:      { file: 'tree_dead.png', w: 96, h: 96 },
  shrub_1:        { file: 'shrub_1.png', w: 48, h: 48 },
  shrub_2:        { file: 'shrub_2.png', w: 56, h: 48 },
  shrub_berry:    { file: 'shrub_berry.png', w: 48, h: 48 },
  rock_small:     { file: 'rock_small.png', w: 36, h: 32 },
  rock_med:       { file: 'rock_med.png', w: 64, h: 56 },
  boulder_1:      { file: 'boulder_1.png', w: 112, h: 96 },
  boulder_2:      { file: 'boulder_2.png', w: 128, h: 104 },
  stump:          { file: 'stump.png', w: 40, h: 40 },
  log:            { file: 'log.png', w: 80, h: 28 },
  house_1:        { file: 'house_1.png', w: 240, h: 192 },
  house_2:        { file: 'house_2.png', w: 288, h: 240 },
  house_3:        { file: 'house_3.png', w: 192, h: 192 },
  barn:           { file: 'barn.png', w: 336, h: 256 },
  chapel:         { file: 'chapel.png', w: 240, h: 288 },
  well:           { file: 'well.png', w: 80, h: 80 },
  cart:           { file: 'cart.png', w: 96, h: 64 },
  fence_h:        { file: 'fence_h.png', w: 96, h: 20 },
  fence_v:        { file: 'fence_v.png', w: 20, h: 96 },
  hay:            { file: 'hay.png', w: 64, h: 56 },
  barrel:         { file: 'barrel.png', w: 40, h: 40 },
  crate:          { file: 'crate.png', w: 44, h: 44 },
  gravestone:     { file: 'gravestone.png', w: 32, h: 40 },
  mound:          { file: 'mound.png', w: 56, h: 40 },       // dirt mound enemies rise from
  torch:          { file: 'torch.png', w: 28, h: 28 },       // torch post seen from above (no flame)
  torch_flame:    { file: 'torch_flame.png', w: 96, h: 32, frameW: 32, frameH: 32 }, // 3 frames
  // --- characters & weapons (all face RIGHT / +x at rotation 0) ---
  player_shovel:  { file: 'player_shovel.png', w: 72, h: 72 },
  player_handgun: { file: 'player_handgun.png', w: 72, h: 72 },
  player_shotgun: { file: 'player_shotgun.png', w: 72, h: 72 },
  zombie:         { file: 'zombie.png', w: 128, h: 64, frameW: 64, frameH: 64 },   // 2 frames (walk)
  skeleton:       { file: 'skeleton.png', w: 128, h: 64, frameW: 64, frameH: 64 }, // 2 frames (walk)
  brute:          { file: 'brute.png', w: 176, h: 88, frameW: 88, frameH: 88 },    // 2 frames, big zombie
  slash:          { file: 'slash.png', w: 128, h: 128 },     // shovel swing arc, centered, points right
  bullet:         { file: 'bullet.png', w: 16, h: 6 },
  pellet:         { file: 'pellet.png', w: 10, h: 4 },
  muzzle_flash:   { file: 'muzzle_flash.png', w: 48, h: 48 },
  // --- pickups ---
  pickup_handgun:    { file: 'pickup_handgun.png', w: 40, h: 40 },
  pickup_shotgun:    { file: 'pickup_shotgun.png', w: 48, h: 40 },
  pickup_flashlight: { file: 'pickup_flashlight.png', w: 40, h: 40 },
  pickup_health:     { file: 'pickup_health.png', w: 32, h: 32 },
  pickup_ammo:       { file: 'pickup_ammo.png', w: 32, h: 32 },
  pickup_shells:     { file: 'pickup_shells.png', w: 32, h: 32 },
  // --- particles ---
  p_soft:         { file: 'p_soft.png', w: 32, h: 32 },      // soft radial white
  p_square:       { file: 'p_square.png', w: 8, h: 8 },
  p_spark:        { file: 'p_spark.png', w: 12, h: 4 },
  p_chip:         { file: 'p_chip.png', w: 12, h: 8 },       // wood chip
  p_blood:        { file: 'p_blood.png', w: 12, h: 12 },
  p_bone:         { file: 'p_bone.png', w: 14, h: 6 },
  p_dirt:         { file: 'p_dirt.png', w: 10, h: 10 },
  p_smoke:        { file: 'p_smoke.png', w: 48, h: 48 },
  p_shell:        { file: 'p_shell.png', w: 8, h: 4 },
  blood_decal:    { file: 'blood_decal.png', w: 64, h: 64 },
  // --- lights (white, alpha gradient; tinted at runtime) ---
  light_radial:   { file: 'light_radial.png', w: 256, h: 256 },
  light_cone:     { file: 'light_cone.png', w: 768, h: 512 }, // apex at left-middle (x=16,y=256), points right
  // --- fog ---
  fog_1:          { file: 'fog_1.png', w: 1024, h: 1024 },   // tileable soft noise, white w/ alpha
  fog_2:          { file: 'fog_2.png', w: 1024, h: 1024 },
  // --- ui ---
  logo:           { file: 'logo.png', w: 640, h: 260 },
  menu_bg:        { file: 'menu_bg.png', w: 1440, h: 900 },
  vignette:       { file: 'vignette.png', w: 1440, h: 900 },
  ui_panel:       { file: 'ui_panel.png', w: 96, h: 96 },    // 9-slice, 24px borders
  ui_button:      { file: 'ui_button.png', w: 320, h: 80 },
  ui_button_hover:{ file: 'ui_button_hover.png', w: 320, h: 80 },
  ui_slider_track:{ file: 'ui_slider_track.png', w: 400, h: 16 },
  ui_slider_knob: { file: 'ui_slider_knob.png', w: 32, h: 32 },
  ui_toggle:      { file: 'ui_toggle.png', w: 160, h: 48, frameW: 80, frameH: 48 }, // 2 frames off/on
  ui_bar_bg:      { file: 'ui_bar_bg.png', w: 320, h: 28 },
  ui_bar_fill:    { file: 'ui_bar_fill.png', w: 320, h: 28 },
  icon_shovel:    { file: 'icon_shovel.png', w: 56, h: 56 },
  icon_handgun:   { file: 'icon_handgun.png', w: 56, h: 56 },
  icon_shotgun:   { file: 'icon_shotgun.png', w: 56, h: 56 },
  icon_flashlight:{ file: 'icon_flashlight.png', w: 56, h: 56 },
  icon_heart:     { file: 'icon_heart.png', w: 28, h: 28 },
  icon_skull:     { file: 'icon_skull.png', w: 28, h: 28 },
  icon_sun:       { file: 'icon_sun.png', w: 28, h: 28 },
  icon_moon:      { file: 'icon_moon.png', w: 28, h: 28 },
  joystick_base:  { file: 'joystick_base.png', w: 180, h: 180 },
  joystick_thumb: { file: 'joystick_thumb.png', w: 80, h: 80 },
  crosshair:      { file: 'crosshair.png', w: 32, h: 32 },
};

// Audio manifest: key -> base filename (loaded as .ogg + .mp3 from public/assets/audio/)
export const SFX = {
  shovel_swing: 'shovel_swing',
  shovel_hit: 'shovel_hit',
  handgun_shot: 'handgun_shot',
  shotgun_shot: 'shotgun_shot',
  dry_fire: 'dry_fire',
  pickup: 'pickup',
  pickup_weapon: 'pickup_weapon',
  crate_hit: 'crate_hit',
  crate_break: 'crate_break',
  zombie_rise: 'zombie_rise',
  zombie_groan: 'zombie_groan',
  zombie_hit: 'zombie_hit',
  zombie_die: 'zombie_die',
  skeleton_rattle: 'skeleton_rattle',
  skeleton_die: 'skeleton_die',
  player_hurt: 'player_hurt',
  player_die: 'player_die',
  heal: 'heal',
  flashlight_click: 'flashlight_click',
  ui_click: 'ui_click',
  ui_hover: 'ui_hover',
  victory: 'victory',
  defeat: 'defeat',
  dawn: 'dawn',
  ambience_night: 'ambience_night',   // loop: wind + crickets
  torch_loop: 'torch_loop',           // loop: crackle
};
export const MUSIC = {
  menu: 'music_menu',
  night: 'music_night',
};

// Gameplay tuning
export const PLAYER = {
  maxHp: 100,
  speed: 260,
  radius: 18,
  invulnMs: 400,
  lightRadius: 190,        // "player only" light
  regenPerSec: 1.5,        // slow regen after no damage for regenDelayMs
  regenDelayMs: 6000,
};

export const WEAPONS = {
  shovel:  { name: 'Shovel',  cooldownMs: 400, damage: 45, range: 78, arcDeg: 120, knockback: 260 },
  handgun: { name: 'Handgun', cooldownMs: 160, damage: 16, speed: 950, spreadDeg: 3, range: 900, ammoPerPickup: 60, knockback: 60 },
  shotgun: { name: 'Shotgun', cooldownMs: 850, damage: 16, pellets: 8, speed: 820, spreadDeg: 28, range: 330, ammoPerPickup: 16, knockback: 220 },
};

export const ENEMIES = {
  zombie:   { hp: 60,  speed: 72,  damage: 9,  radius: 20, attackMs: 900, xp: 1 },
  skeleton: { hp: 35,  speed: 125, damage: 6,  radius: 18, attackMs: 700, xp: 1 },
  brute:    { hp: 220, speed: 55,  damage: 20, radius: 30, attackMs: 1300, xp: 3 },
};

export const SPAWN = {
  riseMs: 1400,          // time to emerge from the ground
  minDist: 420,          // from player
  maxDist: 820,
  startCap: 3,           // concurrent enemies at t=0
  endCap: 48,            // concurrent enemies at t=NIGHT_MS
  startIntervalMs: 3200,
  graceMs: 5000,         // no spawns during the first seconds
  endIntervalMs: 650,
};

export const CRATES = {
  count: 44,
  hp: 30,
  respawnMs: 18000,
  drops: { ammo: 0.36, health: 0.20, handgun: 0.14, shotgun: 0.14, nothing: 0.16 }, // flashlight is guaranteed in one of the first 6 broken crates
};

export const TORCHES = { count: 34, radius: 230, color: 0xffa040 };

export const FLASHLIGHT = { length: 760, halfAngleDeg: 24, color: 0xfff2d0 };

// Ambient light color as the night progresses (t = 0..1). Lerped by the lighting system.
export const AMBIENT_KEYS = [
  { t: 0.00, color: [0.10, 0.12, 0.26] },   // deep night
  { t: 0.55, color: [0.12, 0.13, 0.28] },
  { t: 0.75, color: [0.26, 0.18, 0.34] },   // pre-dawn purple
  { t: 0.90, color: [0.70, 0.42, 0.34] },   // dawn orange
  { t: 1.00, color: [1.00, 0.92, 0.80] },   // daylight
];

export const STORAGE_KEY = 'opg.settings.v1';
