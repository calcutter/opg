export type WeaponId = 'shovel' | 'handgun' | 'shotgun';

export type EnemyType = 'zombie' | 'skeleton' | 'brute';

export type PickupType =
  | 'handgun'
  | 'shotgun'
  | 'ammo_handgun'
  | 'ammo_shotgun'
  | 'medkit'
  | 'flashlight';

export interface GameSettings {
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
  fullscreen: boolean;
}

export interface WeaponConfig {
  id: WeaponId;
  name: string;
  fireRateMs: number;
  damage: number;
  range: number;
  knockback: number;
  spreadRad: number;
  pellets: number;
  projectileSpeed: number;
  infiniteAmmo: boolean;
  startAmmo: number;
  pickupAmmo: number;
  maxAmmo: number;
  muzzleLightRadius: number;
  muzzleLightIntensity: number;
  screenShake: number;
}

export interface LightSource {
  id: string;
  x: number;
  y: number;
  radius: number;
  intensity: number;
  r: number;
  g: number;
  b: number;
  flickerSpeed?: number;
  flickerAmount?: number;
  phase?: number;
  ttl?: number; // optional temporary light (e.g. muzzle flash)
  maxTtl?: number;
}

export interface HUDState {
  hp: number;
  maxHp: number;
  timeRemainingSec: number;
  totalDurationSec: number;
  phaseName: string;
  activeWeapon: WeaponId;
  unlockedWeapons: Record<WeaponId, boolean>;
  ammo: Record<WeaponId, number>;
  hasFlashlight: boolean;
  flashlightOn: boolean;
  kills: number;
  cratesBroken: number;
  isPaused: boolean;
  isTouchDevice: boolean;
}

export interface RunStats {
  victory: boolean;
  survivedSec: number;
  totalDurationSec: number;
  kills: number;
  zombiesKilled: number;
  skeletonsKilled: number;
  cratesBroken: number;
  foundFlashlight: boolean;
}

export interface BuildingFootprint {
  x: number; // world px center
  y: number;
  width: number;
  height: number;
  style: number; // 0, 1, 2
}

export interface MapData {
  tileSize: number;
  widthTiles: number;
  heightTiles: number;
  worldWidth: number;
  worldHeight: number;
  groundLayer: number[][]; // tile indices into tileset
  waterMask: boolean[][]; // true where stream water is impassable (not bridge)
  bridgeMask: boolean[][];
  spawnX: number;
  spawnY: number;
  buildings: BuildingFootprint[];
  trees: Array<{ x: number; y: number; variant: number; scale: number }>;
  shrubs: Array<{ x: number; y: number; variant: number }>;
  boulders: Array<{ x: number; y: number; variant: number; radius: number }>;
  torches: Array<{ x: number; y: number }>;
  crates: Array<{ x: number; y: number; guaranteedLoot?: PickupType }>;
  flashlightPos: { x: number; y: number };
}

declare global {
  interface Window {
    opgDesktop?: {
      isElectron: boolean;
      platform: string;
      getFullscreen: () => Promise<boolean>;
      setFullscreen: (enabled: boolean) => Promise<boolean>;
      quit?: () => void;
    };
  }
}
