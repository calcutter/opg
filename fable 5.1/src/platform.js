// Platform detection helpers shared by menu/settings/input.
export const isCapacitor = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
export const isElectron = () => !!(window.opg && window.opg.isElectron) || /electron/i.test(navigator.userAgent);
export const isTouchDevice = () => isCapacitor() || ('ontouchstart' in window && navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
export const isDesktop = () => !isTouchDevice();
// Fullscreen toggling only makes sense on desktop (browser or Electron)
export const supportsFullscreenToggle = () => isDesktop();
