// Persistent settings. UI agent may extend, but keep this API.
import { REG, EVT } from './constants.js';
import { isElectron, canFullscreen } from './platform.js';

const STORAGE_KEY = 'opg.settings';
const DEFAULTS = { sfxVolume: 0.8, musicVolume: 0.6, fullscreen: false };

export function loadSettings() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
    } catch (e) { /* ignore */ }
    return { ...DEFAULTS };
}

export function saveSettings(s) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
}

export function getSettings(game) {
    let s = game.registry.get(REG.SETTINGS);
    if (!s) {
        s = loadSettings(); game.registry.set(REG.SETTINGS, s);
        // Keep the setting in sync when the window is toggled natively (macOS green button, F11, menu).
        if (isElectron && window.opgNative.onFullscreenChange) {
            window.opgNative.onFullscreenChange((on) => {
                if (!!getSettings(game).fullscreen !== !!on) updateSettings(game, { fullscreen: !!on });
            });
        }
    }
    return s;
}

export function updateSettings(game, patch) {
    const s = { ...getSettings(game), ...patch };
    game.registry.set(REG.SETTINGS, s);
    saveSettings(s);
    game.events.emit(EVT.SETTINGS_CHANGED, s);
    return s;
}

// Fullscreen: Electron uses the native window; browsers use the Fullscreen API (needs a user gesture).
export function applyFullscreen(game, on) {
    if (!canFullscreen) return;
    if (isElectron) { window.opgNative.setFullscreen(!!on); return; }
    try {
        if (on && !game.scale.isFullscreen) game.scale.startFullscreen();
        else if (!on && game.scale.isFullscreen) game.scale.stopFullscreen();
    } catch (e) { /* ignore */ }
}
