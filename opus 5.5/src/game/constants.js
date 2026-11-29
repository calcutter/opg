// Single source of truth for tunables, keys and shared enums.
// Agents: ADD keys here if you need them, but never rename/remove existing ones.

export const GAME_W = 1440;
export const GAME_H = 900;

export const TILE_SIZE = 48;
export const MAP_COLS = 120;
export const MAP_ROWS = 76;
export const WORLD_W = MAP_COLS * TILE_SIZE; // 5760
export const WORLD_H = MAP_ROWS * TILE_SIZE; // 3648

export const RUN_SECONDS = 300; // survive 5:00 until sunrise

export const DEPTH = {
    GROUND: 0,
    DECAL: 2,
    SHADOW: 3,
    ENTITY_BASE: 10, // y-sorted entities: ENTITY_BASE + y / 10  (max ≈ 375)
    PARTICLES: 1000,
    CANOPY: 5000,
    PARTICLES_TOP: 6000,
    FOG: 8000,
    VIGNETTE: 8900,
    LIGHTMAP: 9000,
    WORLD_UI: 9500 // damage numbers, aim reticle etc. drawn above the lightmap
};

export const ySortDepth = (y) => DEPTH.ENTITY_BASE + y / 10;

// Tileset frame indices for texture 'tiles' (48x48 frames, 16 columns).
export const TILE = {
    GRASS0: 0, GRASS1: 1, GRASS2: 2, GRASS3: 3,
    GRASS_DARK0: 4, GRASS_DARK1: 5,
    DIRT0: 6, DIRT1: 7, DIRT2: 8,
    STONE0: 9, STONE1: 10,
    WATER0: 11, WATER1: 12,
    CLIFF0: 13, CLIFF1: 14,
    FLOWERS0: 15, FLOWERS1: 16,
    MUD0: 17,
    GRAVEL0: 18,
    SAND0: 19 // stream bank
};

export const PLAYER = {
    maxHp: 100,
    speed: 255,
    radius: 14,
    iframesMs: 500,
    lightRadius: 170,
    regenDelayMs: 5000,
    regenPerSec: 1
};

export const WEAPONS = {
    shovel: {
        key: 'shovel', name: 'Shovel', infinite: true,
        damage: 34, cooldownMs: 420, range: 74, arcDeg: 110, swingMs: 160, knockback: 380
    },
    handgun: {
        key: 'handgun', name: 'Handgun',
        damage: 9, cooldownMs: 130, bulletSpeed: 950, range: 650, spreadDeg: 3,
        pickupAmmo: 36, maxAmmo: 120, knockback: 60
    },
    shotgun: {
        key: 'shotgun', name: 'Shotgun',
        damage: 14, pellets: 7, cooldownMs: 850, bulletSpeed: 800, range: 320, spreadDeg: 42,
        pickupAmmo: 8, maxAmmo: 40, knockback: 260
    }
};
export const WEAPON_ORDER = ['shovel', 'handgun', 'shotgun'];

export const ENEMIES = {
    zombie: { hp: 60, speed: 70, speedLate: 95, damage: 10, radius: 16, scale: 1, emergeMs: 900, score: 1 },
    skeleton: { hp: 30, speed: 115, speedLate: 140, damage: 7, radius: 14, scale: 1, emergeMs: 800, fromSec: 60, score: 1 },
    brute: { hp: 260, speed: 55, speedLate: 70, damage: 20, radius: 26, scale: 1.0, emergeMs: 1300, fromSec: 150, score: 5 }
};

export const CRATE = { hp: 30, count: 45 };
export const PICKUP_HEALTH = 30;
export const FLASHLIGHT = { angleDeg: 58, length: 680 };

export const TORCH = { radius: 240, color: 0xff8a30 };

// Global game events (emitted on scene.game.events)
export const EVT = {
    HP_CHANGED: 'opg-hp',             // (hp, maxHp)
    WEAPON_CHANGED: 'opg-weapon',     // ({ weapon, ammo, owned: {handgun:bool, shotgun:bool} })
    AMMO_CHANGED: 'opg-ammo',         // ({ weapon, ammo, ammoByWeapon })
    KILLS_CHANGED: 'opg-kills',       // (kills)
    TIME: 'opg-time',                 // (t01, secondsLeft)
    BANNER: 'opg-banner',             // (text)
    TOAST: 'opg-toast',               // (text, colorHex)
    FLASHLIGHT: 'opg-flashlight',     // (true)
    GAME_END: 'opg-end',              // ({ victory, time, kills })
    PAUSE_REQUEST: 'opg-pause',       // ()
    SETTINGS_CHANGED: 'opg-settings'  // (settings)
};

// Registry keys (scene.game.registry / scene.registry)
export const REG = {
    SETTINGS: 'settings',
    TOUCH: 'touchInput' // shared object written by HUD's virtual joysticks, read by Controls
};

export const SCENES = {
    BOOT: 'Boot', MENU: 'Menu', SETTINGS: 'Settings', GAME: 'Game', HUD: 'HUD', PAUSE: 'Pause', GAMEOVER: 'GameOver'
};

export const AUDIO_KEYS = {
    sfx: [
        'sfx_shovel_swing', 'sfx_shovel_hit', 'sfx_handgun', 'sfx_shotgun', 'sfx_empty_click', 'sfx_reload',
        'sfx_pickup', 'sfx_health', 'sfx_flashlight', 'sfx_crate_break', 'sfx_enemy_hit', 'sfx_zombie_groan_1',
        'sfx_zombie_groan_2', 'sfx_skeleton_rattle', 'sfx_enemy_die', 'sfx_emerge', 'sfx_player_hurt',
        'sfx_player_die', 'sfx_ui_click', 'sfx_ui_hover', 'sfx_wave', 'sfx_victory', 'sfx_footstep'
    ],
    music: ['music_night', 'music_menu']
};

export const COLORS = {
    uiText: '#e8e0cc',
    uiDim: '#9a927e',
    uiAccent: '#f0a040',
    uiDanger: '#d04030',
    uiGood: '#7fc060',
    uiPanel: 0x14161f,
    uiBorder: 0x6b5a3a
};

export const FONT = '"Trebuchet MS", "Segoe UI", Verdana, sans-serif';
