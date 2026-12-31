/** Las 8 armas. Cada una se tiene que reconocer por la forma de la boca, que es lo que se ve venir. */
import type { WeaponId } from '../../shared/weapons.ts';
import { BONE, BRASS, COPPER, DARK, IRON, STEEL, shape } from './forms.ts';
import type { Forge, V3 } from './forms.ts';

export interface GunModel {
  build: (s: Forge) => void;
  /** Distancia del eje a la boca. */
  muzzle: number;
  /** Parte que gira al disparar. */
  spin?: { at: V3; build: (s: Forge) => void };
}
const Q = Math.PI / 2;
const FWD: V3 = [Q, 0, 0];
const ring = (n: number, r: number, f: (x: number, y: number, a: number) => void) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; f(Math.sin(a) * r, Math.cos(a) * r, a); } };

export const GUNS: Record<WeaponId, GunModel> = {
  // Ametralladora de manivela, con tambor de bronce.
  repetidora: {
    muzzle: 2,
    build(s) {
      s.box(0.56, 0.66, 1.15, STEEL, { at: [0, 0.02, 0.02], k: 0.13, tz: 0.86 });
      s.lathe([[0, -0.24], [0.44, -0.24], [0.5, -0.1], [0.5, 0.1], [0.44, 0.24], [0, 0.24]], BRASS, { at: [0, -0.5, 0.05], rot: [0, 0, Q], n: 16 });
      s.lathe([[0, -0.29], [0.2, -0.29], [0.2, 0.29], [0, 0.29]], IRON, { at: [0, -0.5, 0.05], rot: [0, 0, Q], n: 10 });
      s.lathe([[0.2, 0], [0.37, 0], [0.37, 0.24], [0.2, 0.24]], BRASS, { at: [0, 0.04, 0.56], rot: FWD, n: 14 });
      s.box(0.1, 0.22, 0.5, BRASS, { at: [0, 0.42, -0.05], k: 0.03 });
    },
    spin: { at: [0, 0.04, 0.7], build(s) {
      ring(6, 0.18, (x, y) => s.cyl(0.066, 0.066, 1.25, IRON, { at: [x, y, 0.62], rot: FWD, n: 7, metal: 0.8 }));
      for (const z of [0.42, 1.1]) s.cyl(0.29, 0.29, 0.13, BRASS, { at: [0, 0, z], rot: FWD, n: 12 });
      s.cyl(0.07, 0.07, 1.3, DARK, { at: [0, 0, 0.6], rot: FWD, n: 6 });
    } },
  },
  // Diapasón de plasma: dos púas que contienen la descarga.
  arco: {
    muzzle: 1.95,
    build(s) {
      s.lathe([[0, -0.6], [0.24, -0.6], [0.4, -0.3], [0.4, 0.25], [0.24, 0.5], [0, 0.5]], STEEL, { rot: FWD, n: 12 });
      s.pair((q, k) => {
        q.tube([[k * 0.2, 0, 0.35], [k * 0.5, 0.02, 0.75], [k * 0.42, 0.02, 1.4], [k * 0.17, 0.02, 1.95]], (t) => 0.13 - t * 0.075, BRASS, { up: [0, 1, 0], sq: [0.8, 1.7], seg: 12 });
      });
      s.ball(0.23, 0x62e6ff, { at: [0, 0.02, 1.08], glow: 1.5, scale: [0.8, 0.8, 1.9] });
      for (const z of [0.5, 0.68, 0.86]) s.ring(0.27 - (z - 0.5) * 0.25, 0.055, COPPER, { at: [0, 0.02, z], n: 14 });
      s.ball(0.15, 0x62e6ff, { at: [0, 0.4, -0.12], glow: 1.1 }).ring(0.18, 0.05, BRASS, { at: [0, 0.4, -0.12], rot: [Q, 0, 0], n: 12 });
    },
  },
  // Trabuco de dos campanas.
  dispersor: {
    muzzle: 1.65,
    build(s) {
      s.box(0.82, 0.62, 1.05, 0x6b3a2c, { at: [0, 0, -0.05], k: 0.17, tz: 0.8 });
      s.pair((q, k) => {
        q.lathe([[0.12, 0], [0.24, 0], [0.22, 0.65], [0.27, 0.95], [0.42, 1.22], [0.42, 1.28], [0.33, 1.28], [0.2, 0.98], [0.14, 0.5]], BRASS, { at: [k * 0.29, 0.03, 0.36], rot: FWD, n: 14 });
        q.cyl(0.17, 0.17, 0.1, DARK, { at: [k * 0.29, 0.03, 1.15], rot: FWD, n: 10 });
        q.cyl(0.14, 0.2, 0.32, IRON, { at: [k * 0.24, 0.34, -0.36], rot: [-0.5, 0, 0], n: 8 });
      });
      s.box(1.02, 0.2, 0.26, IRON, { at: [0, 0.03, 0.78], k: 0.06 });
    },
  },
  // Panal: seis celdas con un misil en cada una.
  avispero: {
    muzzle: 1.05,
    build(s) {
      s.lathe([[0, -0.8], [0.42, -0.8], [0.68, -0.45], [0.68, 0.7], [0.6, 0.8], [0, 0.8]], 0x8c3f2a, { at: [0, 0.1, 0.05], rot: FWD, n: 6, k: 0.08, metal: 0.3 });
      s.lathe([[0.5, 0], [0.76, 0], [0.76, 0.2], [0.5, 0.2]], BRASS, { at: [0, 0.1, 0.68], rot: FWD, n: 6 });
      s.lathe([[0.5, 0], [0.74, 0], [0.74, 0.16], [0.5, 0.16]], BRASS, { at: [0, 0.1, -0.4], rot: FWD, n: 6 });
      const cell = (x: number, y: number) => s.cyl(0.18, 0.18, 0.12, DARK, { at: [x, y + 0.1, 0.84], rot: FWD, n: 6 }).cone(0.13, 0.34, 0xff8a4d, { at: [x, y + 0.1, 0.96], rot: FWD, n: 8, glow: 0.5 });
      ring(6, 0.39, cell); cell(0, 0);
    },
  },
  // Aguja de duelo: larguísima, con mira de catalejo.
  aguja: {
    muzzle: 3.4,
    build(s) {
      s.lathe([[0, -0.85], [0.2, -0.85], [0.36, -0.5], [0.3, 0.5], [0.14, 0.85], [0, 0.85]], 0x413a6b, { rot: FWD, n: 12, metal: 0.4 });
      s.tube([[0, 0.16, 0.5], [0, 0.13, 1.8], [0, 0.04, 3.4]], [0.13, 0.03], STEEL, { up: [0, 1, 0], sq: [0.7, 1.2] });
      s.tube([[0, -0.2, 0.5], [0, -0.15, 1.6], [0, -0.05, 3]], [0.12, 0.03], STEEL, { up: [0, 1, 0], sq: [0.7, 1.2] });
      s.tube([[0, -0.02, 0.6], [0, -0.01, 1.8], [0, 0, 3.1]], [0.075, 0.03], 0xc9a2ff, { glow: 1.5, n: 6 });
      for (const [z, r] of [[0.85, 0.3], [1.45, 0.25], [2.05, 0.19]]) s.ring(r, 0.05, BRASS, { at: [0, 0, z], n: 14 });
      s.lathe([[0, -0.4], [0.1, -0.4], [0.1, 0.1], [0.19, 0.4], [0, 0.4]], BRASS, { at: [0, 0.52, 0.02], rot: FWD, n: 10 });
      s.cyl(0.14, 0.14, 0.05, 0xc9a2ff, { at: [0, 0.52, 0.43], rot: FWD, n: 10, glow: 1.2 }).box(0.1, 0.3, 0.2, IRON, { at: [0, 0.34, 0], k: 0.03 });
    },
  },
  // Cañón de bronce con boca de fiera.
  canon: {
    muzzle: 2.45,
    build(s) {
      s.lathe([[0, -0.75], [0.16, -0.75], [0.2, -0.6], [0.48, -0.5], [0.54, -0.1], [0.46, 0.45], [0.35, 0.6], [0.29, 1.6], [0.33, 1.75], [0.5, 2.05], [0.5, 2.35], [0.3, 2.35], [0.26, 1.8]], 0x4a4a5e, { rot: FWD, n: 16, metal: 0.8 });
      for (const [z, r] of [[-0.42, 0.55], [0.5, 0.45], [1.15, 0.38]]) s.cyl(r, r, 0.16, BRASS, { at: [0, 0, z], rot: FWD, n: 16 });
      s.cyl(0.27, 0.27, 0.05, 0xff9d3c, { at: [0, 0, 1.95], rot: FWD, n: 12, glow: 0.8 });
      ring(6, 0.44, (x, y) => s.cone(0.1, 0.32, BONE, { at: [x, y, 2.44], rot: [Q, 0, 0], n: 5 }));
      s.pair((q, k) => q.ball(0.09, 0xffc25a, { at: [k * 0.27, 0.42, 1.98], glow: 1.4 }).box(0.3, 0.1, 0.3, BRASS, { at: [k * 0.27, 0.53, 1.97], rot: [0.2, 0, k * 0.4], k: 0.03 }));
    },
  },
  // Olla de hierro: corta, gorda y apuntando al cielo.
  mortero: {
    muzzle: 1.45,
    build(s) {
      const tilt: V3 = [Math.PI / 3.6, 0, 0];
      s.lathe([[0, -0.75], [0.3, -0.7], [0.6, -0.4], [0.64, 0], [0.5, 0.45], [0.5, 0.75], [0.66, 0.85], [0.66, 1.05], [0.46, 1.05], [0.42, 0.5]], 0x45435a, { at: [0, 0.25, 0.2], rot: tilt, n: 16, metal: 0.7 });
      s.lathe([[0.55, -0.1], [0.69, -0.1], [0.69, 0.1], [0.55, 0.1]], BRASS, { at: [0, 0.25, 0.2], rot: tilt, n: 16 });
      s.cyl(0.42, 0.42, 0.06, 0xffb35c, { at: [0, 0.8, 0.86], rot: tilt, n: 14, glow: 0.7 });
      s.pair((q, k) => q.cut(shape.gear(0.4, 9), 0.16, BRASS, { at: [k * 0.68, 0.18, 0.12], rot: [0, Q, 0] }));
      s.box(1.2, 0.32, 0.9, IRON, { at: [0, -0.32, -0.1], k: 0.09 });
    },
  },
  // Cabeza de dragón: el fuego le sale de la boca.
  soplete: {
    muzzle: 1.75,
    build(s) {
      s.lathe([[0, -0.7], [0.28, -0.6], [0.36, -0.2], [0.3, 0.5], [0, 0.5]], 0x9c3a24, { rot: FWD, n: 12, metal: 0.35 });
      s.lathe([[0, -0.62], [0.16, -0.6], [0.29, -0.4], [0.29, 0.4], [0.16, 0.6], [0, 0.62]], BRASS, { at: [0, 0.54, -0.22], rot: FWD, n: 12 });
      s.hose([[0, 0.54, 0.38], [0, 0.6, 0.66], [0, 0.36, 0.72]], 0.09, IRON, { rings: 4 });
      s.box(0.6, 0.36, 0.95, 0x9c3a24, { at: [0, 0.16, 1.02], rot: [-0.14, 0, 0], tx: 0.62, tz: 0.8, k: 0.1, metal: 0.35 });
      s.box(0.52, 0.17, 0.85, BRASS, { at: [0, -0.24, 0.94], rot: [0.22, 0, 0], k: 0.06 });
      s.ball(0.2, 0xff8a2b, { at: [0, -0.02, 1.02], glow: 1.7, scale: [1.1, 0.7, 1.7] });
      s.pair((q, k) => {
        q.ball(0.075, 0xffd24a, { at: [k * 0.25, 0.32, 1.05], glow: 1.7, detail: 1 });
        q.tube([[k * 0.2, 0.34, 0.7], [k * 0.32, 0.56, 0.4], [k * 0.36, 0.62, 0.02]], [0.1, 0.02], BONE, { n: 6 });
        for (let i = 0; i < 3; i++) q.cone(0.055, 0.17, BONE, { at: [k * 0.2, -0.04, 1.42 - i * 0.22], rot: [Math.PI, 0, 0], n: 5 });
      });
    },
  },
};
