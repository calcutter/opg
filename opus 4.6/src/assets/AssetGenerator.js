import { TILE_SIZE } from '../constants.js';

export function generateAllAssets(scene) {
  generateTiles(scene);
  generatePlayer(scene);
  generateEnemies(scene);
  generateWeapons(scene);
  generateProjectiles(scene);
  generateItems(scene);
  generateEnvironment(scene);
  generateParticles(scene);
  generateUI(scene);
}

function px(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function circle(ctx, cx, cy, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

function createTexture(scene, key, width, height, drawFn) {
  const canvas = scene.textures.createCanvas(key, width, height);
  const ctx = canvas.context;
  drawFn(ctx, width, height);
  canvas.refresh();
  return canvas;
}

function generateTiles(scene) {
  const T = TILE_SIZE;

  createTexture(scene, 'tile_grass', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#2d5a1e');
    for (let i = 0; i < 20; i++) {
      const x = Math.random() * T;
      const y = Math.random() * T;
      rect(ctx, x, y, 1, 2, '#3a6b2a');
    }
    for (let i = 0; i < 8; i++) {
      const x = Math.random() * T;
      const y = Math.random() * T;
      rect(ctx, x, y, 1, 1, '#1e4a12');
    }
  });

  createTexture(scene, 'tile_grass2', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#2a5520');
    for (let i = 0; i < 15; i++) {
      const x = Math.random() * T;
      const y = Math.random() * T;
      rect(ctx, x, y, 2, 1, '#366828');
    }
  });

  createTexture(scene, 'tile_dirt', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#5a4a32');
    for (let i = 0; i < 12; i++) {
      const x = Math.random() * T;
      const y = Math.random() * T;
      rect(ctx, x, y, 2, 2, '#6b5a3e');
    }
    for (let i = 0; i < 6; i++) {
      const x = Math.random() * T;
      const y = Math.random() * T;
      rect(ctx, x, y, 1, 1, '#4a3a28');
    }
  });

  createTexture(scene, 'tile_path', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#7a6a52');
    for (let i = 0; i < 10; i++) {
      const x = Math.random() * T;
      const y = Math.random() * T;
      rect(ctx, x, y, 3, 2, '#8a7a62');
    }
  });

  createTexture(scene, 'tile_water', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#1a3a5a');
    for (let i = 0; i < 8; i++) {
      const x = Math.random() * T;
      const y = Math.random() * T;
      rect(ctx, x, y, 6, 1, '#2a4a6a');
    }
  });

  createTexture(scene, 'tile_wall', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#5a5a5a');
    rect(ctx, 1, 1, T - 2, T - 2, '#6a6a6a');
    rect(ctx, 0, 0, T, 2, '#7a7a7a');
    rect(ctx, 0, T - 2, T, 2, '#4a4a4a');
  });

  createTexture(scene, 'tile_floor', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#8a7a6a');
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        rect(ctx, c * 16 + 1, r * 16 + 1, 14, 14, '#9a8a7a');
      }
    }
  });

  createTexture(scene, 'tile_roof', T, T, (ctx) => {
    rect(ctx, 0, 0, T, T, '#8a3a2a');
    for (let i = 0; i < T; i += 8) {
      rect(ctx, 0, i, T, 1, '#6a2a1a');
    }
  });
}

function generatePlayer(scene) {
  createTexture(scene, 'player', 32, 32, (ctx) => {
    circle(ctx, 16, 16, 12, '#4a7a3a');
    circle(ctx, 16, 16, 10, '#5a8a4a');
    circle(ctx, 16, 10, 5, '#d4a574');
    rect(ctx, 14, 8, 2, 2, '#222');
    rect(ctx, 18, 8, 2, 2, '#222');
    rect(ctx, 10, 20, 4, 6, '#4a7a3a');
    rect(ctx, 20, 20, 4, 6, '#4a7a3a');
  });

  createTexture(scene, 'player_hit', 32, 32, (ctx) => {
    circle(ctx, 16, 16, 12, '#aa4444');
    circle(ctx, 16, 16, 10, '#cc5555');
    circle(ctx, 16, 10, 5, '#ffaaaa');
    rect(ctx, 14, 8, 2, 2, '#222');
    rect(ctx, 18, 8, 2, 2, '#222');
  });
}

