// Dev-only fallback art so the world can be judged before the real textures exist.
// Only creates keys that are missing. Used by WorldTest (and safe to call anywhere).
import { TILE } from '../game/constants.js';

const mk = (scene, key, w, h, draw) => {
    if (scene.textures.exists(key)) return;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    scene.textures.addCanvas(key, c);
};
const disc = (g, x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };

export function ensurePlaceholderTextures(scene) {
    if (!scene.textures.exists('tiles')) {
        const cols = {
            GRASS0: '#4e7a3a', GRASS1: '#567f3e', GRASS2: '#4a7236', GRASS3: '#5c8642', GRASS_DARK0: '#3a5e2e', GRASS_DARK1: '#365829',
            DIRT0: '#8a6a44', DIRT1: '#80603e', DIRT2: '#765838', STONE0: '#8d8a82', STONE1: '#837f77', WATER0: '#2e5f86', WATER1: '#336a92',
            CLIFF0: '#5b564f', CLIFF1: '#4f4a44', FLOWERS0: '#5a8240', FLOWERS1: '#557d3d', MUD0: '#5e4a33', GRAVEL0: '#8f8574', SAND0: '#bba77a'
        };
        const c = document.createElement('canvas'); c.width = 16 * 48; c.height = 2 * 48;
        const g = c.getContext('2d');
        for (const [name, idx] of Object.entries(TILE)) {
            const x = (idx % 16) * 48, y = Math.floor(idx / 16) * 48;
            g.fillStyle = cols[name] || '#f0f'; g.fillRect(x, y, 48, 48);
            for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(x + Math.random() * 46, y + Math.random() * 46, 2, 2); }
            if (name.startsWith('FLOWERS')) for (let k = 0; k < 8; k++) disc(g, x + 4 + Math.random() * 40, y + 4 + Math.random() * 40, 2, ['#e8d84a', '#e070a0', '#f0f0f0'][k % 3]);
            if (name.startsWith('STONE')) { g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(x + 1, y + 1, 23, 23); g.strokeRect(x + 24, y + 24, 23, 23); }
            if (name.startsWith('WATER')) { g.strokeStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); const o = name === 'WATER0' ? 0 : 12; g.moveTo(x + 4 + o, y + 14); g.lineTo(x + 20 + o, y + 14); g.moveTo(x + 18 - o / 2, y + 34); g.lineTo(x + 36 - o / 2, y + 34); g.stroke(); }
        }
        scene.textures.addSpriteSheet('tiles', c, { frameWidth: 48, frameHeight: 48 });
    }
    mk(scene, 'tree_pine', 160, 160, (g) => { for (let r = 3; r >= 0; r--) disc(g, 80, 80, 30 + r * 12, ['#1f3d27', '#244a2d', '#2a5533', '#30603a'][3 - r]); });
    mk(scene, 'tree_oak', 160, 160, (g) => { for (const [x, y, r] of [[60, 70, 42], [100, 70, 40], [80, 100, 42], [80, 55, 36]]) disc(g, x, y, r, '#3f6a2c'); disc(g, 70, 65, 22, '#4c7a35'); });
    mk(scene, 'tree_trunk', 32, 32, (g) => disc(g, 16, 16, 9, '#5a3e26'));
    mk(scene, 'shrub', 56, 56, (g) => { disc(g, 22, 30, 16, '#3d6b30'); disc(g, 34, 26, 15, '#457637'); });
    mk(scene, 'rock', 40, 40, (g) => disc(g, 20, 22, 14, '#7d7a74'));
    mk(scene, 'boulder', 96, 96, (g) => { disc(g, 48, 52, 38, '#6c6862'); disc(g, 40, 42, 22, '#7e7a73'); });
    mk(scene, 'grave', 32, 40, (g) => { g.fillStyle = '#8b8a86'; g.fillRect(6, 8, 20, 28); disc(g, 16, 10, 10, '#8b8a86'); });
    mk(scene, 'torch', 24, 40, (g) => { g.fillStyle = '#4a3320'; g.fillRect(9, 10, 6, 30); });
    if (!scene.textures.exists('torch_flame')) {
        const c = document.createElement('canvas'); c.width = 32; c.height = 24;
        const g = c.getContext('2d');
        disc(g, 8, 14, 7, '#ffb040'); disc(g, 8, 15, 4, '#fff0a0');
        disc(g, 24, 13, 6, '#ff9a30'); disc(g, 24, 14, 3, '#fff0a0');
        scene.textures.addSpriteSheet('torch_flame', c, { frameWidth: 16, frameHeight: 24 });
    }
    mk(scene, 'well', 72, 72, (g) => { disc(g, 36, 36, 30, '#77736b'); disc(g, 36, 36, 20, '#1d2a35'); });
    mk(scene, 'fence_h', 48, 16, (g) => { g.fillStyle = '#7a5a36'; g.fillRect(0, 5, 48, 4); g.fillRect(0, 10, 48, 3); g.fillRect(4, 1, 5, 15); g.fillRect(38, 1, 5, 15); });
    mk(scene, 'fence_v', 16, 48, (g) => { g.fillStyle = '#7a5a36'; g.fillRect(5, 0, 4, 48); g.fillRect(1, 4, 14, 5); g.fillRect(1, 38, 14, 5); });
    mk(scene, 'bridge', 48, 48, (g) => { g.fillStyle = '#8a6a44'; g.fillRect(0, 0, 48, 48); g.strokeStyle = '#5a4026'; for (let x = 0; x < 48; x += 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 48); g.stroke(); } });
    mk(scene, 'crate', 44, 44, (g) => { g.fillStyle = '#9a7240'; g.fillRect(2, 2, 40, 40); g.strokeStyle = '#5a3e20'; g.lineWidth = 3; g.strokeRect(3, 3, 38, 38); g.beginPath(); g.moveTo(4, 4); g.lineTo(40, 40); g.stroke(); });
}

// Fallback roof when makeBuildingTexture did not create the key.
export function placeholderBuilding(scene, key, w, h, kind, roof) {
    mk(scene, key, w, h, (g) => {
        const base = kind === 'chapel' ? '#6d6a75' : kind === 'barn' ? '#7a3a2c' : ['#6a4a36', '#5a4f48', '#7a5a3a'][roof % 3];
        g.fillStyle = base; g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(0,0,0,0.18)';
        if (w >= h) g.fillRect(0, h / 2, w, h / 2); else g.fillRect(w / 2, 0, w / 2, h);
        g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3);
        if (kind === 'chapel') { g.fillStyle = '#d8c070'; g.fillRect(w / 2 - 3, h / 2 - 12, 6, 24); g.fillRect(w / 2 - 10, h / 2 - 6, 20, 6); }
    });
    return key;
}
