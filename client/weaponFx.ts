/**
 * Cómo se ve y cómo suena cada arma. Es el único lugar para ajustarlo.
 * Acá no hay nada de balance: daño, cadencia y alcance están en shared/weapons.ts.
 * Un arma que todavía no figura en la tabla usa los efectos anteriores.
 */
import type { WeaponId } from '../shared/weapons.ts';
import type { FireFx } from './render/billows.ts';
import type { BodyId } from './render/bodies.ts';
import type { BoltFx } from './render/bolts.ts';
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
/** Tiro de energía. Con `beam` es un haz entero de la boca al blanco; sin él, un rayo corto que viaja. */
export interface EnergyFx {
  /** Segundos que queda el haz deshaciéndose. */
  beam?: { life: number };
  /** Cinta principal, y los arcos finos que la rodean o salen del golpe. */
  main: BoltFx; arc: BoltFx;
  /** Metros del rayo que viaja, y cuánto se quiebra. */
  length: number; sway: number;
}
/** Lo que se ve antes de tirar. Sale de la espera que el arma ya tiene: no la cambia. */
export interface ChargeFx {
  /** `punta`: la energía converge en la boca. `horquilla`: un arco trepa entre las dos púas. */
  style: 'punta' | 'horquilla';
  /** Segundos antes de estar lista en que empieza a verse. */
  time: number;
  size: number;
}
/** Golpe de energía: chapa al rojo que gotea, o una descarga que se reparte por el robot. */
export interface MeltFx {
  burst: FlashFx;
  /** Gotas de metal fundido, chispas y arcos que corren por la chapa. */
  drops: number; sparks: number; crawl: number;
  mark: number; scar: 'fundido' | 'rayo';
  /** Cuánto sacude al que lo recibe. */
  push: number; dust: number;
}
export interface WeaponFx {
  category: 'ametralladora' | 'explosivo' | 'energia';
  energy?: EnergyFx;
  charge?: ChargeFx;
  melt?: MeltFx;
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
  sound: { shot: SoundFx; robot: SoundFx; wall: SoundFx; /** Explosión: suena pegue donde pegue. */ blast?: SoundFx; /** Motor o silbido que viaja con el proyectil. */ fly?: SoundFx; /** Energía que se junta antes del tiro. */ charge?: SoundFx; /** Eco al soltar el gatillo. Tiene que entrar suave: con ataque parece otro disparo. */ tail?: SoundFx; casing?: SoundFx };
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
  // Chico, rabioso y rojo: muchos golpes cortos y puntiagudos.
  avispero: {
    category: 'explosivo',
    muzzle: { size: 2.3, life: 0.1, core: 0xfff0d0, mid: 0xff9a3c, edge: 0xd8321a, lift: 1, light: 80 },
    punch: 0.45, casing: false, kick: 1.1, breath: { to: 'atras', n: 4, size: 0.42 },
    body: {
      id: 'cohete', size: 1.15, spin: 2.2,
      jet: { length: 2.6, width: 0.2, min: 0.0022, glint: 0, core: 0xfff2c8, edge: 0xff5a1e, bright: 2.6 },
      trail: { every: 0.95, size: 0.42, grow: 0.55, life: 0.4, stretch: 4.6, color: 0xffc48c, end: 0x6d6282 },
    },
    blast: {
      shape: 'erizo', radius: 2.1, lumps: 8, sparks: 10, debris: 4, scorch: 2.9, shake: 0.34,
      flash: { size: 3.9, life: 0.09, core: 0xfffbe6, mid: 0xffb648, edge: 0xe8401a, lift: 3 },
      fire: { core: 0xffe9a8, mid: 0xff8426, edge: 0xb4240e, smoke: 0x6e5f7c },
    },
    sound: {
      shot: { file: 'avispero-disparo', vol: 0.5, pitch: 0.07, swing: 0.12, voices: 5, gap: 0.05, layers: [{ noise: 'bandpass', q: 0.9, from: 500, to: 2100, len: 0.34, vol: 1.1 }, { noise: 'lowpass', from: 900, to: 120, len: 0.2, vol: 1.2 }] },
      fly: { file: 'avispero-motor', vol: 0.3, pitch: 0, swing: 0, voices: 5, gap: 0, layers: [{ noise: 'bandpass', q: 0.8, from: 700, to: 690, len: 1, vol: 0.5 }] },
      blast: { file: 'avispero-explosion', vol: 0.6, pitch: 0.09, swing: 0.15, voices: 5, gap: 0.04, layers: [{ noise: 'lowpass', from: 1900, to: 90, len: 0.5, vol: 1.4 }, { tone: 'sine', from: 120, to: 32, len: 0.45, vol: 1.2 }] },
      robot: { file: 'explosivo-chapa', vol: 0.42, pitch: 0.1, swing: 0.15, voices: 3, gap: 0.06, layers: [{ tone: 'triangle', from: 420, to: 390, len: 0.3, vol: 0.5 }, { tone: 'sine', from: 1130, to: 1100, len: 0.25, vol: 0.3 }] },
      wall: { file: 'explosivo-cascotes', vol: 0.3, pitch: 0.1, swing: 0.2, voices: 3, gap: 0.08, layers: [{ noise: 'bandpass', q: 0.7, from: 1300, to: 500, len: 0.5, vol: 0.5 }] },
    },
  },
  // Pesado y horizontal: un tiro que se abre al ras y tira cascotes.
  canon: {
    category: 'explosivo',
    muzzle: { size: 4.4, life: 0.13, core: 0xfffbe2, mid: 0xffc04a, edge: 0xe0641c, lift: 1.2, light: 130 },
    punch: 1, casing: false, kick: 2.2, breath: { to: 'costados', n: 6, size: 0.6 },
    body: {
      id: 'bala', size: 1.25, spin: 3,
      jet: { length: 8, width: 0.24, min: 0.0026, glint: 0, core: 0xfff0b8, edge: 0xff9a2a, bright: 2.2 },
      trail: { every: 2, size: 0.42, grow: 0.6, life: 0.34, stretch: 5.5, color: 0xd9c2a8, end: 0x5f5670 },
    },
    blast: {
      shape: 'onda', radius: 3.3, lumps: 12, sparks: 14, debris: 9, scorch: 4.8, shake: 0.5,
      flash: { size: 6.4, life: 0.11, core: 0xffffee, mid: 0xffd060, edge: 0xf07a1c, lift: 4 },
      fire: { core: 0xfff3c0, mid: 0xffab36, edge: 0xc4501a, smoke: 0x8a7670 },
    },
    sound: {
      shot: { file: 'canon-disparo', vol: 0.75, pitch: 0.05, swing: 0.08, voices: 4, gap: 0.05, layers: [{ tone: 'sine', from: 170, to: 36, len: 0.35, vol: 1.5 }, { noise: 'lowpass', from: 1700, to: 140, len: 0.3, vol: 1.3 }] },
      blast: { file: 'canon-explosion', vol: 0.75, pitch: 0.07, swing: 0.12, voices: 4, gap: 0.05, layers: [{ noise: 'lowpass', from: 1700, to: 70, len: 0.8, vol: 1.4 }, { tone: 'sine', from: 105, to: 28, len: 0.7, vol: 1.3 }] },
      robot: { file: 'explosivo-chapa', vol: 0.5, pitch: 0.1, swing: 0.12, voices: 3, gap: 0.06, layers: [{ tone: 'triangle', from: 360, to: 330, len: 0.35, vol: 0.5 }] },
      wall: { file: 'explosivo-cascotes', vol: 0.42, pitch: 0.1, swing: 0.2, voices: 3, gap: 0.08, layers: [{ noise: 'bandpass', q: 0.7, from: 1200, to: 400, len: 0.6, vol: 0.6 }] },
    },
  },
  // Lento y enorme: silba al caer y levanta una columna de tierra y fuego.
  mortero: {
    category: 'explosivo',
    muzzle: { size: 3.6, life: 0.14, core: 0xfff0c8, mid: 0xffa63e, edge: 0xb8421c, lift: 1, light: 110 },
    punch: 0.9, casing: false, kick: 2, breath: { to: 'arriba', n: 5, size: 0.75 },
    body: {
      id: 'bomba', size: 1.35, spin: 1.1,
      jet: { length: 1.9, width: 0.2, min: 0.002, glint: 0, core: 0xffe6a0, edge: 0xff6a20, bright: 2.2 },
      trail: { every: 1.1, size: 0.6, grow: 0.8, life: 0.56, stretch: 3.4, color: 0xcdb39c, end: 0x4f4764 },
    },
    blast: {
      shape: 'columna', radius: 4.2, lumps: 14, sparks: 12, debris: 12, scorch: 7, shake: 0.72,
      flash: { size: 8, life: 0.13, core: 0xfffbe0, mid: 0xffb84a, edge: 0xd2501a, lift: 5 },
      fire: { core: 0xffecb0, mid: 0xff922e, edge: 0xa03414, smoke: 0x73626c },
    },
    sound: {
      shot: { file: 'mortero-disparo', vol: 0.7, pitch: 0.05, swing: 0.08, voices: 3, gap: 0.05, layers: [{ tone: 'sine', from: 210, to: 48, len: 0.3, vol: 1.6 }, { noise: 'lowpass', from: 700, to: 120, len: 0.25, vol: 1 }] },
      fly: { file: 'mortero-silbido', vol: 0.16, pitch: 0, swing: 0, voices: 3, gap: 0, layers: [{ tone: 'sine', from: 1150, to: 1150, len: 1, vol: 0.3 }] },
      blast: { file: 'mortero-explosion', vol: 0.9, pitch: 0.05, swing: 0.1, voices: 3, gap: 0.05, layers: [{ noise: 'lowpass', from: 1500, to: 55, len: 1.2, vol: 1.5 }, { tone: 'sine', from: 90, to: 24, len: 1, vol: 1.5 }] },
      robot: { file: 'explosivo-chapa', vol: 0.5, pitch: 0.1, swing: 0.12, voices: 3, gap: 0.06, layers: [{ tone: 'triangle', from: 320, to: 290, len: 0.4, vol: 0.5 }] },
      wall: { file: 'explosivo-cascotes', vol: 0.5, pitch: 0.1, swing: 0.2, voices: 3, gap: 0.08, layers: [{ noise: 'bandpass', q: 0.7, from: 1000, to: 350, len: 0.8, vol: 0.7 }] },
    },
  },
  // Un solo tiro que pesa: silencio, energía que se junta y una línea blanca que parte la pantalla.
  aguja: {
    category: 'energia',
    muzzle: { size: 5.4, life: 0.14, core: 0xffffff, mid: 0xc79bff, edge: 0x6a35e0, lift: 1.6, light: 170 },
    punch: 0.9, casing: false, kick: 1.9,
    charge: { style: 'punta', time: 1, size: 1.05 },
    energy: {
      beam: { life: 0.56 }, length: 0, sway: 0.75,
      main: { width: 0.34, min: 0.0062, core: 0xfffaff, edge: 0x9a5cff, bright: 2.6 },
      arc: { width: 0.055, min: 0.0016, core: 0xf4e8ff, edge: 0x8a4dff, bright: 2.2 },
    },
    melt: {
      burst: { size: 3.4, life: 0.12, core: 0xffffff, mid: 0xffcf8a, edge: 0x8a4dff, lift: 0.6 },
      drops: 11, sparks: 9, crawl: 4, mark: 1.45, scar: 'fundido', push: 0.75, dust: 0xcdbcae,
    },
    sound: {
      charge: { file: 'aguja-carga', vol: 0.2, pitch: 0.03, swing: 0.08, voices: 3, gap: 0.25, layers: [{ tone: 'sawtooth', from: 220, to: 900, len: 0.95, vol: 0.18 }, { tone: 'sine', from: 440, to: 1800, len: 0.95, vol: 0.2 }] },
      shot: { file: 'aguja-disparo', vol: 0.72, pitch: 0.04, swing: 0.08, voices: 4, gap: 0.05, layers: [{ noise: 'highpass', from: 5000, to: 900, len: 0.16, vol: 1.2 }, { tone: 'sine', from: 150, to: 34, len: 0.32, vol: 1.4 }, { tone: 'sawtooth', from: 1500, to: 90, len: 0.6, vol: 0.3 }] },
      robot: { file: 'aguja-chapa', vol: 0.5, pitch: 0.07, swing: 0.12, voices: 3, gap: 0.05, layers: [{ tone: 'triangle', from: 520, to: 500, len: 0.35, vol: 0.5 }, { noise: 'highpass', from: 4200, to: 2600, len: 0.5, vol: 0.4 }] },
      wall: { file: 'aguja-piedra', vol: 0.36, pitch: 0.1, swing: 0.2, voices: 3, gap: 0.05, layers: [{ noise: 'bandpass', q: 0.8, from: 1300, to: 400, len: 0.2, vol: 1 }, { noise: 'highpass', from: 4000, to: 2600, len: 0.4, vol: 0.3 }] },
    },
  },
  // Nervioso y eléctrico: un latigazo quebrado, siempre al mismo pulso.
  arco: {
    category: 'energia',
    muzzle: { size: 1.7, life: 0.07, core: 0xffffff, mid: 0x6fe6ff, edge: 0x1f7fe0, lift: 0.9, light: 60 },
    punch: 0.32, casing: false, kick: 0.8,
    charge: { style: 'horquilla', time: 0.5, size: 0.4 },
    energy: {
      length: 5.2, sway: 0.62,
      main: { width: 0.16, min: 0.0042, core: 0xf6ffff, edge: 0x2fb4ff, bright: 2.5 },
      arc: { width: 0.04, min: 0.0012, core: 0xdffbff, edge: 0x2a90ff, bright: 2 },
    },
    melt: {
      burst: { size: 1.5, life: 0.08, core: 0xffffff, mid: 0x86ecff, edge: 0x2a7cf0, lift: 0.4 },
      drops: 0, sparks: 5, crawl: 4, mark: 1.15, scar: 'rayo', push: 0.26, dust: 0xc4bcc0,
    },
    sound: {
      shot: { file: 'arco-disparo', vol: 0.42, pitch: 0.07, swing: 0.14, voices: 5, gap: 0.04, layers: [{ tone: 'sawtooth', from: 980, to: 150, len: 0.16, vol: 0.5 }, { noise: 'highpass', from: 3800, to: 2000, len: 0.12, vol: 0.8 }, { tone: 'sine', from: 180, to: 60, len: 0.1, vol: 0.7 }] },
      robot: { file: 'arco-chapa', vol: 0.34, pitch: 0.09, swing: 0.16, voices: 4, gap: 0.05, layers: [{ tone: 'triangle', from: 900, to: 860, len: 0.16, vol: 0.4 }, { noise: 'highpass', from: 5000, to: 3200, len: 0.18, vol: 0.5 }] },
      wall: { file: 'arco-piedra', vol: 0.24, pitch: 0.12, swing: 0.2, voices: 3, gap: 0.05, layers: [{ noise: 'bandpass', q: 0.8, from: 2600, to: 700, len: 0.14, vol: 0.9 }] },
    },
  },
};
