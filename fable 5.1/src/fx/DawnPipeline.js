import Phaser from 'phaser';

/**
 * DawnPipeline - a mild PostFX colour grade for the main (world) camera:
 * cool blue cast + a little contrast + a soft vignette at night, warming up
 * and flattening out as dawn breaks. Driven by `setProgress(0..1)`.
 *
 * Attach to the GameScene camera ONLY (keep the HUD scene unlit/ungraded):
 *   const dawn = DawnPipeline.attach(this.cameras.main);   // returns the instance (or null if not WebGL)
 *   dawn.setProgress(progress01);                           // every frame or when it changes
 *   DawnPipeline.detach(this.cameras.main);                 // on shutdown (optional; camera destroy handles it)
 */
const FRAG = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform float uProgress;
uniform float uStrength;
varying vec2 outTexCoord;

void main () {
  vec4 src = texture2D(uMainSampler, outTexCoord);
  vec3 c = src.rgb;
  float p = clamp(uProgress, 0.0, 1.0);
  float day = smoothstep(0.72, 1.0, p);

  // colour cast: cool at night -> gently warm at dawn -> neutral at day
  vec3 night = vec3(0.90, 0.96, 1.14);
  vec3 dawn  = vec3(1.08, 0.98, 0.90);
  vec3 grade = mix(night, dawn, smoothstep(0.65, 0.92, p));
  grade = mix(grade, vec3(1.0), smoothstep(0.92, 1.0, p));
  c *= grade;

  // contrast (more at night)
  float contrast = mix(1.10, 1.0, day);
  c = (c - 0.5) * contrast + 0.5;

  // vignette
  vec2 d = (outTexCoord - 0.5) * vec2(1.0, 0.75);
  float r = length(d) * 2.0;
  float vig = 1.0 - smoothstep(0.55, 1.35, r) * mix(0.55, 0.18, day);
  c *= vig;

  c = mix(src.rgb, c, uStrength);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), src.a);
}
`;

export default class DawnPipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  constructor(game) {
    super({ game, name: 'Dawn', fragShader: FRAG });
    this.progress = 0;
    this.strength = 1;
  }

  setProgress(p) { this.progress = Phaser.Math.Clamp(p, 0, 1); return this; }
  setStrength(s) { this.strength = Phaser.Math.Clamp(s, 0, 1); return this; }

  onPreRender() {
    this.set1f('uProgress', this.progress);
    this.set1f('uStrength', this.strength);
  }

  /** Registers the pipeline once and applies it to the given camera. Returns the instance or null. */
  static attach(camera) {
    const renderer = camera.scene.sys.game.renderer;
    if (renderer.type !== Phaser.WEBGL) return null;
    if (!renderer.pipelines.postPipelineClasses.has('Dawn')) {
      renderer.pipelines.addPostPipeline('Dawn', DawnPipeline);
    }
    const existing = camera.getPostPipeline(DawnPipeline);
    if (existing && !Array.isArray(existing)) return existing;
    camera.setPostPipeline(DawnPipeline);
    const inst = camera.getPostPipeline(DawnPipeline);
    return Array.isArray(inst) ? inst[0] || null : inst;
  }

  static detach(camera) {
    if (camera && camera.removePostPipeline) camera.removePostPipeline(DawnPipeline);
  }
}
