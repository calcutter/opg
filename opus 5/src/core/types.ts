import type { EnemyType } from '../config';

export enum Terrain {
  Grass = 0,
  Dirt = 1,
  Path = 2,
  Snow = 3,
  Rocky = 4,
  Mud = 5,
  WaterShallow = 6,
  WaterDeep = 7,
}

export type SurfaceKind = 'grass' | 'dirt' | 'stone' | 'wood' | 'water' | 'snow';

export type LootKind =
  | 'handgun' | 'shotgun' | 'flashlight'
  | 'ammo_light' | 'ammo_shell' | 'health' | 'nothing';

export interface PropSpec {
  key: string;
  /** World pixel position of the sprite ORIGIN (see manifest origins). */
  x: number;
  y: number;
  group: string;
  flipX?: boolean;
  /** Collision box in world px, or null for decorative-only props. */
  body?: { x: number; y: number; w: number; h: number } | null;
  /** The sprite's upper region draws above the player (tree canopies). */
  canopy?: boolean;
  depthBias?: number;
}

export interface CrateSpec { x: number; y: number; loot: LootKind; }
export interface TorchSpec { x: number; y: number; }

export interface MapData {
  seed: number;
  width: number;
  height: number;
  /** Terrain enum per tile, row-major, length width*height. */
  terrain: Uint8Array;
  /** 1 = solid, nothing may walk here (deep water, building footprints, big rocks). */
  blocked: Uint8Array;
  /** 1 = a sensible place to stand / spawn on. Excludes blocked, water and prop footprints. */
  open: Uint8Array;
  props: PropSpec[];
  buildings: PropSpec[];
  bridges: PropSpec[];
  torches: TorchSpec[];
  crates: CrateSpec[];
  playerSpawn: { x: number; y: number };
  /** Debug/ambience: where the village centre ended up. */
  villageCenter: { x: number; y: number };
}

export interface LightHandle {
  x: number;
  y: number;
  radius: number;
  color: number;
  intensity: number;
  /** 0 = steady, 0.25 = heavy flicker. */
  flicker: number;
  /** Set false to hide without removing. */
  on: boolean;
  /** Internal: per-light random phase. */
  _phase?: number;
  /** For temporary lights. */
  _life?: number;
  _maxLife?: number;
}

export interface Settings {
  sfxVolume: number;
  musicVolume: number;
  fullscreen: boolean;
  showFps: boolean;
  screenShake: boolean;
}

export interface SpawnRequest { x: number; y: number; type: EnemyType; }
