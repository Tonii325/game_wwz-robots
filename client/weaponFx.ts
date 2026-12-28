/**
 * Cómo se ve y cómo suena cada arma. Es el único lugar para ajustarlo.
 * Acá no hay nada de balance: daño, cadencia y alcance están en shared/weapons.ts.
 * Un arma que todavía no figura en la tabla usa los efectos anteriores.
 */
import type { WeaponId } from '../shared/weapons.ts';

/** Una capa de sonido: ruido filtrado o un tono, que va de `from` a `to` hercios mientras se apaga. */
export type Layer = { from: number; to: number; len: number; vol: number; delay?: number } & (
  | { noise: 'lowpass' | 'bandpass' | 'highpass'; q?: number }
  | { tone: 'sine' | 'square' | 'sawtooth' | 'triangle' }
);
export interface SoundFx {
  layers: Layer[];
  vol: number;
  /** Cuánto cambian el tono y el volumen de una vez a otra (0.06 = 6% para cada lado). */
  pitch: number; swing: number;
  /** Cuántos pueden sonar a la vez en toda la partida, y segundos mínimos entre dos. */
  voices: number; gap: number;
}
export interface TracerFx {
  /** Metros de estela y medio grosor en metros. */
  length: number; width: number;
  /** Medio grosor mínimo, como fracción de media pantalla: de lejos no se pierde. */
  min: number;
  /** Radio de la cabeza brillante. Es lo que se lee cuando el tiro viene de frente. */
  head: number;
  core: number; edge: number; bright: number;
}
export interface WeaponFx {
  category: 'ametralladora';
  tracer: TracerFx;
  /** `lift`: metros que se adelanta hacia la cámara para que el arma no lo tape. */
  muzzle: { size: number; life: number; color: number; glow: number; lift: number };
  impact: { flash: number; sparks: number; speed: number; color: number };
  sound: { shot: SoundFx; robot: SoundFx; wall: SoundFx };
}

export const WEAPON_FX: Partial<Record<WeaponId, WeaponFx>> = {
  repetidora: {
    category: 'ametralladora',
    tracer: { length: 16, width: 0.13, min: 0.006, head: 0.26, core: 0xfff3c4, edge: 0xff9a2e, bright: 2.6 },
    muzzle: { size: 2.6, life: 0.055, color: 0xffc861, glow: 4.5, lift: 1.8 },
    impact: { flash: 2, sparks: 6, speed: 15, color: 0xffb648 },
    sound: {
      shot: {
        vol: 0.5, pitch: 0.06, swing: 0.14, voices: 6, gap: 0.022,
        layers: [
          { noise: 'bandpass', q: 0.7, from: 3000, to: 1100, len: 0.05, vol: 1.5 },
          { noise: 'lowpass', from: 1100, to: 220, len: 0.075, vol: 1.3 },
          { tone: 'triangle', from: 210, to: 65, len: 0.07, vol: 0.9 },
        ],
      },
      robot: {
        vol: 0.3, pitch: 0.1, swing: 0.2, voices: 4, gap: 0.045,
        layers: [
          { noise: 'highpass', from: 3500, to: 5000, len: 0.025, vol: 0.8 },
          { tone: 'triangle', from: 2350, to: 2150, len: 0.09, vol: 0.5 },
          { tone: 'sine', from: 3720, to: 3500, len: 0.06, vol: 0.3 },
        ],
      },
      wall: {
        vol: 0.3, pitch: 0.12, swing: 0.2, voices: 3, gap: 0.045,
        layers: [
          { noise: 'bandpass', q: 0.9, from: 1500, to: 420, len: 0.075, vol: 1.6 },
          { tone: 'triangle', from: 320, to: 120, len: 0.04, vol: 0.5 },
        ],
      },
    },
  },
};
