import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config/constants';
import { LightSource } from '../types/game';

export const LIGHTING_PIPELINE_KEY = 'OPGLighting';
export const MAX_LIGHTS = 24;

export interface ShaderLightInput {
  x: number;
  y: number;
  radius: number;
  intensity: number;
  r: number;
  g: number;
  b: number;
}

export interface LightingUpdateParams {
  timeProgress: number;
  playerX: number;
  playerY: number;
  playerLightRadius?: number;
  flashlightEnabled: boolean;
  flashlightDirX: number;
  flashlightDirY: number;
  flashlightRange?: number;
  flashlightHalfAngle?: number;
  extraLights?: LightSource[];
  damageFlash?: number;
}

const FRAG_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

#define MAX_LIGHTS 24

uniform sampler2D uMainSampler;
varying vec2 outTexCoord;

uniform vec2 uResolution;
uniform vec3 uAmbientColor;
uniform float uSunGlow;
uniform float uDaylight;

uniform vec2 uPlayerPos;
uniform float uPlayerRadius;

uniform float uFlashlightEnabled;
uniform vec2 uFlashlightDir;
uniform float uFlashlightRange;
uniform float uFlashlightHalfAngle;

uniform int uLightCount;
uniform vec4 uLightPosRadInt[MAX_LIGHTS];
uniform vec3 uLightColors[MAX_LIGHTS];

uniform float uDamageFlash;

