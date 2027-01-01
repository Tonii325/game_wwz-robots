/**
 * Cómo se ve y cómo suena cada arma. Es el único lugar para ajustarlo.
 * Acá no hay nada de balance: daño, cadencia y alcance están en shared/weapons.ts.
 * Un arma que todavía no figura en la tabla usa los efectos anteriores.
 */
import type { WeaponId } from '../shared/weapons.ts';
import type { FireFx } from './render/billows.ts';
import type { BodyId } from './render/bodies.ts';
import type { FlashFx } from './render/flashes.ts';

/** Una capa de sonido: ruido filtrado o un tono, que va de `from` a `to` hercios mientras se apaga. */
export type Layer = { from: number; to: number; len: number; vol: number; delay?: number } & (
  | { noise: 'lowpass' | 'bandpass' | 'highpass'; q?: number }
  | { tone: 'sine' | 'square' | 'sawtooth' | 'triangle' }
);
export interface SoundFx {
  /** Grabaciones: `client/sonidos/<file>-1.ogg`, `-2`... Si faltan o no cargan, suena `layers`. */
  file?: string;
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
  /** Destello de cuatro puntas que aparece sólo cuando el tiro viene de frente. */
  glint: number;
  core: number; edge: number; bright: number;
}
/** Proyectil con cuerpo: cómo es, qué chorro lo empuja y qué humo deja. */
export interface BodyFx {
  id: BodyId;
  size: number;
  /** Vueltas por segundo. */
  spin: number;
  /** Fuego pegado a la cola. `length` cambia todo el tiempo, como una llama. */
  jet: TracerFx;
  /** Una pincelada de humo cada `every` metros. */
  trail: { every: number; size: number; grow: number; life: number; stretch: number; color: number; end: number };
}
/** Estallido por etapas: destello, fuego, onda, chispas y cascotes, y humo. */
export interface BlastFx {
  /** `erizo`: púas para todos lados. `onda`: se abre al ras. `columna`: sube. */
  shape: 'erizo' | 'onda' | 'columna';
  /** Metros del fuego. El alcance del daño está en shared/weapons.ts. */
  radius: number;
  flash: FlashFx;
  fire: FireFx;
  lumps: number; sparks: number; debris: number;
  /** Metros de la quemadura en el piso. */
  scorch: number;
  /** Cuánto sacude la cámara si cae al lado, de 0 a 1. */
  shake: number;
}
export interface WeaponFx {
  category: 'ametralladora' | 'explosivo';
  tracer?: TracerFx;
  body?: BodyFx;
  blast?: BlastFx;
  /** Retroceso del arma respecto de un tiro común. */
  kick?: number;
  /** Nubes que escupe al disparar: hacia atrás, a los costados de la boca o hacia arriba. */
  breath?: { to: 'atras' | 'costados' | 'arriba'; n: number; size: number };
  /** `light`: fuerza de la luz real que presta el fogonazo cuando está cerca. */
  muzzle: FlashFx & { light: number };
  /** Cuánto empuja la cámara hacia atrás cada tiro propio. */
  punch: number;
  /** Si escupe vainas. */
  casing: boolean;
  /** `burst` es el golpe contra chapa y `chip` contra piedra. `mark`: metros de la marca. */
  impact?: { burst: FlashFx; chip: FlashFx; sparks: number; speed: number; mark: number; dust: number };
  sound: { shot: SoundFx; robot: SoundFx; wall: SoundFx; /** Explosión: suena pegue donde pegue. */ blast?: SoundFx; /** Motor o silbido que viaja con el proyectil. */ fly?: SoundFx; /** Eco al soltar el gatillo. Tiene que entrar suave: con ataque parece otro disparo. */ tail?: SoundFx; casing?: SoundFx };
}

export const WEAPON_FX: Partial<Record<WeaponId, WeaponFx>> = {
  repetidora: {
    category: 'ametralladora',
    tracer: { length: 13, width: 0.07, min: 0.0028, glint: 0.16, core: 0xfff3c4, edge: 0xff8a24, bright: 2.4 },
    muzzle: { size: 2.5, life: 0.06, core: 0xfff4cf, mid: 0xffb53a, edge: 0xe2481a, lift: 1.1, light: 70 },
    punch: 0.5, casing: true,
    impact: {
      burst: { size: 1.25, life: 0.07, core: 0xfffbe8, mid: 0xffd070, edge: 0xff7a24, lift: 0.3 },
      chip: { size: 0.6, life: 0.05, core: 0xffe9c0, mid: 0xe8b070, edge: 0xa8683c, lift: 0.3 },
      sparks: 8, speed: 21, mark: 0.5, dust: 0xd8c6b0,
    },
    sound: {
      shot: {
        file: 'repetidora-disparo', vol: 0.5, pitch: 0.06, swing: 0.14, voices: 6, gap: 0.022,
        layers: [
          { noise: 'bandpass', q: 0.7, from: 3000, to: 1100, len: 0.05, vol: 1.5 },
          { noise: 'lowpass', from: 1100, to: 220, len: 0.075, vol: 1.3 },
          { tone: 'triangle', from: 210, to: 65, len: 0.07, vol: 0.9 },
        ],
      },
      robot: {
        file: 'repetidora-chapa', vol: 0.3, pitch: 0.07, swing: 0.2, voices: 4, gap: 0.045,
        layers: [
          { noise: 'highpass', from: 3500, to: 5000, len: 0.025, vol: 0.8 },
          { tone: 'triangle', from: 1230, to: 1215, len: 0.16, vol: 0.35 },
          { tone: 'sine', from: 3420, to: 3400, len: 0.3, vol: 0.5 },
        ],
      },
      wall: {
        file: 'repetidora-piedra', vol: 0.2, pitch: 0.12, swing: 0.2, voices: 3, gap: 0.045,
        layers: [
          { noise: 'bandpass', q: 0.9, from: 1500, to: 420, len: 0.075, vol: 1.6 },
          { tone: 'triangle', from: 320, to: 120, len: 0.04, vol: 0.5 },
        ],
      },
      tail: {
        file: 'repetidora-eco', vol: 0.13, pitch: 0.05, swing: 0.1, voices: 2, gap: 0.3,
        layers: [{ noise: 'lowpass', from: 500, to: 140, len: 0.6, vol: 0.5 }],
      },
      casing: {
        file: 'repetidora-vaina', vol: 0.05, pitch: 0.14, swing: 0.35, voices: 3, gap: 0.05,
        layers: [{ tone: 'triangle', from: 3900, to: 3700, len: 0.07, vol: 0.5 }, { tone: 'sine', from: 5600, to: 5400, len: 0.05, vol: 0.35, delay: 0.03 }],
      },
    },
  },
};
