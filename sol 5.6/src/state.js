const defaults = { music: 0.55, sfx: 0.7, fullscreen: false, screenshake: true };

export const loadSettings = () => {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('opg-settings') || '{}') }; }
  catch { return { ...defaults }; }
};

export const saveSettings = (settings) => {
  localStorage.setItem('opg-settings', JSON.stringify(settings));
};

export const runState = {
  seed: 1,
  score: 0,
  kills: 0,
  timeSurvived: 0,
  result: 'defeat',
  reset() {
    this.seed = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
    this.score = 0;
    this.kills = 0;
    this.timeSurvived = 0;
    this.result = 'defeat';
  }
};