function generateEnemies(scene) {
  createTexture(scene, 'zombie', 28, 28, (ctx) => {
    circle(ctx, 14, 14, 11, '#3a5a2a');
    circle(ctx, 14, 14, 9, '#4a6a3a');
    circle(ctx, 14, 10, 5, '#5a7a4a');
    rect(ctx, 11, 8, 2, 3, '#aa2222');
    rect(ctx, 17, 8, 2, 3, '#aa2222');
    rect(ctx, 13, 13, 4, 2, '#2a3a1a');
    rect(ctx, 8, 18, 4, 6, '#3a5a2a');
    rect(ctx, 18, 18, 4, 6, '#3a5a2a');
  });

  createTexture(scene, 'skeleton', 28, 28, (ctx) => {
    circle(ctx, 14, 14, 11, '#8a8a7a');
    circle(ctx, 14, 14, 9, '#aaaaaa');
    circle(ctx, 14, 10, 5, '#ccccbb');
    rect(ctx, 11, 8, 2, 3, '#111');
    rect(ctx, 17, 8, 2, 3, '#111');
    rect(ctx, 12, 14, 6, 1, '#777');
    rect(ctx, 8, 18, 3, 6, '#8a8a7a');
    rect(ctx, 19, 18, 3, 6, '#8a8a7a');
  });

  createTexture(scene, 'enemy_spawn', 32, 32, (ctx) => {
    circle(ctx, 16, 16, 14, 'rgba(60,30,10,0.8)');
    circle(ctx, 16, 16, 10, 'rgba(80,40,15,0.6)');
    circle(ctx, 16, 16, 5, 'rgba(40,20,5,0.9)');
  });
}

function generateWeapons(scene) {
  createTexture(scene, 'shovel', 8, 28, (ctx) => {
    rect(ctx, 3, 8, 2, 20, '#8a6a4a');
    rect(ctx, 1, 0, 6, 8, '#888');
    rect(ctx, 0, 0, 8, 2, '#999');
  });

  createTexture(scene, 'handgun', 6, 16, (ctx) => {
    rect(ctx, 1, 0, 4, 10, '#555');
    rect(ctx, 0, 0, 6, 3, '#666');
    rect(ctx, 1, 10, 4, 6, '#3a2a1a');
  });

  createTexture(scene, 'shotgun', 8, 24, (ctx) => {
    rect(ctx, 2, 0, 4, 16, '#444');
    rect(ctx, 1, 0, 6, 3, '#555');
    rect(ctx, 0, 2, 8, 2, '#666');
    rect(ctx, 2, 16, 4, 8, '#5a3a2a');
  });

  createTexture(scene, 'shovel_swing', 48, 48, (ctx) => {
    ctx.strokeStyle = '#aaa';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(24, 24, 20, -Math.PI / 4, Math.PI / 4);
    ctx.stroke();
  });
}

function generateProjectiles(scene) {
  createTexture(scene, 'bullet', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#ffdd44');
  });

  createTexture(scene, 'pellet', 3, 3, (ctx) => {
    circle(ctx, 1.5, 1.5, 1.5, '#ffaa22');
  });
}

function generateItems(scene) {
  createTexture(scene, 'crate', 28, 28, (ctx) => {
    rect(ctx, 0, 0, 28, 28, '#6a5030');
    rect(ctx, 2, 2, 24, 24, '#8a6a40');
    rect(ctx, 0, 13, 28, 2, '#5a4020');
    rect(ctx, 13, 0, 2, 28, '#5a4020');
    rect(ctx, 12, 12, 4, 4, '#aa8a50');
  });

  createTexture(scene, 'pickup_handgun', 20, 20, (ctx) => {
    circle(ctx, 10, 10, 9, 'rgba(0,100,200,0.5)');
    rect(ctx, 7, 3, 4, 10, '#555');
    rect(ctx, 6, 3, 6, 3, '#666');
    rect(ctx, 7, 13, 4, 4, '#3a2a1a');
  });

  createTexture(scene, 'pickup_shotgun', 20, 20, (ctx) => {
    circle(ctx, 10, 10, 9, 'rgba(200,100,0,0.5)');
    rect(ctx, 7, 2, 4, 12, '#444');
    rect(ctx, 6, 2, 6, 3, '#555');
    rect(ctx, 7, 14, 4, 4, '#5a3a2a');
  });

  createTexture(scene, 'pickup_flashlight', 20, 20, (ctx) => {
    circle(ctx, 10, 10, 9, 'rgba(200,200,50,0.5)');
    rect(ctx, 7, 3, 6, 4, '#ccc');
    rect(ctx, 8, 7, 4, 10, '#888');
    circle(ctx, 10, 3, 3, '#ffee88');
  });

  createTexture(scene, 'pickup_health', 20, 20, (ctx) => {
    circle(ctx, 10, 10, 9, 'rgba(200,50,50,0.5)');
    rect(ctx, 8, 4, 4, 12, '#ff4444');
    rect(ctx, 4, 8, 12, 4, '#ff4444');
  });
}

