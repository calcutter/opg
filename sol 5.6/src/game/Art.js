import Phaser from 'phaser';

// Everything in OPG is drawn at boot. Keeping the art procedural makes the
// desktop and native bundles small, and gives all platforms identical pixels.
const C = {
  ink: 0x080b13, outline: 0x121925, cream: 0xf4e5c2, white: 0xdce7dd,
  grass: 0x263b35, grass2: 0x30483c, moss: 0x46634b, pine: 0x17312e,
  wood: 0x704b35, wood2: 0x9a6a42, roof: 0x4b3840, roof2: 0x75504b,
  stone: 0x61706d, stone2: 0x89928a, water: 0x244b5d, water2: 0x3d7180,
  blood: 0xc6474f, bone: 0xd3ceb0, gold: 0xe9b95c, blue: 0x68a4b8,
  skin: 0xd19a70, shirt: 0x54778a, zombie: 0x78915b, purple: 0x8b729f,
};

const texture = (scene, key, w, h, paint) => {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  paint(g, w, h);
  g.generateTexture(key, w, h);
  g.destroy();
};
const alias = (scene, key, source) => {
  if (scene.textures.exists(key) || !scene.textures.exists(source)) return;
  scene.textures.addImage(key, scene.textures.get(source).getSourceImage());
};
const rect = (g, color, x, y, w, h, radius = 0) => {
  g.fillStyle(color, 1);
  radius ? g.fillRoundedRect(x, y, w, h, radius) : g.fillRect(x, y, w, h);
};
const circle = (g, color, x, y, r, alpha = 1) => g.fillStyle(color, alpha).fillCircle(x, y, r);
const line = (g, color, width, ...pts) => {
  g.lineStyle(width, color, 1).beginPath().moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.strokePath();
};
const poly = (g, color, points) => g.fillStyle(color, 1).fillPoints(points.map(([x, y]) => new Phaser.Geom.Point(x, y)), true);
const speckle = (g, seed, count, w, h, colors) => {
  let n = seed >>> 0;
  for (let i = 0; i < count; i += 1) {
    n = (n * 1664525 + 1013904223) >>> 0; const x = n % w;
    n = (n * 1664525 + 1013904223) >>> 0; const y = n % h;
    n = (n * 1664525 + 1013904223) >>> 0;
    rect(g, colors[n % colors.length], x, y, 2 + (n % 3), 1 + (n % 2));
  }
};

const ground = (scene, key, seed, base) => texture(scene, key, 64, 64, (g) => {
  rect(g, base, 0, 0, 64, 64);
  speckle(g, seed, 30, 64, 64, [0x21342f, 0x354d3e, 0x3b5542]);
  line(g, 0x4a6247, 1, 8, 47, 10, 42, 12, 48);
  line(g, 0x182a28, 1, 44, 17, 47, 12, 48, 18);
});

const character = (scene, key, colors, undead = false) => texture(scene, key, 56, 56, (g) => {
  circle(g, C.ink, 28, 30, 23, .55);
  // boots, body and shoulders are intentionally asymmetric so rotation reads.
  rect(g, C.outline, 8, 18, 35, 26, 8);
  circle(g, colors.body, 25, 30, 17);
  circle(g, colors.sleeve, 18, 17, 7); circle(g, colors.sleeve, 18, 43, 7);
  circle(g, C.outline, 38, 30, 12); circle(g, colors.head, 39, 30, 9);
  rect(g, colors.hair, 37, 21, 7, 4, 2);
  if (undead) {
    circle(g, 0xe86b62, 43, 27, 2); circle(g, 0x161a17, 43, 34, 2);
    line(g, 0x4e352e, 2, 28, 22, 33, 26); rect(g, C.blood, 14, 31, 6, 3);
  } else {
    circle(g, C.ink, 45, 27, 1.5); circle(g, C.ink, 45, 34, 1.5);
    rect(g, C.gold, 23, 25, 6, 10, 2); // backpack clasp
  }
});

const building = (scene, key, roof, wall) => texture(scene, key, 192, 160, (g) => {
  // Big readable top-down cabin with a deep eave and warm windows.
  rect(g, C.ink, 10, 23, 172, 128, 8); rect(g, wall, 18, 46, 156, 104, 4);
  for (let y = 54; y < 145; y += 12) line(g, 0x4e392f, 2, 20, y, 172, y);
  poly(g, roof, [[5, 54], [40, 8], [154, 8], [187, 54], [166, 90], [25, 90]]);
  line(g, C.outline, 6, 6, 54, 40, 8, 154, 8, 187, 54);
  line(g, C.roof2, 3, 32, 43, 165, 43); line(g, C.roof2, 3, 43, 27, 154, 27);
  rect(g, 0x392d2b, 78, 99, 38, 51, 3); circle(g, C.gold, 108, 125, 3);
  rect(g, 0x2e3b3d, 31, 106, 30, 25, 3); rect(g, C.gold, 35, 110, 22, 17, 2);
  line(g, 0xb26c43, 2, 46, 110, 46, 127); line(g, 0xb26c43, 2, 35, 118, 57, 118);
  rect(g, 0x2a2023, 137, 2, 22, 32, 3); rect(g, 0x67706b, 141, 0, 14, 8, 2);
});

