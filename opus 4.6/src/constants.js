export const GAME_WIDTH = 1440;
export const GAME_HEIGHT = 900;

export const MAP_COLS = 90;
export const MAP_ROWS = 60;
export const TILE_SIZE = 48;
export const MAP_WIDTH = MAP_COLS * TILE_SIZE;
export const MAP_HEIGHT = MAP_ROWS * TILE_SIZE;

export const GAME_DURATION = 300;

export const PLAYER_SPEED = 200;
export const PLAYER_MAX_HEALTH = 100;
export const PLAYER_INVULN_MS = 500;

export const ENEMY_SPEED = 70;
export const ENEMY_FAST_SPEED = 110;
export const ENEMY_HEALTH = 30;
export const ENEMY_DAMAGE = 10;
export const ENEMY_SPAWN_INTERVAL_START = 2000;
export const ENEMY_SPAWN_INTERVAL_MIN = 400;

export const SHOVEL_DAMAGE = 25;
export const SHOVEL_RANGE = 60;
export const SHOVEL_COOLDOWN = 400;
export const SHOVEL_ARC = Math.PI / 2;

export const HANDGUN_DAMAGE = 15;
export const HANDGUN_FIRE_RATE = 150;
export const HANDGUN_BULLET_SPEED = 500;
export const HANDGUN_AMMO = 30;

export const SHOTGUN_DAMAGE = 40;
export const SHOTGUN_FIRE_RATE = 800;
export const SHOTGUN_BULLET_SPEED = 400;
export const SHOTGUN_PELLETS = 5;
export const SHOTGUN_SPREAD = 0.4;
export const SHOTGUN_RANGE = 200;
export const SHOTGUN_AMMO = 12;

export const CRATE_COUNT = 25;
export const TORCH_COUNT = 20;

export const PLAYER_LIGHT_RADIUS = 120;
export const TORCH_LIGHT_RADIUS = 100;
export const FLASHLIGHT_LENGTH = 350;
export const FLASHLIGHT_WIDTH = 0.5;

export const DEPTH = {
  GROUND: 0,
  SHADOWS: 5,
  OBJECTS: 10,
  ENEMIES: 15,
  PLAYER: 20,
  PROJECTILES: 25,
  PARTICLES: 30,
  FOG: 90,
  LIGHTING: 95,
  HUD: 100,
};
