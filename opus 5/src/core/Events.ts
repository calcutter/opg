/** Every cross-system message. Systems talk through scene.events, never by reaching inside each other. */
export const EV = {
  PLAYER_DAMAGED: 'player-damaged',       // (hp:number, maxHp:number, amount:number)
  PLAYER_HEALED: 'player-healed',         // (hp:number, maxHp:number, amount:number)
  PLAYER_DIED: 'player-died',             // ()
  ENEMY_SPAWNED: 'enemy-spawned',         // (type:EnemyType, x:number, y:number)
  ENEMY_KILLED: 'enemy-killed',           // (type:EnemyType, x:number, y:number, score:number)
  ENEMY_HIT: 'enemy-hit',                 // (x:number, y:number, angle:number, kind:'flesh'|'bone')
  WEAPON_CHANGED: 'weapon-changed',       // (id:WeaponId)
  WEAPON_ACQUIRED: 'weapon-acquired',     // (id:WeaponId)
  AMMO_CHANGED: 'ammo-changed',           // (id:WeaponId, ammo:number, max:number)
  WEAPON_FIRED: 'weapon-fired',           // (id:WeaponId, x:number, y:number, angle:number)
  DRY_FIRE: 'dry-fire',                   // ()
  CRATE_HIT: 'crate-hit',                 // (x:number, y:number)
  CRATE_BROKEN: 'crate-broken',           // (x:number, y:number)
  PICKUP_TAKEN: 'pickup-taken',           // (kind:string, x:number, y:number)
  FLASHLIGHT_ACQUIRED: 'flashlight-acquired', // ()
  FLASHLIGHT_TOGGLED: 'flashlight-toggled',   // (on:boolean)
  WAVE_SURGE: 'wave-surge',               // (index:number)
  DAWN_STARTED: 'dawn-started',           // ()
  TIME_TICK: 'time-tick',                 // (elapsed:number, remaining:number, progress:number)
  GAME_WON: 'game-won',                   // (stats:RunStats)
  GAME_OVER: 'game-over',                 // (stats:RunStats)
  SHAKE: 'shake',                         // (intensity:number, durationMs:number)
  LIGHT_PULSE: 'light-pulse',             // (x,y,radius,color,durationMs,intensity?)
  PAUSE_TOGGLED: 'pause-toggled',         // (paused:boolean)
  SETTINGS_CHANGED: 'settings-changed',   // (settings:Settings)
  HUD_MESSAGE: 'hud-message',             // (text:string, durationMs?:number, color?:number)
} as const;

export interface RunStats {
  kills: number;
  survived: number;
  score: number;
  cratesBroken: number;
  shotsFired: number;
  won: boolean;
}
