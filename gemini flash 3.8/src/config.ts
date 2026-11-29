export const CONFIG = {
  WIDTH: 1440,
  HEIGHT: 900,
  MAP_WIDTH: 4800, // ~3.3 screens wide
  MAP_HEIGHT: 3200, // ~3.5 screens high
  TILE_SIZE: 64,
  SURVIVAL_TIME_SECONDS: 300, // 5 minutes to sunrise
  
  PLAYER: {
    SPEED: 220,
    MAX_HP: 100,
    LIGHT_RADIUS: 140,
    FLASHLIGHT_RANGE: 440,
    FLASHLIGHT_ANGLE: 65, // degrees
  },

  WEAPONS: {
    SHOVEL: {
      NAME: 'Shovel',
      DAMAGE: 45,
      RANGE: 85,
      ARC: 110, // degrees
      COOLDOWN: 450, // ms
      KNOCKBACK: 280,
      INFINITE: true,
    },
    HANDGUN: {
      NAME: 'Handgun',
      DAMAGE: 28,
      SPEED: 850,
      COOLDOWN: 180, // ms (fast fire)
      SPREAD: 4, // degrees
      MAX_AMMO: 60,
      START_AMMO: 45,
      KNOCKBACK: 120,
    },
    SHOTGUN: {
      NAME: 'Shotgun',
      DAMAGE: 32, // per pellet (x7 pellets = ~224 damage point blank)
      SPEED: 750,
      COOLDOWN: 850, // ms (slow fire)
      PELLETS: 7,
      SPREAD: 36, // degrees wide
      MAX_AMMO: 30,
      START_AMMO: 20,
      KNOCKBACK: 420,
    }
  },

  ENEMIES: {
    ZOMBIE: {
      HP: 75,
      SPEED: 110,
      DAMAGE: 16,
      ATTACK_COOLDOWN: 900,
      SCORE: 10,
    },
    SKELETON: {
      HP: 50,
      SPEED: 165,
      DAMAGE: 12,
      ATTACK_COOLDOWN: 700,
      SCORE: 15,
    },
    BRUTE: {
      HP: 260,
      SPEED: 85,
      DAMAGE: 35,
      ATTACK_COOLDOWN: 1200,
      SCORE: 50,
    }
  }
};
