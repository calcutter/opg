// Platform detection helpers.
const w = typeof window !== 'undefined' ? window : {};

export const isCapacitor = !!(w.Capacitor && w.Capacitor.isNativePlatform && w.Capacitor.isNativePlatform());
export const isElectron = !!w.opgNative;
export const isTouch = (() => {
    if (typeof navigator === 'undefined') return false;
    const q = new URLSearchParams(w.location ? w.location.search : '');
    if (q.has('touch')) return q.get('touch') !== '0';
    return isCapacitor || (navigator.maxTouchPoints > 0 && w.matchMedia && w.matchMedia('(pointer: coarse)').matches);
})();
export const isDesktop = !isCapacitor && !isTouch;
export const canFullscreen = isElectron || (isDesktop && typeof document !== 'undefined' && !!document.documentElement.requestFullscreen);