export function createTextures(scene) {
  if (!scene?.textures || scene.textures.exists('player')) return;

  ground(scene, 'ground-1', 41, C.grass); ground(scene, 'ground-2', 83, 0x293e35); ground(scene, 'ground-3', 177, 0x233831);
  texture(scene, 'path', 64, 64, (g) => { rect(g, 0x665a46, 0, 0, 64, 64); speckle(g, 13, 28, 64, 64, [0x75674f, 0x514a3c, 0x88765a]); });
  for (let f = 1; f <= 3; f += 1) texture(scene, `water-${f}`, 64, 64, (g) => {
    rect(g, C.water, 0, 0, 64, 64); for (let y = 7; y < 64; y += 13) line(g, C.water2, 2, (y * 3 + f * 7) % 20, y, 37 + (f * 5), y, 48 + f, y - 3);
  });
  // A generic water key helps static tilemaps; water-1..3 can be animated.
  texture(scene, 'water', 64, 64, (g) => { rect(g, C.water, 0, 0, 64, 64); for (let y = 8; y < 64; y += 14) line(g, C.water2, 2, 5, y, 37, y, 49, y - 3); });

  character(scene, 'player', { body: C.shirt, sleeve: 0x314f61, head: C.skin, hair: 0x49352d });
  character(scene, 'zombie', { body: 0x5d6e45, sleeve: 0x3c4d3b, head: C.zombie, hair: 0x403a2d }, true);
  character(scene, 'zombie2', { body: 0x69414a, sleeve: 0x3f3038, head: 0x84926a, hair: 0x2c2926 }, true);
  texture(scene, 'skeleton', 56, 56, (g) => {
    circle(g, C.ink, 27, 30, 21, .55); circle(g, C.bone, 37, 30, 11); rect(g, C.ink, 39, 25, 4, 4); rect(g, C.ink, 39, 33, 4, 4);
    line(g, C.bone, 6, 29, 29, 12, 29); line(g, C.bone, 4, 24, 22, 24, 39); line(g, C.bone, 4, 18, 20, 10, 13); line(g, C.bone, 4, 18, 38, 10, 47);
    line(g, C.bone, 3, 16, 25, 16, 34); line(g, C.bone, 2, 12, 25, 20, 25); line(g, C.bone, 2, 12, 33, 20, 33);
  });

  texture(scene, 'shovel', 68, 24, (g) => { line(g, C.outline, 8, 8, 12, 53, 12); line(g, C.wood2, 4, 8, 12, 52, 12); poly(g, C.stone2, [[50, 3], [66, 12], [50, 21], [44, 16], [44, 8]]); line(g, C.outline, 2, 50, 3, 66, 12, 50, 21); });
  texture(scene, 'handgun', 42, 24, (g) => { rect(g, C.outline, 3, 6, 37, 10, 3); rect(g, C.stone2, 6, 8, 31, 5, 2); poly(g, C.wood2, [[12, 14], [25, 14], [22, 23], [13, 21]]); });
  texture(scene, 'shotgun', 72, 20, (g) => { rect(g, C.outline, 3, 6, 66, 9, 3); rect(g, C.stone2, 25, 8, 43, 4); rect(g, C.wood2, 5, 7, 28, 7, 2); rect(g, C.gold, 34, 8, 6, 4); });

  building(scene, 'house', C.roof, C.wood); building(scene, 'house2', 0x3c4653, 0x766044);
  texture(scene, 'tree', 112, 128, (g) => {
    circle(g, C.ink, 55, 72, 46, .45); rect(g, 0x4f382b, 48, 62, 17, 60, 4);
    circle(g, C.pine, 55, 49, 43); circle(g, 0x24463a, 35, 69, 30); circle(g, 0x2e5541, 72, 71, 31); circle(g, 0x365f47, 55, 45, 25);
    poly(g, C.pine, [[55, 3], [25, 60], [85, 60]]); circle(g, 0x557053, 39, 47, 4); circle(g, 0x557053, 68, 35, 3);
  });
  texture(scene, 'shrub', 64, 48, (g) => { circle(g, C.ink, 32, 30, 22, .45); circle(g, 0x294a37, 19, 25, 15); circle(g, C.moss, 34, 19, 18); circle(g, 0x375d40, 47, 28, 14); circle(g, 0x8b6951, 25, 18, 3); circle(g, 0x8b6951, 44, 27, 3); });
  texture(scene, 'rock', 56, 42, (g) => { poly(g, C.outline, [[4, 32], [12, 10], [34, 3], [52, 20], [47, 38], [14, 40]]); poly(g, C.stone, [[9, 30], [16, 12], [34, 7], [47, 21], [43, 34], [16, 36]]); poly(g, C.stone2, [[16, 12], [34, 7], [39, 17], [21, 20]]); });
  texture(scene, 'boulder', 86, 72, (g) => { poly(g, C.outline, [[5, 52], [14, 18], [45, 3], [76, 18], [83, 51], [65, 68], [20, 66]]); poly(g, 0x596663, [[11, 50], [20, 20], [45, 9], [70, 22], [76, 49], [61, 61], [23, 59]]); poly(g, C.stone2, [[20, 20], [45, 9], [57, 21], [34, 31]]); line(g, 0x3e4b49, 3, 34, 31, 47, 44, 42, 58); });
  texture(scene, 'crate', 60, 60, (g) => { rect(g, C.outline, 3, 3, 54, 54, 4); rect(g, C.wood2, 7, 7, 46, 46); line(g, C.wood, 7, 9, 10, 51, 50); line(g, C.wood, 7, 51, 10, 9, 50); rect(g, 0xb8874f, 7, 7, 46, 5); });
  texture(scene, 'torch', 40, 68, (g) => { circle(g, 0xe58443, 20, 18, 17, .25); circle(g, C.gold, 20, 18, 10); poly(g, 0xffe094, [[20, 4], [27, 20], [20, 31], [14, 19]]); line(g, C.wood2, 7, 20, 28, 20, 65); line(g, 0x3e2d25, 2, 14, 43, 26, 39); });
  texture(scene, 'bridge', 128, 96, (g) => { rect(g, C.ink, 3, 6, 122, 84, 4); for (let x = 8; x < 124; x += 16) { rect(g, (x / 16) % 2 ? C.wood : C.wood2, x, 8, 14, 80, 2); line(g, 0x39291f, 2, x + 14, 10, x + 14, 86); } line(g, 0xc09a65, 5, 5, 12, 123, 12); line(g, 0xc09a65, 5, 5, 85, 123, 85); });
  texture(scene, 'grave', 56, 72, (g) => { circle(g, C.ink, 28, 27, 23, .5); rect(g, C.stone, 12, 23, 32, 46, 5); circle(g, C.stone, 28, 23, 16); line(g, 0x3e4b49, 5, 28, 18, 28, 47); line(g, 0x3e4b49, 5, 19, 28, 37, 28); speckle(g, 19, 7, 32, 58, [0x89928a]); });
  texture(scene, 'ground-crack', 72, 48, (g) => { line(g, 0x121b1a, 4, 5, 22, 22, 17, 31, 25, 45, 11, 67, 17); line(g, 0x121b1a, 3, 31, 25, 27, 43); line(g, 0x121b1a, 2, 45, 12, 51, 2); });

  texture(scene, 'bullet', 18, 8, (g) => { rect(g, 0xfff0a8, 1, 2, 14, 4, 2); circle(g, C.gold, 15, 4, 3); });
  texture(scene, 'pellet', 10, 10, (g) => circle(g, 0xffe39a, 5, 5, 4));
  texture(scene, 'pickup-handgun', 58, 58, (g) => { circle(g, C.blue, 29, 29, 26, .28); rect(g, 0x18313c, 7, 7, 44, 44, 9); rect(g, C.gold, 10, 9, 38, 3, 2); rect(g, C.stone2, 14, 20, 32, 10, 3); poly(g, C.wood2, [[20, 29], [33, 29], [29, 45], [20, 42]]); });
  texture(scene, 'pickup-shotgun', 76, 48, (g) => { circle(g, C.gold, 38, 24, 23, .2); rect(g, 0x342a25, 3, 5, 70, 38, 9); rect(g, C.stone2, 24, 18, 45, 6, 2); rect(g, C.wood2, 8, 16, 35, 10, 3); });
  texture(scene, 'pickup-flashlight', 58, 58, (g) => { circle(g, 0xb8e9df, 29, 29, 27, .25); rect(g, 0x17212a, 9, 9, 40, 40, 9); poly(g, C.gold, [[15, 20], [31, 15], [31, 43], [15, 38]]); rect(g, C.stone2, 29, 20, 17, 18, 4); circle(g, 0xd8fff2, 15, 29, 7); });
  texture(scene, 'pickup-health', 48, 48, (g) => { circle(g, C.blood, 24, 24, 22); rect(g, C.cream, 19, 8, 10, 32, 2); rect(g, C.cream, 8, 19, 32, 10, 2); });
  texture(scene, 'pickup-ammo', 48, 48, (g) => { rect(g, C.wood, 3, 7, 42, 35, 7); for (let x = 10; x < 42; x += 9) { rect(g, C.gold, x, 14, 6, 19, 3); poly(g, C.cream, [[x, 14], [x + 3, 9], [x + 6, 14]]); } });

  texture(scene, 'spark', 16, 16, (g) => { poly(g, 0xffe394, [[8, 0], [10, 6], [16, 8], [10, 10], [8, 16], [6, 10], [0, 8], [6, 6]]); });
  texture(scene, 'smoke', 24, 24, (g) => { circle(g, 0x84918c, 12, 12, 11, .65); circle(g, 0xb0b9ad, 8, 8, 6, .35); });
  texture(scene, 'blood', 20, 20, (g) => { circle(g, C.blood, 10, 11, 6); circle(g, 0x7b2f39, 4, 5, 3); circle(g, 0xe26a64, 16, 7, 2); });
  texture(scene, 'wood-chip', 18, 10, (g) => poly(g, C.wood2, [[0, 4], [14, 0], [18, 6], [4, 10]]));
  texture(scene, 'muzzle', 30, 24, (g) => { poly(g, C.gold, [[0, 12], [12, 8], [17, 0], [20, 8], [30, 12], [20, 16], [17, 24], [12, 16]]); circle(g, 0xffffcb, 8, 12, 5); });
  texture(scene, 'flashlight-cone', 256, 128, (g) => { g.fillStyle(0xd7fff2, .16).fillPoints([[0, 55], [250, 5], [256, 123], [0, 73]].map(([x, y]) => new Phaser.Geom.Point(x, y)), true); });
  texture(scene, 'light-soft', 256, 256, (g) => { for (let r = 126; r > 0; r -= 10) circle(g, 0xf5d791, 128, 128, r, .012); });

  // UI and touch controls are textures too, so mobile gets crisp consistent controls.
  texture(scene, 'ui-heart', 32, 28, (g) => { circle(g, C.blood, 10, 9, 8); circle(g, C.blood, 22, 9, 8); poly(g, C.blood, [[3, 11], [29, 11], [16, 27]]); });
  texture(scene, 'ui-clock', 32, 32, (g) => { circle(g, C.cream, 16, 16, 14); circle(g, C.ink, 16, 16, 10); line(g, C.cream, 3, 16, 16, 16, 8); line(g, C.cream, 3, 16, 16, 22, 20); });
  texture(scene, 'ui-skull', 32, 32, (g) => { circle(g, C.bone, 16, 13, 12); rect(g, C.bone, 8, 15, 16, 12, 3); circle(g, C.ink, 11, 13, 3); circle(g, C.ink, 21, 13, 3); line(g, C.ink, 2, 12, 23, 12, 28); line(g, C.ink, 2, 18, 23, 18, 28); });
  texture(scene, 'ui-shovel', 32, 32, (g) => { line(g, C.wood2, 4, 5, 27, 26); poly(g, C.stone2, [[21, 21], [30, 23], [27, 31]]); });
  texture(scene, 'joystick-base', 160, 160, (g) => { circle(g, 0x0b111a, 80, 80, 76, .48); g.lineStyle(4, 0x98b9ae, .35).strokeCircle(80, 80, 72); });
  texture(scene, 'joystick-knob', 76, 76, (g) => { circle(g, 0x9db8af, 38, 38, 36, .36); g.lineStyle(3, C.cream, .35).strokeCircle(38, 38, 32); });
  texture(scene, 'button-fire', 112, 112, (g) => { circle(g, C.blood, 56, 56, 53, .55); g.lineStyle(4, 0xffc1a6, .55).strokeCircle(56, 56, 47); poly(g, C.cream, [[32, 56], [52, 48], [59, 29], [65, 49], [84, 56], [65, 63], [59, 83], [52, 64]]); });

  // Common semantic aliases keep scene code pleasantly loose during iteration.
  [['ground', 'ground-1'], ['grass', 'ground-1'], ['dirt', 'path'], ['enemy', 'zombie'],
    ['zombie-1', 'zombie'], ['zombie-2', 'zombie2'], ['flashlight', 'pickup-flashlight'],
    ['medkit', 'pickup-health'], ['ammo', 'pickup-ammo'], ['particle-blood', 'blood'],
    ['particle-smoke', 'smoke'], ['particle-spark', 'spark'], ['particle-wood', 'wood-chip'],
    ['fire-button', 'button-fire']].forEach(([key, source]) => alias(scene, key, source));
}
