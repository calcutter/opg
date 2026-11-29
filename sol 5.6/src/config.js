export const GAME_WIDTH = 1440;
export const GAME_HEIGHT = 900;
export const WORLD_WIDTH = 5760;
export const WORLD_HEIGHT = 3600;
export const RUN_SECONDS = 300;

export const COLORS = {
  ink: 0x080b13,
  night: 0x111a2c,
  moon: 0xb8d9d5,
  dawn: 0xf09a66,
  cream: 0xf4e5c2,
  blood: 0xc6474f,
  moss: 0x46634b,
  pine: 0x203b37,
  gold: 0xe9b95c,
  blue: 0x68a4b8
};

export const isTouchDevice = () =>
  matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
