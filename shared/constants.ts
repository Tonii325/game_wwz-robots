/** Constantes que cliente y servidor tienen que compartir sí o sí. */
export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
export const GRAVITY = 36;
/** Desnivel que un robot sube caminando, sin saltar. */
export const STEP_HEIGHT = 1.35;
export const DECK_SIZE = 5;
export const NO_TARGET = 255;
/** Medio ángulo del arco de tiro respecto del torso. */
export const FIRE_ARC = (55 * Math.PI) / 180;
export const BEACON_RADIUS = 10;
export const STEALTH_REVEAL_DISTANCE = 20;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2);
  return a < 0 ? a + Math.PI : a - Math.PI;
};
export const turnTowards = (from: number, to: number, maxStep: number) => {
  const d = wrapAngle(to - from);
  return Math.abs(d) <= maxStep ? wrapAngle(to) : wrapAngle(from + Math.sign(d) * maxStep);
};