void main() {
  vec4 texColor = texture2D(uMainSampler, outTexCoord);

  // Convert WebGL UV (0,0 = bottom-left, 1,1 = top-right) to Phaser screen space
  // (0,0 = top-left, uResolution = bottom-right) so light geometry is aspect-correct.
  vec2 fragPos = vec2(
    outTexCoord.x * uResolution.x,
    (1.0 - outTexCoord.y) * uResolution.y
  );

  vec3 totalLight = vec3(0.0);
  vec3 bloomLight = vec3(0.0);

  // 1. Player personal gameplay aura (always keeps immediate footing readable)
  float pRadius = max(uPlayerRadius, 1.0);
  float pDist = length(fragPos - uPlayerPos);
  if (pDist < pRadius) {
    float pNorm = 1.0 - (pDist / pRadius);
    float pFalloff = pNorm * pNorm * (0.45 + 0.55 * pNorm);
    float pCore = pNorm * pNorm * pNorm * 0.35;
    float auraScale = 1.0 - (uDaylight * 0.55);
    vec3 auraColor = vec3(0.84, 0.89, 0.97);
    totalLight += auraColor * (pFalloff * 0.78 + pCore) * auraScale;
    bloomLight += auraColor * (pCore * 0.08 * auraScale);
  }

  // 2. Volumetric directional flashlight cone
  if (uFlashlightEnabled > 0.5) {
    // Slightly pull origin back along beam so there is no dark gap at the player's feet
    vec2 beamOrigin = uPlayerPos - (uFlashlightDir * 10.0);
    vec2 fromPlayer = fragPos - beamOrigin;
    float fDist = length(fromPlayer);
    float fRange = max(uFlashlightRange, 1.0);
    if (fDist < fRange && fDist > 0.001) {
      vec2 dirToFrag = fromPlayer / fDist;
      float cosAngle = dot(dirToFrag, uFlashlightDir);
      float outerCos = cos(uFlashlightHalfAngle);
      float innerCos = cos(uFlashlightHalfAngle * 0.50);
      float coneSoft = smoothstep(outerCos, innerCos, cosAngle);
      float coneCore = smoothstep(
        cos(uFlashlightHalfAngle * 0.72),
        cos(uFlashlightHalfAngle * 0.16),
        cosAngle
      );
      float distNorm = clamp(1.0 - (fDist / fRange), 0.0, 1.0);
      float distFalloff = pow(distNorm, 1.30);
      float beam = (coneSoft * 0.85 + coneCore * 0.45) * distFalloff;
      vec3 flashColor = vec3(1.0, 0.96, 0.86);
      float flashScale = 1.0 - (uDaylight * 0.45);
      totalLight += flashColor * (beam * 1.18 * flashScale);
      bloomLight += flashColor * (coneCore * distFalloff * 0.11 * flashScale);
    }
  }

  // 3. Dynamic point lights (torches, glowing pickups, muzzle flashes)
  for (int i = 0; i < MAX_LIGHTS; i++) {
    if (i >= uLightCount) {
      break;
    }
    vec4 lData = uLightPosRadInt[i];
    float radius = lData.z;
    float intensity = lData.w;
    if (radius <= 0.5 || intensity <= 0.001) {
      continue;
    }
    vec2 diff = fragPos - lData.xy;
    float distSq = dot(diff, diff);
    float radSq = radius * radius;
    if (distSq < radSq) {
      float dist = sqrt(distSq);
      float norm = 1.0 - (dist / radius);
      float atten = norm * norm * (0.55 + 0.45 * norm) * intensity;
      vec3 lColor = uLightColors[i];
      totalLight += lColor * atten;
      float core = norm * norm * norm * intensity;
      bloomLight += lColor * (core * 0.15);
    }
  }

  // 4. Warm eastern sunrise horizon gradient (top-right in WebGL UV space)
  float horizonGrad = clamp(outTexCoord.x * 0.58 + outTexCoord.y * 0.52 - 0.12, 0.0, 1.0);
  vec3 sunHorizon = vec3(1.0, 0.64, 0.36) * (horizonGrad * uSunGlow * 0.52);

  // 5. Compose final lighting with warm bloom lift
  vec3 combinedLight = min(uAmbientColor + sunHorizon + totalLight, vec3(1.45));
  vec3 litColor = texColor.rgb * combinedLight + bloomLight * (0.35 + 0.65 * texColor.rgb);

  // 6. Subtle atmospheric vignette (eases up as daylight breaks)
  vec2 centered = outTexCoord - vec2(0.5);
  float edgeDist = length(centered * vec2(1.24, 1.04));
  float vigStrength = mix(0.42, 0.14, uDaylight);
  float vignette = 1.0 - smoothstep(0.46, 0.98, edgeDist) * vigStrength;
  litColor *= vignette;

  // 7. Visceral crimson edge pulse on player damage
  if (uDamageFlash > 0.001) {
    float dmgEdge = smoothstep(0.20, 0.86, edgeDist);
    vec3 crimson = vec3(0.88, 0.06, 0.08);
    litColor = mix(litColor, crimson, clamp(dmgEdge * uDamageFlash * 0.68, 0.0, 0.85));
    litColor += crimson * (uDamageFlash * 0.12);
  }

  gl_FragColor = vec4(litColor, texColor.a);
}
`;

interface AmbientStop {
  t: number;
  r: number;
  g: number;
  b: number;
  sunGlow: number;
}

const AMBIENT_STOPS: readonly AmbientStop[] = [
  { t: 0.0, r: 0.08, g: 0.10, b: 0.17, sunGlow: 0.0 },
  { t: 0.45, r: 0.08, g: 0.10, b: 0.17, sunGlow: 0.0 },
  { t: 0.55, r: 0.06, g: 0.08, b: 0.14, sunGlow: 0.0 },
  { t: 0.65, r: 0.06, g: 0.08, b: 0.14, sunGlow: 0.0 },
  { t: 0.82, r: 0.15, g: 0.17, b: 0.28, sunGlow: 0.14 },
  { t: 0.94, r: 0.46, g: 0.34, b: 0.30, sunGlow: 0.58 },
  { t: 1.0, r: 0.96, g: 0.91, b: 0.82, sunGlow: 0.36 },
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

export function getPhaseName(progress: number): string {
  const p = clamp01(progress);
  if (p < 0.22) return 'MIDNIGHT';
  if (p < 0.45) return 'DEEP NIGHT';
  if (p < 0.65) return 'WITCHING HOUR';
  if (p < 0.82) return 'PRE-DAWN';
  if (p < 0.94) return 'FIRST LIGHT';
  return 'SUNRISE';
}

export class LightingPipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  private viewportW = GAME_WIDTH;
  private viewportH = GAME_HEIGHT;

  private ambientR = 0.08;
  private ambientG = 0.10;
  private ambientB = 0.17;
  private sunGlow = 0.0;
  private daylight = 0.0;

  private playerX = GAME_WIDTH * 0.5;
  private playerY = GAME_HEIGHT * 0.5;
  private playerRadius = 155;

  private flashlightEnabled = false;
  private flashlightDirX = 1;
  private flashlightDirY = 0;
  private flashlightRange = 480;
  private flashlightHalfAngle = 0.44;

  private lightCount = 0;
  private readonly lightPosRadInt = new Float32Array(MAX_LIGHTS * 4);
  private readonly lightColors = new Float32Array(MAX_LIGHTS * 3);

  private damageFlash = 0;

  constructor(game: Phaser.Game) {
    super({
      game,
      name: LIGHTING_PIPELINE_KEY,
      fragShader: FRAG_SHADER,
    });
  }

  public static getPhaseName(progress: number): string {
    return getPhaseName(progress);
  }

  public setTimeProgress(progress: number): void {
    const p = clamp01(progress);

    let lower = AMBIENT_STOPS[0];
    let upper = AMBIENT_STOPS[AMBIENT_STOPS.length - 1];
    for (let i = 0; i < AMBIENT_STOPS.length - 1; i++) {
      if (p >= AMBIENT_STOPS[i].t && p <= AMBIENT_STOPS[i + 1].t) {
        lower = AMBIENT_STOPS[i];
        upper = AMBIENT_STOPS[i + 1];
        break;
      }
    }

    const span = Math.max(upper.t - lower.t, 0.0001);
    const f = smoothstep01((p - lower.t) / span);

    this.ambientR = lower.r + (upper.r - lower.r) * f;
    this.ambientG = lower.g + (upper.g - lower.g) * f;
    this.ambientB = lower.b + (upper.b - lower.b) * f;
    this.sunGlow = lower.sunGlow + (upper.sunGlow - lower.sunGlow) * f;
    this.daylight = smoothstep01((p - 0.86) / 0.14);
  }

  public setPlayerLight(screenX: number, screenY: number, radius = 155): void {
    this.playerX = screenX;
    this.playerY = screenY;
    this.playerRadius = radius;
  }

  public setFlashlight(
    enabled: boolean,
    dirX: number,
    dirY: number,
    range = 480,
    halfAngle = 0.44
  ): void {
    this.flashlightEnabled = enabled;
    const len = Math.hypot(dirX, dirY);
    if (len > 0.0001) {
      this.flashlightDirX = dirX / len;
      this.flashlightDirY = dirY / len;
    } else {
      this.flashlightDirX = 1;
      this.flashlightDirY = 0;
    }
    this.flashlightRange = range;
    this.flashlightHalfAngle = halfAngle;
  }

  public setLights(lights: ShaderLightInput[]): void {
    const count = Math.min(lights.length, MAX_LIGHTS);
    this.lightCount = count;

    for (let i = 0; i < count; i++) {
      const l = lights[i];
      const base4 = i * 4;
      this.lightPosRadInt[base4] = l.x;
      this.lightPosRadInt[base4 + 1] = l.y;
      this.lightPosRadInt[base4 + 2] = l.radius;
      this.lightPosRadInt[base4 + 3] = l.intensity;

      const base3 = i * 3;
      this.lightColors[base3] = l.r;
      this.lightColors[base3 + 1] = l.g;
      this.lightColors[base3 + 2] = l.b;
    }

    for (let i = count; i < MAX_LIGHTS; i++) {
      const base4 = i * 4;
      this.lightPosRadInt[base4] = 0;
      this.lightPosRadInt[base4 + 1] = 0;
      this.lightPosRadInt[base4 + 2] = 0;
      this.lightPosRadInt[base4 + 3] = 0;

      const base3 = i * 3;
      this.lightColors[base3] = 0;
      this.lightColors[base3 + 1] = 0;
      this.lightColors[base3 + 2] = 0;
    }
  }

  public setDamageFlash(amount: number): void {
    this.damageFlash = clamp01(amount);
  }

  public setViewportSize(w: number, h: number): void {
    this.viewportW = Math.max(1, w);
    this.viewportH = Math.max(1, h);
  }

  public onPreRender(): void {
    this.set2f('uResolution', this.viewportW, this.viewportH);
    this.set3f('uAmbientColor', this.ambientR, this.ambientG, this.ambientB);
    this.set1f('uSunGlow', this.sunGlow);
    this.set1f('uDaylight', this.daylight);

    this.set2f('uPlayerPos', this.playerX, this.playerY);
    this.set1f('uPlayerRadius', this.playerRadius);

    this.set1f('uFlashlightEnabled', this.flashlightEnabled ? 1.0 : 0.0);
    this.set2f('uFlashlightDir', this.flashlightDirX, this.flashlightDirY);
    this.set1f('uFlashlightRange', this.flashlightRange);
    this.set1f('uFlashlightHalfAngle', this.flashlightHalfAngle);

    this.set1i('uLightCount', this.lightCount);
    this.set4fv('uLightPosRadInt', this.lightPosRadInt);
    this.set3fv('uLightColors', this.lightColors);

    this.set1f('uDamageFlash', this.damageFlash);
  }
}

interface CandidateLight {
  x: number;
  y: number;
  radius: number;
  intensity: number;
  r: number;
  g: number;
  b: number;
  priority: number;
  distSq: number;
}

export class LightingController {
  private readonly scene: Phaser.Scene;
  private readonly camera: Phaser.Cameras.Scene2D.Camera;
  private pipeline: LightingPipeline | null = null;

  private readonly staticLights: LightSource[] = [];
  private readonly tempLights: LightSource[] = [];
  private readonly candidatePool: CandidateLight[] = [];
  private readonly shaderLights: ShaderLightInput[] = [];

  private elapsedSec = 0;
  private damageFlash = 0;
  private nextTempId = 0;
  private nextTorchId = 0;

  constructor(scene: Phaser.Scene, camera?: Phaser.Cameras.Scene2D.Camera) {
    this.scene = scene;
    this.camera = camera ?? scene.cameras.main;
    this.attachPipeline();
  }

  private attachPipeline(): void {
    const renderer = this.scene.renderer;
    if (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)) {
      this.pipeline = null;
      return;
    }

    try {
      if (!renderer.pipelines.getPostPipeline(LIGHTING_PIPELINE_KEY)) {
        renderer.pipelines.addPostPipeline(LIGHTING_PIPELINE_KEY, LightingPipeline);
      }

      const existing = this.camera.getPostPipeline(LIGHTING_PIPELINE_KEY);
      if (existing instanceof LightingPipeline) {
        this.pipeline = existing;
      } else if (Array.isArray(existing) && existing.length > 0 && existing[0] instanceof LightingPipeline) {
        this.pipeline = existing[0];
      } else {
        this.camera.setPostPipeline(LIGHTING_PIPELINE_KEY);
        const attached = this.camera.getPostPipeline(LIGHTING_PIPELINE_KEY);
        if (attached instanceof LightingPipeline) {
          this.pipeline = attached;
        } else if (Array.isArray(attached) && attached.length > 0 && attached[0] instanceof LightingPipeline) {
          this.pipeline = attached[0];
        }
      }

      if (this.pipeline) {
        this.pipeline.setViewportSize(this.camera.width || GAME_WIDTH, this.camera.height || GAME_HEIGHT);
      }
    } catch {
      this.pipeline = null;
    }
  }

  public isWebGLActive(): boolean {
    return this.pipeline !== null;
  }

  public getPipeline(): LightingPipeline | null {
    return this.pipeline;
  }

  public setStaticLights(lights: LightSource[]): void {
    this.staticLights.length = 0;
    for (let i = 0; i < lights.length; i++) {
      this.staticLights.push(lights[i]);
    }
  }

  public addStaticLight(light: LightSource): void {
    this.staticLights.push(light);
  }

  public removeStaticLight(id: string): void {
    const idx = this.staticLights.findIndex((l) => l.id === id);
    if (idx >= 0) {
      this.staticLights.splice(idx, 1);
    }
  }

  public addTorch(x: number, y: number, id?: string): LightSource {
    const torchId = id ?? `torch_${this.nextTorchId++}`;
    const phase = (x * 0.031 + y * 0.017) % (Math.PI * 2);
    const torch: LightSource = {
      id: torchId,
      x,
      y,
      radius: 215,
      intensity: 1.05,
      r: 1.0,
      g: 0.62,
      b: 0.24,
      flickerSpeed: 5.5 + ((this.nextTorchId * 1.37) % 2.4),
      flickerAmount: 0.14,
      phase,
    };
    this.staticLights.push(torch);
    return torch;
  }

  public addTempLight(options: {
    x: number;
    y: number;
    radius: number;
    intensity: number;
    r: number;
    g: number;
    b: number;
    ttlSec: number;
  }): void {
    if (options.ttlSec <= 0 || options.radius <= 0 || options.intensity <= 0) {
      return;
    }
    this.tempLights.push({
      id: `tmp_${this.nextTempId++}`,
      x: options.x,
      y: options.y,
      radius: options.radius,
      intensity: options.intensity,
      r: options.r,
      g: options.g,
      b: options.b,
      ttl: options.ttlSec,
      maxTtl: options.ttlSec,
    });
  }

  public addMuzzleFlash(
    x: number,
    y: number,
    radius: number,
    intensity: number,
    ttlSec = 0.085
  ): void {
    this.addTempLight({
      x,
      y,
      radius,
      intensity,
      r: 1.0,
      g: 0.84,
      b: 0.48,
      ttlSec,
    });
  }

  public triggerDamageFlash(amount = 0.85): void {
    this.damageFlash = Math.min(1, Math.max(this.damageFlash, amount));
  }

  public update(dtSec: number, params: LightingUpdateParams): void {
    this.elapsedSec += dtSec;

    // Update temporary lights (muzzle flashes, bursts)
    for (let i = this.tempLights.length - 1; i >= 0; i--) {
      const l = this.tempLights[i];
      if (l.ttl !== undefined) {
        l.ttl -= dtSec;
        if (l.ttl <= 0) {
          this.tempLights.splice(i, 1);
        }
      }
    }

    // Decay internal damage flash
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dtSec * 3.2);
    }

    if (!this.pipeline) {
      return;
    }

    const cam = this.camera;
    const viewW = cam.width || GAME_WIDTH;
    const viewH = cam.height || GAME_HEIGHT;
    const zoom = cam.zoom || 1;
    const hasWorldView = cam.worldView.width > 0 && cam.worldView.height > 0;
    const originX = hasWorldView ? cam.worldView.x : cam.scrollX;
    const originY = hasWorldView ? cam.worldView.y : cam.scrollY;

    const toScreenX = (wx: number): number => (wx - originX) * zoom;
    const toScreenY = (wy: number): number => (wy - originY) * zoom;

    this.pipeline.setViewportSize(viewW, viewH);
    this.pipeline.setTimeProgress(params.timeProgress);

    const playerScreenX = toScreenX(params.playerX);
    const playerScreenY = toScreenY(params.playerY);
    const playerRadius = (params.playerLightRadius ?? 155) * zoom;
    this.pipeline.setPlayerLight(playerScreenX, playerScreenY, playerRadius);

    this.pipeline.setFlashlight(
      params.flashlightEnabled,
      params.flashlightDirX,
      params.flashlightDirY,
      (params.flashlightRange ?? 480) * zoom,
      params.flashlightHalfAngle ?? 0.44
    );

    const effectiveDamage =
      params.damageFlash !== undefined
        ? Math.max(this.damageFlash, params.damageFlash)
        : this.damageFlash;
    this.pipeline.setDamageFlash(effectiveDamage);

    // Collect on-screen lights and select top MAX_LIGHTS
    this.candidatePool.length = 0;

    const pushLight = (light: LightSource, priority: number): void => {
      const sx = toScreenX(light.x);
      const sy = toScreenY(light.y);
      let radius = light.radius * zoom;
      let intensity = light.intensity;

      if (light.ttl !== undefined && light.maxTtl !== undefined && light.maxTtl > 0) {
        const lifeFrac = clamp01(light.ttl / light.maxTtl);
        intensity *= Math.pow(lifeFrac, 1.35);
      }

      if (light.flickerAmount && light.flickerAmount > 0) {
        const speed = light.flickerSpeed ?? 6.0;
        const phase = light.phase ?? 0;
        const t = this.elapsedSec;
        const noise =
          Math.sin(t * speed + phase) * 0.55 +
          Math.sin(t * speed * 2.37 + phase * 1.71) * 0.30 +
          Math.sin(t * speed * 5.13 + phase * 0.63) * 0.15;
        intensity *= 1 + noise * light.flickerAmount;
        radius *= 1 + noise * (light.flickerAmount * 0.28);
      }

      if (intensity <= 0.002 || radius <= 1) {
        return;
      }

      // Cull lights completely outside camera viewport
      if (sx + radius < 0 || sx - radius > viewW || sy + radius < 0 || sy - radius > viewH) {
        return;
      }

      const dx = sx - playerScreenX;
      const dy = sy - playerScreenY;
      this.candidatePool.push({
        x: sx,
        y: sy,
        radius,
        intensity,
        r: light.r,
        g: light.g,
        b: light.b,
        priority,
        distSq: dx * dx + dy * dy,
      });
    };

    // Temp lights (muzzle flashes) get highest priority so they are never culled
    for (let i = 0; i < this.tempLights.length; i++) {
      pushLight(this.tempLights[i], 2);
    }

    // Dynamic per-frame lights (e.g. glowing pickups)
    if (params.extraLights) {
      for (let i = 0; i < params.extraLights.length; i++) {
        pushLight(params.extraLights[i], 1);
      }
    }

    // Static world lights (torches)
    for (let i = 0; i < this.staticLights.length; i++) {
      pushLight(this.staticLights[i], 0);
    }

    if (this.candidatePool.length > MAX_LIGHTS) {
      this.candidatePool.sort((a, b) => {
        if (b.priority !== a.priority) {
          return b.priority - a.priority;
        }
        return a.distSq - b.distSq;
      });
    }

    const count = Math.min(this.candidatePool.length, MAX_LIGHTS);
    this.shaderLights.length = count;
    for (let i = 0; i < count; i++) {
      const c = this.candidatePool[i];
      this.shaderLights[i] = {
        x: c.x,
        y: c.y,
        radius: c.radius,
        intensity: c.intensity,
        r: c.r,
        g: c.g,
        b: c.b,
      };
    }

    this.pipeline.setLights(this.shaderLights);
  }

  public destroy(): void {
    this.staticLights.length = 0;
    this.tempLights.length = 0;
    this.candidatePool.length = 0;
    this.shaderLights.length = 0;
    if (this.pipeline) {
      this.camera.removePostPipeline(LIGHTING_PIPELINE_KEY);
      this.pipeline = null;
    }
  }
}