function generateEnvironment(scene) {
  createTexture(scene, 'tree', 40, 48, (ctx) => {
    rect(ctx, 17, 32, 6, 16, '#5a3a1a');
    circle(ctx, 20, 20, 16, '#1a4a0a');
    circle(ctx, 14, 16, 10, '#2a5a1a');
    circle(ctx, 26, 18, 10, '#1a3a08');
    circle(ctx, 20, 12, 8, '#2a5a1a');
  });

  createTexture(scene, 'bush', 24, 20, (ctx) => {
    circle(ctx, 12, 12, 10, '#2a5a1a');
    circle(ctx, 6, 14, 6, '#1a4a0a');
    circle(ctx, 18, 14, 6, '#1a4a0a');
    circle(ctx, 12, 8, 6, '#3a6a2a');
  });

  createTexture(scene, 'rock', 24, 20, (ctx) => {
    circle(ctx, 12, 12, 10, '#6a6a6a');
    circle(ctx, 8, 10, 6, '#7a7a7a');
    circle(ctx, 16, 10, 6, '#5a5a5a');
  });

  createTexture(scene, 'boulder', 36, 32, (ctx) => {
    circle(ctx, 18, 18, 15, '#5a5a5a');
    circle(ctx, 12, 14, 10, '#6a6a6a');
    circle(ctx, 24, 14, 10, '#4a4a4a');
    circle(ctx, 18, 10, 8, '#7a7a7a');
  });

  createTexture(scene, 'torch', 8, 20, (ctx) => {
    rect(ctx, 3, 6, 2, 14, '#5a3a1a');
    rect(ctx, 1, 0, 6, 8, '#aa6622');
    rect(ctx, 2, 0, 4, 4, '#ffaa22');
    rect(ctx, 3, 0, 2, 2, '#ffee66');
  });

  createTexture(scene, 'building_small', 96, 96, (ctx) => {
    rect(ctx, 0, 0, 96, 96, '#5a5a5a');
    rect(ctx, 4, 4, 88, 88, '#6a6a6a');
    rect(ctx, 0, 0, 96, 6, '#8a3a2a');
    rect(ctx, 20, 70, 20, 26, '#3a2a1a');
    rect(ctx, 60, 30, 16, 16, '#3a5a7a');
    rect(ctx, 60, 38, 16, 1, '#5a7a9a');
    rect(ctx, 68, 30, 1, 16, '#5a7a9a');
  });

  createTexture(scene, 'building_large', 144, 120, (ctx) => {
    rect(ctx, 0, 0, 144, 120, '#5a5a5a');
    rect(ctx, 4, 4, 136, 112, '#6a6a6a');
    rect(ctx, 0, 0, 144, 8, '#8a3a2a');
    rect(ctx, 60, 90, 24, 30, '#3a2a1a');
    rect(ctx, 20, 40, 16, 16, '#3a5a7a');
    rect(ctx, 108, 40, 16, 16, '#3a5a7a');
    rect(ctx, 20, 48, 16, 1, '#5a7a9a');
    rect(ctx, 108, 48, 16, 1, '#5a7a9a');
  });
}

function generateParticles(scene) {
  createTexture(scene, 'particle_white', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#ffffff');
  });

  createTexture(scene, 'particle_yellow', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#ffdd44');
  });

  createTexture(scene, 'particle_orange', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#ff8822');
  });

  createTexture(scene, 'particle_red', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#ff3322');
  });

  createTexture(scene, 'particle_green', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#44ff44');
  });

  createTexture(scene, 'particle_brown', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#8a6a40');
  });

  createTexture(scene, 'particle_gray', 4, 4, (ctx) => {
    circle(ctx, 2, 2, 2, '#888888');
  });

  createTexture(scene, 'particle_spark', 6, 6, (ctx) => {
    rect(ctx, 2, 0, 2, 6, '#ffdd88');
    rect(ctx, 0, 2, 6, 2, '#ffdd88');
  });

  createTexture(scene, 'fog', 256, 256, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, 'rgba(180,190,200,0.15)');
    gradient.addColorStop(0.5, 'rgba(180,190,200,0.08)');
    gradient.addColorStop(1, 'rgba(180,190,200,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });

  createTexture(scene, 'light_circle', 256, 256, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.3, 'rgba(255,255,255,0.8)');
    gradient.addColorStop(0.7, 'rgba(255,255,255,0.3)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });

  createTexture(scene, 'light_cone', 512, 256, (ctx, w, h) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.clip();
    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, 'rgba(255,255,220,1)');
    gradient.addColorStop(0.3, 'rgba(255,255,220,0.7)');
    gradient.addColorStop(0.7, 'rgba(255,255,220,0.3)');
    gradient.addColorStop(1, 'rgba(255,255,220,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  });
}

function generateUI(scene) {
  createTexture(scene, 'joystick_base', 120, 120, (ctx) => {
    circle(ctx, 60, 60, 58, 'rgba(255,255,255,0.15)');
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(60, 60, 58, 0, Math.PI * 2);
    ctx.stroke();
  });

  createTexture(scene, 'joystick_thumb', 50, 50, (ctx) => {
    circle(ctx, 25, 25, 24, 'rgba(255,255,255,0.3)');
    circle(ctx, 25, 25, 20, 'rgba(255,255,255,0.15)');
  });

  createTexture(scene, 'vignette', GAME_WIDTH_FOR_UI(), GAME_HEIGHT_FOR_UI(), (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.7);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
}

function GAME_WIDTH_FOR_UI() { return 1440; }
function GAME_HEIGHT_FOR_UI() { return 900; }
