/** Runtime platform facts, resolved once. */
function detect() {
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (ua.includes('Macintosh') && 'ontouchend' in document);
  const isAndroid = /Android/.test(ua);
  const forcedTouch = new URLSearchParams(location.search).has('touch');
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in window;
  const isElectron = ua.toLowerCase().includes('electron') || !!(window as any).OPG_NATIVE?.electron;
  const isNativeShell = !!(window as any).OPG_NATIVE;
  return {
    isIOS,
    isAndroid,
    isMobile: isIOS || isAndroid || forcedTouch,
    isTouch: hasTouch || forcedTouch,
    /** Show virtual joysticks. */
    useTouchControls: forcedTouch || ((isIOS || isAndroid) && hasTouch),
    isElectron,
    isNativeShell,
    /** Fullscreen toggle only makes sense where there is a window. */
    canFullscreen: !isIOS && !isAndroid && !!document.documentElement.requestFullscreen,
    isDesktop: !isIOS && !isAndroid && !forcedTouch,
  };
}

export const Platform = detect();

/** Bridge to the Electron preload / native shells, when present. */
export const Native = {
  get api(): any { return (window as any).OPG_NATIVE ?? null; },
  setFullscreen(on: boolean): void {
    const api = this.api;
    if (api?.setFullscreen) { api.setFullscreen(on); return; }
    try {
      if (on) document.documentElement.requestFullscreen?.();
      else if (document.fullscreenElement) document.exitFullscreen?.();
    } catch { /* ignore */ }
  },
  isFullscreen(): boolean {
    const api = this.api;
    if (api?.isFullscreen) return !!api.isFullscreen();
    return !!document.fullscreenElement;
  },
  quit(): void {
    const api = this.api;
    if (api?.quit) api.quit();
  },
  get canQuit(): boolean { return !!this.api?.quit; },
};
