/**
 * Los 12 robots, uno por uno. Cada diseño sale de una sola idea que se cuenta en una frase,
 * y de ahí la silueta, la cara, el color y qué parte se mueve. La prueba es siempre la misma:
 * se tiene que reconocer de lejos, a contraluz y sin leer el nombre.
 *
 * Medidas en metros. El origen del torso es la cadera; +z es adelante y +x es SU izquierda.
 */
import * as THREE from 'three';
import type { RobotId } from '../../shared/robots.ts';
import { BONE, BRASS, COPPER, DARK, EQ, IRON, STEEL, shape } from './forms.ts';
import type { Forge, Spot, V2, V3 } from './forms.ts';

export type Legs = 'humano' | 'ave' | 'arana';
/** Estado de ánimo del robot en este cuadro. */
export interface Life {
  t: number; dt: number; speed: number;
  /** De 0 a 1: caminando, en el aire, disparando. */
  walk: number; air: number; fire: number;
  /** Hacia dónde mira la cabeza, y párpados (1 = abiertos). */
  look: number; nod: number; blink: number;
  turn: number;
  /** Segundos que lleva quieto. */
  still: number;
}
/** Pieza con movimiento propio. */
export interface Bit {
  at: V3; rot?: V3;
  /** Cuelga de otra pieza (por su posición en la lista) en lugar del torso. */
  on?: number;
  build: (s: Forge) => void;
  move?: (n: THREE.Object3D, a: Life, b: Bit) => void;
}
export interface Look {
  legs: Legs;
  /** Altura de la cadera, separación de las patas y altura del tobillo. */
  hip: number; spread: number; ankle: number;
  /** Cuánto abre los pies respecto de la cadera, cuánto le sobra de largo a la pata y bamboleo al andar. */
  stance?: number; reach?: number; roll?: number;
  /** Dónde van las armas de los brazos (se espeja) y la de arriba. */
  hands: V3; top?: V3;
  body: (s: Forge) => void;
  bits?: Bit[];
  pelvis?: (s: Forge) => void;
  /** Cada hueso cuelga hacia -y desde su articulación. `L` es el largo, `k` el lado. */
  thigh: (s: Forge, L: number, k: number) => void;
  shin: (s: Forge, L: number, k: number) => void;
  foot: (s: Forge, k: number) => void;
  /** Bocas de humo sobre el torso. */
  smoke?: V3[];
}

const Q = Math.PI / 2, TAU = Math.PI * 2;
const FWD: V3 = [Q, 0, 0], SIDE: V3 = [0, 0, Q];
const { sin, cos, abs, min, max } = Math;
const wave = (t: number, f: number, a: number) => sin(t * f) * a;
/** Cabeza que mira alrededor. */
const gaze = (yaw = 1, pitch = 1): Bit['move'] => (n, a, b) => { n.rotation.y = (b.rot?.[1] ?? 0) + a.look * yaw; n.rotation.x = (b.rot?.[0] ?? 0) + a.nod * pitch + wave(a.t, 1.6, 0.02); };
const blink: Bit['move'] = (n, a) => { n.scale.y = a.blink; };
/** Capa que rodea la espalda: `u` va de un hombro al otro, `v` baja. */
const cape = (open: number, r0: number, r1: number, y0: number, drop: number, rag = 0, teeth = 7) => (u: number, v: number): V3 => {
  const a = Math.PI + (u - 0.5) * open, fold = 1 + sin(u * 22) * 0.05 * v, r = (r0 + (r1 - r0) * v ** 0.8) * fold;
  const cut = rag * v * abs(((u * teeth) % 1) - 0.5) * 2;
  return [sin(a) * r, y0 - (drop - cut) * v, cos(a) * r];
};
/** Orienta una placa para que apoye sobre un tambor acostado, mirando hacia afuera en el ángulo `a`. */
const onDrum = (a: number): V3 => {
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-cos(a), sin(a), 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(sin(a), cos(a), 0)));
  return [e.x, e.y, e.z];
};
const cross = (w: number, r: number): V2[] => [[-w, -r], [w, -r], [w, -w], [r, -w], [r, w], [w, w], [w, r], [-w, r], [-w, w], [-r, w], [-r, -w], [-w, -w]];
const hem = (p: Spot) => p.v ** 1.6;

/* Paletas que se repiten en más de una pieza del mismo robot. */
const IVORY = 0xe9dcc0, COBALT = 0x2c58b0, AMBER = 0xffbe55;
const COAL = 0x3d3a4c, BLOOD = 0xa53a2a, EMBER = 0xff7a24;
const CREAM = 0xf3e2ba, PETROL = 0x1d6b72;
const TEAL = 0x13a89a, MAGENTA = 0xe0357f;
const NIGHT = 0x352c63, VIOLET = 0xb98cff, PORCELAIN = 0xf6efe6;
const LIME = 0x9cc23a, MOSS = 0x4e6b2c, CORAL = 0xff7048;
const CRIMSON = 0xc21f36, PEARL = 0xf3e6cc;
const NAVY = 0x24386e, GOLD = 0xeeb03e, MOON = 0xfff0b0;
const STORM = 0x1f6480, ORANGE = 0xf2802a, FANG = 0xfaf3e0;
const SAND = 0xe2c188, TERRA = 0xc4532f, JADE = 0x2a8078, LEATHER = 0x7d5232;
const PLUM = 0x5a3458, SPROUT = 0x8dffa0;
const SLICKER = 0xf0b32c, SEA = 0x24476e, OCTO = 0xf2603f;

export const LOOKS: Record<RobotId, Look> = {
  /* Un castillo que te mira: el portón es la boca, las ventanas encendidas son los ojos. */
  bastion: {
    legs: 'humano', hip: 3, spread: 1.3, ankle: 0.5, roll: 0.055, hands: [3.5, 0.7, 0.75], top: [0, 4.85, 0.1],
    body(s) {
      s.box(3.5, 3.4, 2.5, IVORY, { at: [0, 1.85, 0], tx: 1.13, k: 0.3 });
      s.box(2.9, 0.9, 2.3, COBALT, { at: [0, 0.2, 0], k: 0.2 });
      // Portón: marco dorado, hueco oscuro y el horno encendido en el fondo.
      s.cut(shape.arch(1.24, 2.16), 0.5, BRASS, { at: [0, 0.06, 1.3], hole: shape.arch(1.02, 1.82).map(([x, y]): V2 => [x, y + 0.14]), bevel: 0.08 });
      s.cut(shape.arch(1.05, 1.95), 0.1, 0xff9a35, { at: [0, 0.12, 1.26], glow: 0.9 });
      // Sillares salteados, para que se lea como piedra.
      for (const [x, y, z] of [[1.55, 0.75, 1], [-1.6, 1.25, 1], [1.62, 1.9, 1], [-1.62, 2.2, 1], [1.1, 0.75, -1], [-0.2, 0.55, -1], [-1.3, 0.95, -1]]) s.box(0.52, 0.3, 0.12, 0xcdbd9c, { at: [x, y, z * 1.27], k: 0.05 });
      // Estandarte en la espalda: es lo que ve quien lo maneja.
      s.box(2.7, 0.2, 0.26, BRASS, { at: [0, 3.25, -1.42], k: 0.05 }).pair((q, k) => q.ball(0.17, BRASS, { at: [k * 1.42, 3.25, -1.42] }));
      s.slab((u, v) => [(0.5 - u) * 2.2, 3.2 - v * (2.95 - abs(u - 0.5) * 1.1), -1.5 - sin(u * 14) * 0.04 * v], COBALT, { th: 0.07, nu: 14, nv: 14, sway: (p) => hem(p) * 0.4, tint: (p) => (p.u < 0.08 || p.u > 0.92 || p.v > 0.92 ? BRASS : COBALT) });
      s.cut(shape.star(4, 0.95, 0.3), 0.14, EQ, { at: [0, 2.05, -1.6], glow: 0.4 });
      s.cut(shape.star(4, 0.34, 0.17), 0.3, COBALT, { at: [0, 2.32, 1.62] });
      // Cejas de piedra sobre las ventanas.
      s.pair((q, k) => {
        q.box(1.2, 0.72, 0.3, DARK, { at: [k * 0.86, 2.95, 1.2], rot: [0, 0, k * 0.2], k: 0.06 });
        q.box(1.5, 0.42, 0.75, COBALT, { at: [k * 0.88, 3.38, 1.24], rot: [0.12, 0, k * 0.24], k: 0.11 });
        q.box(1.4, 0.12, 0.8, BRASS, { at: [k * 0.86, 3.16, 1.26], rot: [0.12, 0, k * 0.24], k: 0.04 });
      });
      // Corona de almenas y torre del homenaje, donde va el cañón.
      s.box(4.1, 0.34, 2.8, BRASS, { at: [0, 3.68, 0], k: 0.1 });
      for (const z of [1.12, -1.12]) for (let i = -2; i <= 2; i++) s.box(0.5, 0.62, 0.46, IVORY, { at: [i * 0.8, 4.12, z], k: 0.09 });
      s.lathe([[0, 3.7], [1, 3.7], [0.86, 4.1], [0.86, 4.35], [0, 4.35]], COBALT, { n: 10, k: 0.09 });
      s.pair((q, k) => {
        // Torres de los hombros, con techo en punta y banderín.
        const at: V3 = [k * 2.75, 0, -0.1];
        q.lathe([[0.1, 0.55], [0.6, 0.95], [0.92, 1.5], [0.92, 3.5], [1.16, 3.8], [1.16, 4.2], [0, 4.2]], IVORY, { at, n: 14, k: 0.08 });
        q.lathe([[0.94, 0], [1.02, 0], [1.02, 0.26], [0.94, 0.26]], EQ, { at: [at[0], 2.95, at[2]], n: 14, glow: 0.35 });
        q.lathe([[1.34, 4.15], [1.3, 4.3], [0.78, 5], [0.3, 6.05], [0, 6.3]], COBALT, { at, n: 14, k: 0.06, to: 0x5b93e6 });
        q.lathe([[0.1, 4.05], [1.36, 4.05], [1.36, 4.2], [0.1, 4.2]], BRASS, { at, n: 14, k: 0.04 });
        q.ball(0.15, BRASS, { at: [at[0], 6.36, at[2]] }).cyl(0.035, 0.035, 1, BRASS, { at: [at[0], 6.8, at[2]], n: 5 });
        q.slab((u, v) => [at[0], 7.2 - v * 0.55 * (1 - u * 0.8) - u * 0.12, at[2] - u * 1.35], EQ, { th: 0.05, nu: 6, nv: 2, sway: (p) => p.u * 0.9 });
        for (const [y, a] of [[2.2, 0.35], [2.2, -0.5]]) q.box(0.2, 0.62, 0.1, AMBER, { at: [at[0] + sin(a) * 0.92, y, at[2] + cos(a) * 0.92], rot: [0, a, 0], glow: 1.1, k: 0.02 });
        q.arm([k * 2.8, 0.95, 0], [k * 3.15, 0.35, -0.25], [k * 3.4, 0.65, 0.55], 0.4, STEEL);
        // Escudos de los costados.
        const sh: V3 = [k * 4.02, 1.75, -0.35];
        q.cut(shape.shield(1.16, 3.3), 0.24, BRASS, { at: sh, rot: [0, k * Q, k * 0.06], bevel: 0.08 });
        q.cut(shape.shield(0.98, 2.95), 0.34, COBALT, { at: sh, rot: [0, k * Q, k * 0.06], bevel: 0.05 });
        q.cut(shape.star(4, 0.72, 0.24), 0.46, EQ, { at: [sh[0], sh[1] + 0.15, sh[2]], rot: [0, k * Q, k * 0.06], glow: 0.4 });
      });
    },
    bits: [
      // Ojos-ventana.
      { at: [0, 2.95, 1.38], build(s) { s.pair((q, k) => { q.box(0.8, 0.34, 0.1, AMBER, { at: [k * 0.84, 0, 0], rot: [0, 0, k * 0.2], glow: 1.7, k: 0.03 }); q.box(0.09, 0.4, 0.14, DARK, { at: [k * 0.84, 0, 0.02], rot: [0, 0, k * 0.2], k: 0.02 }); }); }, move: blink },
      // Rastrillo: se levanta cuando dispara y castañetea si está aburrido.
      { at: [0, 0.12, 1.42], build(s) {
        for (let i = -2; i <= 2; i++) { const h = 1.85 - abs(i) * 0.24; s.box(0.13, h, 0.12, IRON, { at: [i * 0.36, h / 2 + 0.02, 0], k: 0.03 }); s.cone(0.1, 0.26, IRON, { at: [i * 0.36, -0.06, 0], rot: [Math.PI, 0, 0], n: 4 }); }
        for (const y of [0.42, 0.88, 1.34]) s.box(1.78, 0.12, 0.14, IRON, { at: [0, y, 0.02], k: 0.03 });
      }, move(n, a) { n.position.y = 0.12 + a.fire * 0.5 + (a.still > 4 && a.t % 6 < 0.7 ? abs(sin(a.t * 14)) * 0.16 : 0); } },
    ],
    pelvis(s) { s.box(2.5, 0.8, 1.5, STEEL, { at: [0, -0.1, 0], k: 0.18 }); s.cyl(0.62, 0.62, 3.4, BRASS, { at: [0, -0.1, 0], rot: SIDE }); },
    thigh(s, L) { s.lathe([[0, -L], [0.45, -L], [0.72, -L * 0.45], [0.66, 0.1], [0, 0.2]], IVORY, { n: 10, k: 0.08 }); s.box(1.15, L * 0.55, 0.35, COBALT, { at: [0, -L * 0.42, 0.6], k: 0.1, tx: 1.1 }); },
    shin(s, L) {
      s.cyl(0.5, 0.5, 1.2, IRON, { rot: SIDE });
      s.lathe([[0, -L * 0.98], [0.74, -L * 0.98], [0.8, -L * 0.8], [0.56, -L * 0.2], [0, 0]], IVORY, { n: 10, k: 0.08 });
      s.cut(shape.shield(0.62, 1.15), 0.3, BRASS, { at: [0, 0.02, 0.62], bevel: 0.08 }).cut(shape.star(4, 0.32, 0.13), 0.4, COBALT, { at: [0, 0.08, 0.64] });
      s.lathe([[0.7, 0], [0.86, 0], [0.86, 0.22], [0.7, 0.22]], BRASS, { at: [0, -L * 0.8, 0], n: 10 });
    },
    foot(s) { s.box(1.75, 0.62, 2.3, COBALT, { at: [0, -0.19, 0.22], tx: 0.7, tz: 0.6, sz: -0.14, k: 0.13 }); s.box(1.86, 0.2, 2.42, BRASS, { at: [0, -0.4, 0.22], k: 0.06 }); },
  },

  /* Un toro de fundición: la cabeza es un yunque y en el lomo lleva un crisol hirviendo. */
  yunque: {
    legs: 'arana', hip: 2.6, spread: 2.2, ankle: 0.42, roll: 0.045, hands: [3, 0.85, 1.1], top: [1.25, 4.1, -0.7],
    body(s) {
      s.ball(2.15, COAL, { at: [0, 1.55, -0.55], scale: [1.16, 0.95, 1.18], metal: 0.35 });
      s.lathe([[0, -0.6], [1.5, -0.5], [1.9, 0], [1.6, 0.5], [0, 0.6]], IRON, { at: [0, 0.25, -0.2], n: 14 });
      // Costillas remachadas del lomo.
      for (const [z, r] of [[-1.75, 1.72], [-0.75, 2.12], [0.3, 2.02]]) {
        s.slab((u, v) => { const a = (u - 0.5) * 2.7; return [sin(a) * r * 1.2, 1.5 + cos(a) * r * 1, z + (v - 0.5) * 0.5]; }, BLOOD, { th: 0.2, nu: 18, nv: 1, metal: 0.3 });
        for (let i = -3; i <= 3; i++) { const a = i * 0.36; s.ball(0.1, BRASS, { at: [sin(a) * r * 1.26, 1.5 + cos(a) * r * 1.06, z], detail: 1 }); }
      }
      // Grietas de brasa entre las costillas.
      for (const z of [-1.25, -0.22]) s.slab((u, v) => { const a = (u - 0.5) * 2.5; return [sin(a) * 2.53, 1.52 + cos(a) * 2.08, z + (v - 0.5) * 0.2 + sin(u * 40) * 0.05]; }, EMBER, { th: 0.05, nu: 26, nv: 1, glow: 1.2 });
      // Crisol volcado sobre un hombro, con la colada chorreando.
      s.lathe([[0, -0.75], [0.62, -0.7], [0.88, -0.1], [0.82, 0.45], [1, 0.6], [1, 0.82], [0.78, 0.82], [0.7, 0.5]], IRON, { at: [-0.95, 3.95, -0.85], rot: [0.08, 0, 0.16], n: 16, metal: 0.7 });
      s.cyl(0.8, 0.8, 0.1, 0xffa030, { at: [-1.05, 4.6, -0.85], rot: [0.08, 0, 0.16], n: 16, glow: 1.6 });
      s.tube([[-1.75, 4.62, -0.5], [-2.02, 4.2, -0.45], [-2.0, 3.6, -0.45], [-2.18, 3.1, -0.4]], (t) => 0.2 - 0.09 * t + (t > 0.9 ? 0.05 : 0), 0xff8a24, { glow: 1.3 });
      s.lathe([[0, 0], [0.7, 0], [0.5, 0.4], [0, 0.4]], STEEL, { at: [1.25, 3.4, -0.7], n: 10 });
      // Boca del horno en el anca.
      s.lathe([[0.62, 0], [0.95, 0], [0.95, 0.35], [0.62, 0.35]], BRASS, { at: [0, 1.75, -2.75], rot: [-Q, 0, 0], n: 16 }).cyl(0.68, 0.68, 0.16, EMBER, { at: [0, 1.75, -2.95], rot: [-Q, 0, 0], n: 16, glow: 1.2 });
      for (let i = -1; i <= 1; i++) s.box(0.13, 1.3, 0.14, IRON, { at: [i * 0.4, 1.75, -3.08], k: 0.03 });
      s.pair((q, k) => {
        q.lathe([[0.2, 0], [0.34, 0], [0.26, 1.1], [0.4, 1.25], [0.4, 1.5], [0.22, 1.5]], COPPER, { at: [k * 0.85, 3.0, -2.15], rot: [-0.5, 0, k * -0.12], n: 10 });
        // Hombros: placas de forja con la franja del equipo.
        q.cap(1.3, 0.42, BLOOD, { at: [k * 2.35, 1.95, 0.5], rot: [0.25, 0, k * -0.75], scale: [1, 0.85, 1.15], th: 0.22, metal: 0.3 });
        q.cap(1.44, 0.17, EQ, { at: [k * 2.4, 1.95, 0.5], rot: [0.25, 0, k * -0.75], scale: [1, 0.85, 1.15], th: 0.14 });
        q.arm([k * 2.45, 1.7, 0.6], [k * 3.15, 0.95, 0.1], [k * 3.0, 0.8, 0.9], 0.42, COAL);
      });
    },
    bits: [
      // Cabeza-yunque: mesa ancha arriba, cintura angosta y base ancha.
      { at: [0, 1.75, 1.75], build(s) {
        const anvil: V2[] = [[-0.95, -1.35], [0.95, -1.35], [0.9, -1], [0.5, -0.62], [0.56, -0.18], [1.35, 0.2], [1.35, 0.78], [-1.35, 0.78], [-1.35, 0.2], [-0.56, -0.18], [-0.5, -0.62], [-0.9, -1]];
        s.box(1.4, 1.2, 1, IRON, { at: [0, 0, -0.35], k: 0.2 });
        s.cut(anvil, 1.35, 0x57546c, { at: [0, 0, 0.55], bevel: 0.13, metal: 0.85 });
        s.box(2.35, 0.14, 1.15, 0xffa040, { at: [0, 0.8, 0.55], glow: 0.55, k: 0.04 });
        s.pair((q, k) => {
          q.box(0.55, 0.4, 0.3, DARK, { at: [k * 0.72, 0.18, 1.18], rot: [0, 0, k * 0.4], k: 0.05 });
          q.tube([[k * 1.2, 0.5, 0.45], [k * 2.05, 0.45, 0.6], [k * 2.6, 0.95, 1.05], [k * 2.55, 1.75, 1.55]], (t) => 0.44 * (1 - t) ** 0.75 + 0.03, BONE, { seg: 16, n: 10, tint: (p) => (p.v > 0.8 ? 0xffa040 : p.v < 0.14 ? BRASS : p.v < 0.3 ? 0xb9a27c : BONE) });
          q.ball(0.14, DARK, { at: [k * 0.38, -1.0, 1.24], scale: [1.2, 0.9, 0.5] });
          q.box(0.7, 0.2, 0.4, BLOOD, { at: [k * 0.74, 0.46, 1.2], rot: [0.1, 0, k * 0.42], k: 0.06 });
        });
        s.ring(0.42, 0.09, BRASS, { at: [0, -1.42, 1.3], rot: [0.25, 0, 0], n: 18 });
      }, move(n, a) { n.rotation.y = a.look * 0.5; n.rotation.x = 0.1 + a.nod * 0.5 + a.walk * 0.12 + a.fire * 0.1 + (a.still > 3 && a.t % 7 < 1.2 ? sin((a.t % 7) * 5.2) * 0.12 : wave(a.t, 1.5, 0.025)); } },
      // Cola con maza: espanta moscas y enemigos.
      { at: [0, 0.75, -2.85], build(s) { s.hose([[0, 0, 0], [0, 0.1, -0.7], [0, -0.45, -1.35], [0, -1.05, -1.5]], 0.15, IRON, { rings: 9 }); s.lathe([[0, -0.4], [0.3, -0.3], [0.38, 0], [0.24, 0.3], [0, 0.35]], BRASS, { at: [0, -1.25, -1.52], n: 8 }); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; s.cone(0.09, 0.3, BONE, { at: [sin(a) * 0.42, -1.27, -1.52 + cos(a) * 0.42], rot: [cos(a) * Q, 0, -sin(a) * Q], n: 5 }); } }, move(n, a) { n.rotation.y = wave(a.t, 1.7, 0.35) - a.turn * 0.2; n.rotation.x = a.walk * 0.15 + wave(a.t, 2.3, 0.05); } },
      { on: 0, at: [0, 0.18, 1.35], build(s) { s.pair((q, k) => q.box(0.42, 0.19, 0.1, 0xffb03a, { at: [k * 0.7, 0, 0], rot: [0, 0, k * 0.4], glow: 2, k: 0.03 })); }, move: blink },
    ],
    thigh(s, L) { s.lathe([[0, -L], [0.42, -L], [0.72, -L * 0.5], [0.68, 0.1], [0, 0.35]], COAL, { n: 10, k: 0.08, metal: 0.35 }); s.box(1.05, L * 0.62, 0.3, BLOOD, { at: [0, -L * 0.45, 0.52], k: 0.1, metal: 0.3 }); },
    shin(s, L) {
      s.ball(0.56, EMBER, { glow: 0.7 }).cap(0.68, 0.45, BLOOD, { rot: [0.9, 0, 0], th: 0.16, metal: 0.3 });
      s.lathe([[0, -L], [0.7, -L], [0.72, -L * 0.75], [0.42, -L * 0.2], [0, -0.1]], IRON, { n: 10, k: 0.08, metal: 0.6 });
    },
    foot(s) { s.lathe([[0, -0.42], [0.98, -0.42], [1, -0.2], [0.7, 0.25], [0, 0.3]], 0x57546c, { n: 8, k: 0.1, metal: 0.8, scale: [1, 1, 1.12] }); s.lathe([[0.7, 0], [0.84, 0], [0.84, 0.14], [0.7, 0.14]], BRASS, { at: [0, 0.12, 0], n: 8 }); },
    smoke: [[0.95, 4.5, -2.8], [-0.95, 4.5, -2.8]],
  },

  /* Un maquinista gruñón y panzón: galera de chimenea, bigote de caños y el horno por sonrisa. */
  caldera: {
    legs: 'humano', hip: 2.35, spread: 1.2, ankle: 0.42, roll: 0.075, hands: [3.15, 1, 0.75], top: [2.35, 4.15, -0.5],
    body(s) {
      s.lathe([[0, 0], [1.3, 0.02], [2, 0.6], [2.28, 1.4], [2.22, 2.3], [1.85, 3.15], [1.2, 3.75], [0, 3.95]], COPPER, { n: 26 });
      s.lathe([[2.2, 0], [2.36, 0], [2.32, 0.3], [2.18, 0.3]], BRASS, { at: [0, 2.12, 0], n: 26 }).studs(18, 2.36, 2.27, 0.09, CREAM);
      s.lathe([[1.78, 0], [1.98, 0.1], [2.12, 0.34], [1.95, 0.36]], BRASS, { at: [0, 0.42, 0], n: 26 });
      // Boca del horno: media luna con dientes de reja.
      const grin = (w: number, h: number): V2[] => [[-w, 0], ...Array.from({ length: 9 }, (_, i): V2 => { const a = Math.PI + (i / 8) * Math.PI; return [cos(a) * w, sin(a) * h]; }), [w, 0]];
      s.cut(grin(1.34, 1.05), 0.5, BRASS, { at: [0, 1.72, 2.06], rot: [0.12, 0, 0], bevel: 0.1 });
      s.cut(grin(1.1, 0.82), 0.5, 0xff9a30, { at: [0, 1.65, 2.13], rot: [0.12, 0, 0], glow: 1.15 });
      for (let i = -2; i <= 2; i++) s.box(0.14, 0.95 - abs(i) * 0.17, 0.14, IRON, { at: [i * 0.4, 1.34 + abs(i) * 0.07, 2.4], rot: [0.12, 0, 0], k: 0.03 });
      // Nariz-válvula y ojos de buey.
      s.ball(0.34, COPPER, { at: [0, 2.42, 2.28] });
      s.pair((q, k) => {
        q.lathe([[0.3, 0], [0.54, 0], [0.54, 0.26], [0.3, 0.26]], BRASS, { at: [k * 0.72, 2.88, 1.62], rot: [Q - 0.28, 0, k * -0.36], n: 18 });
        q.cyl(0.42, 0.42, 0.12, DARK, { at: [k * 0.74, 2.9, 1.7], rot: [Q - 0.28, 0, k * -0.36], n: 16 });
        // Bigote: dos caños que se enrulan y largan vapor.
        q.tube([[0, 2.12, 2.42], [k * 0.7, 1.98, 2.5], [k * 1.5, 1.82, 2.1], [k * 2.1, 2.05, 1.65], [k * 2.2, 2.5, 1.6], [k * 1.95, 2.62, 1.75]], (t) => 0.12 + 0.2 * sin(min(1, t * 1.7) * Math.PI * 0.62) * (1 - t * 0.62), BRASS, { seg: 24, n: 10 });
        q.cap(1.15, 0.45, CREAM, { at: [k * 2.4, 2.45, -0.05], rot: [0, 0, k * -0.62], th: 0.2 });
        q.cap(1.24, 0.16, EQ, { at: [k * 2.44, 2.48, -0.05], rot: [0, 0, k * -0.62], th: 0.14 });
        q.hose([[k * 2.45, 2.35, 0], [k * 3.2, 1.8, -0.25], [k * 3.35, 1.1, 0.05], [k * 3.15, 1, 0.6]], 0.36, PETROL, { rings: 9 });
        q.lathe([[0, 0], [0.46, 0], [0.46, 0.3], [0, 0.3]], BRASS, { at: [k * 3.15, 1, 0.45], rot: FWD, n: 12 });
      });
      // Carbonera a la espalda.
      s.box(2.4, 1.7, 1.1, PETROL, { at: [0, 1.7, -2.25], tx: 1.18, tz: 1.3, k: 0.16 }).box(2.95, 0.2, 1.55, BRASS, { at: [0, 2.55, -2.25], k: 0.05 });
      for (let i = 0; i < 9; i++) s.ball(0.36, DARK, { at: [(i % 5 - 2) * 0.5, 2.72 + (i % 3) * 0.12, -2.45 + (i % 2) * 0.45], detail: 0, flat: true });
      s.tube([[-0.55, 4.0, -3.0], [0.55, 1.1, -2.98]], [0.09, 0.09], 0x9a6a42, { n: 7, seg: 2 }).cut(shape.shield(0.42, 1.05), 0.12, STEEL, { at: [0.72, 0.68, -2.98], rot: [0, 0, 0.36] }).tube([[-0.85, 4.0, -3.0], [-0.3, 4.12, -3.0]], [0.09, 0.09], 0x9a6a42, { n: 7, seg: 2 });
      s.tube([[1.5, 3.1, -0.9], [2, 3.5, -0.8], [2.3, 3.9, -0.6]], [0.24, 0.3], IRON);
    },
    bits: [
      // Galera ladeada.
      { at: [-0.12, 3.75, -0.1], rot: [-0.06, 0, 0.13], build(s) {
        s.lathe([[0, 0], [1.42, 0], [1.5, 0.12], [1.42, 0.24], [0, 0.24]], IRON, { n: 22 });
        s.lathe([[0.86, 0.2], [0.8, 1.2], [0.98, 2.1], [1.12, 2.3], [1.12, 2.5], [0.84, 2.5], [0.76, 2]], IRON, { n: 18, metal: 0.6 });
        s.lathe([[0.86, 0], [0.92, 0], [0.9, 0.38], [0.82, 0.38]], EQ, { at: [0, 0.3, 0], n: 18 });
        s.cyl(0.8, 0.8, 0.06, EMBER, { at: [0, 2.28, 0], n: 16, glow: 1.1 });
        s.cut(shape.gear(0.34, 9), 0.14, BRASS, { at: [0, 0.52, 0.94] });
      }, move(n, a) { n.position.y = 3.75 + abs(sin(a.t * 3.2)) * 0.03 + a.fire * 0.12 + a.air * 0.35; n.rotation.z = 0.13 + wave(a.t, 1.6, 0.015) - a.turn * 0.02; } },
      // Ojos: uno bien abierto, el otro entrecerrado.
      { at: [0, 2.92, 1.86], build(s) { s.pair((q, k) => q.ball(0.25, 0xffe9b0, { at: [k * 0.76, 0, -abs(k) * 0.03], glow: 1.7, scale: [1, 1, 0.55] }).ball(0.1, DARK, { at: [k * 0.72, -0.02, 0.12], scale: [1, 1, 0.6] })); }, move(n, a) { n.scale.y = a.blink; n.position.x = a.look * 0.14; n.position.y = 2.92 + a.nod * -0.2; } },
      // Cejas: suben cuando dispara.
      { at: [0, 3.24, 1.8], build(s) { s.pair((q, k) => q.box(0.98, 0.3, 0.44, CREAM, { at: [k * 0.74, k * 0.05, 0], rot: [0.2, k * 0.32, k * 0.3], k: 0.1 })); }, move(n, a) { n.position.y = 3.22 + a.fire * 0.16 + max(0, wave(a.t, 0.9, 1) - 0.8) * 0.5; } },
    ],
    pelvis(s) { s.lathe([[0, -0.55], [0.95, -0.5], [1.5, 0.1], [0, 0.3]], IRON, { n: 14 }); s.cyl(0.55, 0.55, 3, BRASS, { at: [0, -0.1, 0], rot: SIDE }); },
    thigh(s, L) { s.lathe([[0, -L], [0.5, -L], [0.74, -L * 0.4], [0.62, 0.15], [0, 0.3]], COPPER, { n: 12, k: 0.07 }); s.lathe([[0.62, 0], [0.8, 0], [0.8, 0.18], [0.62, 0.18]], BRASS, { at: [0, -L * 0.62, 0], n: 12 }); },
    shin(s, L) { s.ball(0.5, IRON).cap(0.6, 0.4, BRASS, { rot: [1.25, 0, 0], th: 0.14 }); s.lathe([[0, -L], [0.8, -L], [0.84, -L * 0.85], [0.6, -L * 0.35], [0.5, 0], [0, 0]], CREAM, { n: 12, k: 0.07 }); for (const y of [0.45, 0.65, 0.85]) s.ball(0.075, BRASS, { at: [0, -L * y, 0.62 + y * 0.18], detail: 1 }); },
    foot(s) { s.lathe([[0, 0], [0.86, 0], [0.92, 0.28], [0.62, 0.66], [0, 0.78]], PETROL, { at: [0, -0.3, 0.35], n: 14, k: 0.08, scale: [0.95, 1, 1.45] }); s.lathe([[0, 0], [0.98, 0], [0.98, 0.16], [0, 0.16]], IRON, { at: [0, -0.42, 0.35], n: 14, scale: [0.95, 1, 1.45] }); },
    smoke: [[-0.35, 6.4, -0.2], [2.0, 2.7, 1.85], [-2.0, 2.7, 1.85]],
  },

  /* Un colibrí de joyería que no sabe quedarse quieto: ojos enormes y alas que zumban. */
  colibri: {
    legs: 'ave', hip: 2.3, spread: 0.52, ankle: 0.16, roll: 0.015, hands: [1.22, 0.5, 0.55],
    body(s) {
      s.ball(0.95, TEAL, { at: [0, 0.85, -0.05], scale: [0.86, 1, 1.25], rot: [0.5, 0, 0], to: 0x35d6a4, metal: 0.45 });
      // Gorguera de escamas, de magenta a naranja.
      for (let r = 0; r < 4; r++) for (let i = -2; i <= 2; i++) {
        if (r === 3 && abs(i) > 1) continue;
        const a = (i + (r % 2) * 0.5) * 0.36;
        s.ball(0.27, [0xff7a3a, 0xff4f62, MAGENTA, 0xa8288f][r], { at: [sin(a) * 0.74, 1.5 - r * 0.27, 0.36 + cos(a) * (0.42 + sin(r * 0.9) * 0.18)], scale: [0.9, 1.1, 0.4], rot: [-0.35 + r * 0.12, a, 0], metal: 0.5, detail: 2 });
      }
      s.pair((q, k) => {
        q.ball(0.34, BRASS, { at: [k * 0.72, 1.35, -0.2] });
        q.arm([k * 0.72, 0.85, 0.05], [k * 1.15, 0.42, -0.25], [k * 1.16, 0.48, 0.3], 0.15, TEAL);
        q.lathe([[0.1, 0], [0.24, 0], [0.18, 0.5], [0.26, 0.7], [0.14, 0.7]], BRASS, { at: [k * 0.36, 0.42, -0.8], rot: [-Q - 0.35, 0, 0], n: 12 });
        q.ball(0.15, 0x7dffd9, { at: [k * 0.36, 0.2, -1.42], glow: 1.4 });
      });
      // Cola en abanico.
      for (let i = -2; i <= 2; i++) s.cut(shape.leaf(0.21, 2.1 - abs(i) * 0.22), 0.07, i === 0 ? EQ : abs(i) === 1 ? TEAL : MAGENTA, { at: [i * 0.13, 0.5, -0.8], rot: [-2.15, 0, i * 0.2], sway: (p) => max(0, p.y) * 0.12, metal: 0.4 });
    },
    bits: [
      { at: [0, 2.05, 0.35], build(s) {
        s.ball(0.66, TEAL, { scale: [1, 0.94, 1.06], to: 0x35d6a4, metal: 0.45 });
        s.slab((u, v) => { const a = (u - 0.5) * 3.4, b = 0.95 + v * 0.75; return [sin(b) * sin(a) * 0.7, cos(b) * 0.66, sin(b) * cos(a) * 0.72]; }, IRON, { th: 0.08, nu: 16, nv: 3 });
        // Pico larguísimo, apenas curvo.
        s.tube([[0, -0.12, 0.5], [0, -0.1, 1.2], [0, -0.2, 2.0], [0, -0.42, 2.75]], (t) => 0.2 * (1 - t) ** 0.7 + 0.015, BRASS, { seg: 14, tint: (p) => (p.v > 0.72 ? IRON : BRASS) });
        // Copete.
        for (let i = -1; i <= 1; i++) s.cut(shape.leaf(0.15, 1.15 - abs(i) * 0.22), 0.07, i ? MAGENTA : EQ, { at: [i * 0.17, 0.5, -0.2], rot: [-0.95, 0, i * -0.32], sway: (p) => max(0, p.y) * 0.1 });
        s.pair((q, k) => {
          q.lathe([[0.26, 0], [0.42, 0], [0.4, 0.16], [0.26, 0.16]], BRASS, { at: [k * 0.42, 0.08, 0.36], rot: [Q, 0, k * -0.85], n: 18 });
          q.ball(0.29, 0x0f2b33, { at: [k * 0.47, 0.08, 0.4], scale: [1, 1, 1] });
        });
      }, move(n, a) { n.rotation.y = a.look * 1.3 + (a.t % 3.1 < 0.18 ? 0.22 : 0); n.rotation.x = a.nod + a.walk * 0.12; n.rotation.z = a.look * 0.35; n.position.y = 2.05 + wave(a.t, 5, 0.03); } },
      { on: 0, at: [0, 0.08, 0], build(s) { s.pair((q, k) => q.ball(0.235, 0x5cf0d0, { at: [k * 0.55, 0, 0.47], glow: 0.55 }).ball(0.13, 0x0c2a30, { at: [k * 0.63, -0.02, 0.6] }).ball(0.065, 0xffffff, { at: [k * 0.68, 0.09, 0.69], glow: 1.6, detail: 1 })); }, move: blink },
      ...([1, -1] as const).map((k): Bit => ({ at: [k * 0.74, 1.4, -0.3], build(s) {
        for (let i = 0; i < 6; i++) {
          const a = 0.05 + i * 0.27, long = 2.75 - i * 0.3;
          s.cut(shape.leaf(0.25, long), 0.06, i === 1 ? EQ : [TEAL, TEAL, 0x1fc4a2, 0x3f7fd0, 0x8f4fc0, MAGENTA][i], { at: [0, 0, -i * 0.05], rot: [-0.35 - i * 0.1, 0, -k * (0.65 + a)], metal: 0.45 });
        }
        s.tube([[0, -0.1, 0], [k * 0.7, 0.62, -0.18], [k * 1.35, 1.05, -0.38]], [0.17, 0.07], BRASS);
        s.ball(0.22, IRON);
      }, move(n, a) { const f = a.walk > 0.2 || a.air > 0.2 ? 0.42 : 0.1; n.rotation.z = k * (sin(a.t * 34) * f + 0.08 - a.walk * 0.25); n.rotation.y = k * (0.25 + sin(a.t * 34 + 1) * f * 0.5 + a.walk * 0.4); } })),
    ],
    pelvis(s) { s.ball(0.5, IRON, { at: [0, 0, -0.05], scale: [1.2, 0.8, 1] }); },
    thigh(s, L) { s.ball(0.42, TEAL, { at: [0, -L * 0.28, 0], scale: [0.8, 1.45, 1.05], to: 0x35d6a4, metal: 0.45 }); s.cyl(0.13, 0.1, L * 0.5, BRASS, { at: [0, -L * 0.75, 0], n: 8 }); },
    shin(s, L) { s.ball(0.19, BRASS).tube([[0, 0, 0], [0, -L * 0.5, 0.04], [0, -L, 0]], [0.13, 0.09], BRASS, { seg: 4 }); s.cut(shape.leaf(0.13, 0.62), 0.07, MAGENTA, { at: [0, -0.05, -0.06], rot: [-2.5, 0, 0] }); },
    foot(s) { for (const [a, l] of [[-0.45, 0.62], [0, 0.75], [0.45, 0.62], [Math.PI, 0.5]]) s.tube([[0, 0.02, 0], [sin(a) * l * 0.5, 0.05, cos(a) * l * 0.5], [sin(a) * l, -0.13, cos(a) * l]], [0.11, 0.03], BRASS, { seg: 5, n: 6 }); },
  },

  /* Un fantasma de teatro: media máscara de porcelana, un solo ojo y una luna rota por aureola. */
  espectro: {
    legs: 'ave', hip: 2.85, spread: 0.5, ankle: 0.14, roll: 0.012, hands: [1.28, 0.75, 0.7],
    body(s) {
      s.lathe([[0, -0.1], [0.34, 0], [0.3, 0.5], [0.62, 1.35], [0.5, 1.75], [0, 1.9]], IRON, { n: 12 });
      for (let i = 0; i < 4; i++) s.pair((q, k) => q.tube([[0, 0.62 + i * 0.25, 0.46 + i * 0.05], [k * 0.36, 0.66 + i * 0.26, 0.42 + i * 0.05], [k * (0.44 + i * 0.05), 0.76 + i * 0.27, 0.05]], [0.06, 0.03], BONE, { n: 5, seg: 6 }));
      s.ball(0.2, VIOLET, { at: [0, 1.12, 0.36], glow: 1.6 });
      // Capa en jirones; la franja del equipo corre cerca del borde.
      s.slab(cape(4.5, 0.62, 1.62, 1.95, 3.15, 0.95, 7), NIGHT, { th: 0.07, nu: 42, nv: 9, sway: (p) => hem(p) * 0.85, tint: (p) => (p.v > 0.68 && p.v < 0.78 ? EQ : p.v > 0.78 ? 0x6d4fb0 : p.side < 0 ? 0x1c1838 : NIGHT) });
      s.pair((q, k) => q.tube([[k * 0.62, 0.55, -1.02], [k * 0.32, 0.82, -1.17], [0, 0.92, -1.2]], [0.02, 0.055], VIOLET, { n: 5, seg: 8, glow: 0.9 }).tube([[k * 0.62, 0.55, -1.02], [k * 0.32, 0.3, -1.25], [0, 0.22, -1.32]], [0.02, 0.055], VIOLET, { n: 5, seg: 8, glow: 0.9 }));
      s.ball(0.17, VIOLET, { at: [0, 0.56, -1.24], glow: 1.4, scale: [1, 1.3, 0.5] });
      // Esclavina: cuello alto que enmarca la cabeza.
      s.slab((u, v) => { const a = Math.PI + (u - 0.5) * 4.9, r = 0.5 + v * 0.72; return [sin(a) * r, 1.95 - v * 0.62 + (abs(((u * 9) % 1) - 0.5) - 0.25) * 0.3 * v, cos(a) * r]; }, 0x4b3f8c, { th: 0.08, nu: 36, nv: 3, sway: (p) => p.v * 0.12 });
      s.pair((q, k) => q.arm([k * 0.75, 1.5, 0], [k * 1.3, 0.85, -0.2], [k * 1.25, 0.75, 0.45], 0.15, IRON, NIGHT));
      s.lathe([[0.1, 0], [0.2, 0], [0.2, 0.12], [0.1, 0.12]], BRASS, { at: [0, 1.75, 0.6], rot: FWD, n: 12 });
    },
    bits: [
      { at: [0, 2.05, 0.05], build(s) {
        // Capucha en pico, caída hacia atrás.
        s.slab((u, v) => {
          const a = Math.PI + (u - 0.5) * 4.35, b = v * 0.97, r = 0.78 * cos(b * Q) ** 0.62;
          return [sin(a) * r, -0.1 + b * 1.75, cos(a) * r * 1.12 - b ** 2.6 * 0.85 + 0.12];
        }, NIGHT, { th: 0.1, nu: 26, nv: 9, tint: (p) => (p.side < 0 ? 0x14112a : p.u < 0.04 || p.u > 0.96 ? BRASS : NIGHT) });
        s.ball(0.55, 0x14112a, { at: [0, 0.42, 0.05], scale: [1, 1.1, 0.8] });
        // Máscara partida: media cara de porcelana con vetas de oro.
        s.slab((u, v) => { const a = -0.95 + u * 1.25, b = 0.42 + v * 2.25; return [sin(a) * sin(b) * 0.6, 0.42 + cos(b) * 0.72, 0.1 + cos(a) * sin(b) * 0.6]; }, PORCELAIN, { th: 0.08, nu: 12, nv: 10, metal: 0.15 });
        s.tube([[0.2, 1.05, 0.44], [0.12, 0.8, 0.66], [0.22, 0.55, 0.7], [0.13, 0.25, 0.7], [0.19, -0.1, 0.5]], [0.045, 0.03], BRASS, { n: 5, seg: 14 });
        s.tube([[-0.02, 0.86, 0.66], [-0.16, 0.98, 0.56], [-0.2, 1.06, 0.46]], [0.03, 0.012], BRASS, { n: 5, seg: 6 });
        s.tube([[-0.36, 0.12, 0.55], [-0.2, 0.02, 0.63], [-0.02, 0.06, 0.65]], (t) => 0.018 + sin(t * Math.PI) * 0.026, 0x33204f, { n: 5, seg: 8 });
      }, move(n, a) { n.rotation.y = a.look * 1.2; n.rotation.z = a.look * 0.5 + wave(a.t, 0.8, 0.04); n.rotation.x = a.nod + 0.06; } },
      { on: 0, at: [-0.22, 0.5, 0.63], rot: [0, -0.28, 0], build(s) { s.ball(0.17, DARK, { scale: [1.15, 1.2, 0.5] }).ball(0.12, VIOLET, { at: [0, 0, 0.06], glow: 2.4 }).box(0.03, 0.34, 0.04, VIOLET, { at: [0, -0.32, 0.05], glow: 1.3, k: 0.01 }); }, move: blink },
      { on: 0, at: [0.34, 0.52, 0.46], build(s) { s.box(0.26, 0.05, 0.05, VIOLET, { rot: [0, 0.5, 0.25], glow: 2, k: 0.01 }); } },
      // Aureola: una luna partida que gira sola.
      { at: [0, 2.75, -0.62], build(s) {
        s.ring(1.18, 0.065, BRASS, { n: 40, arc: 5 });
        s.ring(1.0, 0.035, VIOLET, { n: 34, arc: 4.4, rot: [0, 0, 0.3], glow: 1.5 });
        for (let i = 0; i < 6; i++) { const a = 0.25 + i * 0.9; s.cone(0.075, i % 2 ? 0.28 : 0.46, BRASS, { at: [cos(a) * 1.32, sin(a) * 1.32, 0], rot: [0, 0, a - Q], n: 5 }); }
      }, move(n, a) { n.rotation.z += a.dt * (0.35 + a.speed * 0.05 + a.fire * 3); n.position.y = 2.75 + wave(a.t, 1.3, 0.07); } },
    ],
    thigh(s, L) { s.tube([[0, 0.05, 0], [0, -L * 0.5, 0.06], [0, -L, 0]], (t) => 0.15 + sin(t * 2.4) * 0.13, NIGHT, { seg: 8 }); },
    shin(s, L) { s.ball(0.19, BRASS).tube([[0, 0, 0], [0, -L * 0.45, 0.08], [0, -L, 0]], [0.17, 0.07], IRON, { seg: 6 }); s.cut(shape.leaf(0.15, L * 0.7), 0.09, PORCELAIN, { at: [0, -L * 0.72, 0.16], rot: [-0.05, 0, 0] }); },
    foot(s) { s.tube([[0, 0.06, -0.25], [0, 0.03, 0.15], [0, -0.09, 0.85]], [0.15, 0.03], IRON, { seg: 6 }); s.pair((q, k) => q.tube([[0, 0.02, 0.1], [k * 0.2, 0.02, 0.35], [k * 0.26, -0.1, 0.62]], [0.09, 0.02], BONE, { seg: 5, n: 6 })); },
  },

  /* Un grillo aviador: gorro de cuero, bufanda al viento, ojos como faroles y patas que son todo resorte. */
  grillo: {
    legs: 'ave', hip: 2.1, spread: 0.92, stance: 1.05, reach: 1.75, ankle: 0.16, roll: 0.02, hands: [1.28, 0.35, 0.95],
    body(s) {
      s.ball(0.92, LIME, { at: [0, 0.7, 0.1], scale: [0.98, 0.92, 1.1], metal: 0.25 });
      // Abdomen de anillos que se afina hacia atrás.
      for (let i = 0; i < 6; i++) { const r = 0.84 - i * 0.105; s.lathe([[0, -0.24], [r * 0.9, -0.24], [r, 0.05], [r * 0.82, 0.24], [0, 0.24]], i === 2 ? EQ : i % 2 ? 0xe9c94a : LIME, { at: [0, 0.72 - i * i * 0.008, -0.5 - i * 0.37], rot: [-Q, 0, 0], n: 16, metal: 0.25 }); }
      s.pair((q, k) => q.tube([[k * 0.12, 0.6, -2.5], [k * 0.3, 0.75, -3], [k * 0.45, 1.05, -3.35]], [0.06, 0.015], BRASS, { n: 5 }));
      s.lathe([[0.5, -0.12], [0.74, -0.12], [0.78, 0.1], [0.5, 0.14]], LEATHER, { at: [0, 1.12, 0.72], rot: [0.95, 0, 0], n: 16 });
      // Bufanda.
      s.ring(0.52, 0.19, EQ, { at: [0, 1.28, 0.78], rot: [Q + 0.6, 0, 0], n: 18 });
      s.pair((q, k) => q.slab((u, v) => [k * 0.3 + (u - 0.5) * 0.42 + k * v * 0.42, 1.36 - v * 0.55 + sin(v * 6 + k) * 0.08, 0.35 - v * (k > 0 ? 2.1 : 1.6)], EQ, { th: 0.05, nu: 2, nv: 9, sway: (p) => p.v * 0.75, tint: (p) => (p.v > 0.8 && p.v < 0.9 ? CREAM : EQ) }));
      s.pair((q, k) => q.arm([k * 0.8, 0.6, 0.4], [k * 1.22, 0.1, 0.25], [k * 1.24, 0.32, 0.75], 0.15, LIME, MOSS));
    },
    bits: [
      { at: [0, 1.62, 1.12], build(s) {
        s.ball(0.72, LIME, { scale: [1.05, 0.92, 0.88], metal: 0.25 });
        // Gorro de cuero con antiparras en la frente.
        s.slab((u, v) => { const a = u * TAU, b = 0.03 + v * 1.12; return [sin(b) * sin(a) * 0.82, cos(b) * 0.74 + 0.03, sin(b) * cos(a) * 0.7 - 0.05]; }, LEATHER, { th: 0.09, nu: 22, nv: 5, loop: true });
        s.box(1.1, 0.13, 0.16, IRON, { at: [0, 0.52, 0.42], rot: [-0.5, 0, 0], k: 0.04 });
        s.pair((q, k) => {
          q.lathe([[0.1, 0], [0.24, 0], [0.24, 0.12], [0.12, 0.12]], BRASS, { at: [k * 0.27, 0.57, 0.46], rot: [Q - 0.55, 0, 0], n: 14 }).cyl(0.15, 0.15, 0.06, 0x9fe6ff, { at: [k * 0.27, 0.6, 0.52], rot: [Q - 0.55, 0, 0], n: 12, glow: 0.5 });
          q.ball(0.44, 0x3a1420, { at: [k * 0.56, 0.02, 0.34], scale: [0.86, 1.05, 0.9] });
          // Mandíbulas y sonrisa.
          q.tube([[k * 0.34, -0.42, 0.5], [k * 0.3, -0.62, 0.72], [k * 0.08, -0.66, 0.82]], [0.12, 0.035], BRASS, { n: 7 });
          // Antenas larguísimas.
          q.tube([[k * 0.24, 0.62, 0.3], [k * 0.45, 1.35, 0.62], [k * 0.95, 2.1, 0.35], [k * 1.4, 2.35, -0.6]], [0.055, 0.025], MOSS, { n: 6, seg: 16, sway: (p) => p.v ** 2 * 0.55 });
          q.ball(0.13, CORAL, { at: [k * 1.4, 2.35, -0.6], glow: 1.4, sway: () => 0.55, detail: 1 });
        });
        s.tube([[-0.28, -0.3, 0.58], [0, -0.4, 0.66], [0.28, -0.3, 0.58]], [0.03, 0.03], MOSS, { n: 5, seg: 8 });
      }, move(n, a) { n.rotation.y = a.look * 1.1; n.rotation.x = a.nod - a.walk * 0.05; n.rotation.z = a.look * -0.4 + wave(a.t, 2.2, 0.03); } },
      { on: 0, at: [0, 0.02, 0], build(s) { s.pair((q, k) => q.ball(0.36, CORAL, { at: [k * 0.61, 0, 0.44], glow: 0.4, scale: [0.85, 1.05, 0.9] }).ball(0.12, 0xfff2d8, { at: [k * 0.68, 0.17, 0.72], glow: 1.1, detail: 1 }).ball(0.06, 0xfff2d8, { at: [k * 0.8, -0.1, 0.66], glow: 1, detail: 1 })); }, move: blink },
      // Élitros: se abren en el salto.
      ...([1, -1] as const).map((k): Bit => ({ at: [k * 0.3, 1.45, -0.2], build(s) {
        s.slab((u, v) => { const w = sin(min(1, v * 1.25 + 0.12) * Math.PI * 0.62) * (1 - v ** 5); return [k * (u * 0.78 * w), 0.05 - u * u * 0.55 * w - v * 0.42, 0.25 - v * 2.75]; }, MOSS, { th: 0.09, nu: 6, nv: 12, metal: 0.4, tint: (p) => (p.u < 0.2 ? BRASS : p.v > 0.42 && p.v < 0.5 ? BRASS : MOSS) });
      }, move(n, a) { n.rotation.y = k * -(0.06 + a.air * 0.85); n.rotation.x = a.air * 0.5 + (a.still > 2 && a.t % 5 < 1 ? abs(sin(a.t * 24)) * 0.09 : 0); n.rotation.z = k * a.air * 0.5; } })),
    ],
    pelvis(s) { s.cyl(0.34, 0.34, 1.9, BRASS, { at: [0, -0.05, 0], rot: SIDE, n: 12 }); },
    // Muslo de saltamontes: enorme y rayado.
    thigh(s, L, k) {
      s.tube([[0, 0.1, 0], [0, -L * 0.3, 0.12], [0, -L * 0.7, 0.05], [0, -L, 0]], (t) => 0.17 + 0.36 * sin(min(1, t * 1.7 + 0.18) * Math.PI) ** 1 * (t < 0.6 ? 1 : 0.8), LIME, { seg: 18, n: 12, sq: [0.72, 1.12], up: [0, 0, 1], tint: (p) => (p.v > 0.12 && p.v < 0.62 && (p.v * 11) % 1 < 0.34 ? MOSS : LIME), metal: 0.25 });
      s.ball(0.22, BRASS, { at: [k * 0.3, -L * 0.3, 0.1], scale: [0.6, 1, 1] });
    },
    shin(s, L) {
      s.ball(0.24, BRASS);
      s.tube([[0, 0, 0], [0, -L * 0.5, -0.05], [0, -L, 0]], [0.12, 0.09], IRON, { seg: 5 });
      // Resorte.
      s.tube(Array.from({ length: 29 }, (_, i): V3 => [cos(i * 0.785 * 2) * 0.2, -0.2 - (i / 28) * L * 0.62, sin(i * 0.785 * 2) * 0.2]), [0.045, 0.045], BRASS, { seg: 84, n: 5 });
      for (let i = 0; i < 3; i++) s.cone(0.05, 0.26, BONE, { at: [0, -L * (0.72 + i * 0.09), -0.16], rot: [-1.9, 0, 0], n: 5 });
    },
    foot(s) { s.tube([[0, 0.05, -0.3], [0, 0.02, 0.2], [0, -0.09, 0.95]], [0.15, 0.06], MOSS, { seg: 6 }); s.pair((q, k) => q.tube([[0, 0, 0.1], [k * 0.22, 0.02, 0.5], [k * 0.34, -0.1, 0.8]], [0.1, 0.03], BRASS, { seg: 5, n: 6 })); },
  },

  /* El duelista: cintura fina, penacho enorme, media capa y una hombrera como un sol. */
  estoque: {
    legs: 'humano', hip: 3.15, spread: 0.62, stance: 1.25, ankle: 0.2, roll: 0.02, hands: [1.95, 0.95, 0.65], top: [1.25, 3.05, -0.75],
    body(s) {
      s.lathe([[0, -0.1], [0.55, 0], [0.46, 0.45], [0.75, 1.2], [1.12, 1.95], [0.95, 2.35], [0.4, 2.55], [0, 2.6]], CRIMSON, { n: 18, scale: [1, 1, 0.78], metal: 0.3 });
      // Peto de marfil con quilla y el sol grabado.
      s.slab((u, v) => { const a = (u - 0.5) * 1.75, w = 0.5 + 0.62 * sin((0.25 + v * 0.8) * 1.7); return [sin(a) * w * 1.02, 0.42 + v * 1.85, cos(a) * w * 0.82 + 0.1 + (1 - abs(u - 0.5) * 2) * 0.16]; }, PEARL, { th: 0.12, nu: 20, nv: 10, tint: (p) => (p.u < 0.08 || p.u > 0.92 || p.v > 0.9 || p.v < 0.1 ? BRASS : abs(p.u - 0.5) > 0.27 ? CRIMSON : PEARL) });
      s.cut(shape.star(12, 0.44, 0.26), 0.12, BRASS, { at: [0, 1.72, 1.13], rot: [-0.05, 0, 0] }).ball(0.17, 0xffd06a, { at: [0, 1.72, 1.2], glow: 1.7 });
      s.lathe([[0.42, 0], [0.7, 0.05], [0.58, 0.42], [0.42, 0.42]], BRASS, { at: [0, 2.28, 0.02], n: 16 });
      // Faja y faldones.
      s.lathe([[0.45, 0], [0.6, 0], [0.6, 0.34], [0.45, 0.34]], EQ, { at: [0, 0.12, 0], n: 16, scale: [1, 1, 0.85] });
      for (let i = 0; i < 7; i++) { const a = -2 + i * 0.667; s.cut(shape.leaf(0.36, 1.12), 0.1, i % 2 ? PEARL : CRIMSON, { at: [sin(a) * 0.52, 0.2, cos(a) * 0.44], rot: [Math.PI - 0.38, a, 0], metal: 0.25 }); }
      // Estoque a la cadera.
      s.tube([[0.72, 0.5, 0.42], [1.0, -0.35, -0.7], [1.3, -1.35, -2.1]], [0.07, 0.02], STEEL, { n: 6, seg: 8 });
      s.ring(0.24, 0.045, BRASS, { at: [0.72, 0.5, 0.42], rot: [0.6, 0.4, 0], n: 16 }).tube([[0.72, 0.5, 0.42], [0.62, 0.78, 0.78]], [0.07, 0.09], LEATHER, { n: 6, seg: 2 }).ball(0.12, BRASS, { at: [0.6, 0.83, 0.85] });
      s.arm([1.12, 2.0, 0], [1.72, 1.25, -0.25], [1.9, 0.98, 0.4], 0.21, PEARL);
      s.arm([-1.15, 2.0, 0], [-1.75, 1.25, -0.25], [-1.92, 0.98, 0.4], 0.21, PEARL);
      s.cap(0.6, 0.46, CRIMSON, { at: [1.22, 2.02, 0], rot: [0, 0, -0.5], th: 0.12, metal: 0.3 });
      s.tube([[0.75, 2.1, -0.4], [1.0, 2.5, -0.75], [1.25, 2.95, -0.75]], [0.16, 0.2], IRON);
      // La hombrera grande: tres láminas, con rayos de oro.
      for (let i = 0; i < 3; i++) s.cap(1.22 - i * 0.14, 0.4, i === 1 ? PEARL : CRIMSON, { at: [-1.35 - i * 0.12, 2.12 - i * 0.24, 0], rot: [0, 0, 0.62 + i * 0.2], th: 0.13, metal: 0.3 });
      for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; s.cone(0.1, 0.55, BRASS, { at: [-1.75 + cos(a) * 0.5 * 0.8, 3.02 + cos(a) * 0.5 * 0.58, sin(a) * 0.5], rot: [sin(a) * 1.5, 0, 0.62 - cos(a) * 1.5], n: 5 }); }
      s.ball(0.26, BRASS, { at: [-1.98, 3.08, 0] });
      // Media capa: cae sólo del lado de la hombrera.
      s.slab((u, v) => { const a = Math.PI * 0.86 + u * 1.75, r = 1.18 + v * 0.5 + sin(u * 16) * 0.07 * v; return [sin(a) * r - 0.12, 2.55 - v * (3.3 - u * 0.5), cos(a) * r * 0.85]; }, CRIMSON, { th: 0.07, nu: 24, nv: 9, sway: (p) => hem(p) * 0.95, tint: (p) => (p.v > 0.9 ? BRASS : p.v > 0.74 && p.v < 0.84 ? EQ : p.side > 0 ? 0xe8b04a : CRIMSON) });
    },
    bits: [
      { at: [0, 2.95, 0.05], build(s) {
        s.ball(0.56, PEARL, { at: [0, 0.32, -0.05], scale: [0.92, 1.12, 1.08], metal: 0.25 });
        // Visera en pico con una sola ranura.
        s.slab((u, v) => { const a = (u - 0.5) * 2.7, w = 0.6 - abs(v - 0.55) * 0.18; return [sin(a) * w, -0.12 + v * 0.78, cos(a) * w * 0.9 + (1 - abs(u - 0.5) * 2) ** 1.4 * (0.86 - v * 0.62)]; }, CRIMSON, { th: 0.1, nu: 14, nv: 6, metal: 0.35, tint: (p) => (abs(p.u - 0.5) < 0.04 ? BRASS : CRIMSON) });
        // Respiraderos.
        s.pair((q, k) => { for (let i = 0; i < 3; i++) q.box(0.05, 0.22, 0.12, DARK, { at: [k * (0.2 + i * 0.12), 0.1, 0.92 - i * 0.16], rot: [0, k * 0.75, 0], k: 0.01 }); });
        s.slab((u, v) => { const a = (u - 0.5) * 2.75; return [sin(a) * 0.63, 0.68 + v * 0.13, cos(a) * 0.58 + (1 - abs(u - 0.5) * 2) ** 1.5 * 0.2]; }, BRASS, { th: 0.12, nu: 14, nv: 1 });
        s.pair((q, k) => q.cut(shape.star(8, 0.24, 0.15), 0.14, BRASS, { at: [k * 0.56, 0.36, -0.05], rot: [0, Q, 0] }));
        s.lathe([[0.1, 0], [0.18, 0], [0.12, 0.22], [0, 0.26]], BRASS, { at: [0, 0.92, -0.05], n: 10 });
        // Penacho: sube, se dobla y cae por la espalda.
        for (const [r, c, x, y] of [[0.5, CRIMSON, 0, 0], [0.36, PEARL, 0.2, -0.16], [0.36, EQ, -0.2, -0.16], [0.3, PEARL, 0, -0.36]] as const)
          s.tube([[x * 0.3, 0.95, 0.1], [x, 1.55 + y, -0.12], [x * 1.3, 1.72 + y, -0.95], [x * 1.4, 1.1 + y, -1.75], [x * 1.2, 0.05 + y, -2.15], [x, -0.75 + y, -2.0]], (t) => r * sin(min(1, t * 0.86 + 0.14) * Math.PI) ** 0.6 * (1 - t * 0.35) + 0.02, c, { seg: 26, n: 10, sq: [0.72, 1], up: [0, 0, 1], sway: (p) => p.v ** 1.5 * 0.5, metal: 0 });
      }, move: gaze(1, 0.8) },
      { on: 0, at: [0, 0.44, 0.79], build(s) { s.pair((q, k) => q.box(0.52, 0.2, 0.1, DARK, { at: [k * 0.23, 0.02, -0.06], rot: [0, k * 0.72, k * 0.16], k: 0.03 }).box(0.46, 0.1, 0.12, 0xffd06a, { at: [k * 0.235, 0.02, -0.04], rot: [0, k * 0.72, k * 0.16], glow: 1.9, k: 0.02 })); }, move: blink },
    ],
    pelvis(s) { s.ball(0.55, IRON, { at: [0, -0.05, 0], scale: [1.25, 0.8, 0.9] }); },
    thigh(s, L, k) { s.tube([[0, 0.05, 0], [0, -L * 0.45, 0.05], [0, -L, 0]], (t) => 0.2 + 0.17 * sin(t * 2.6 + 0.3), IRON, { seg: 8, n: 10 }); s.slab((u, v) => { const a = k * 0.35 + (u - 0.5) * 2.6, r = 0.4 - v * 0.08; return [sin(a) * r, 0.02 - v * L * 0.72, cos(a) * r + 0.03]; }, CRIMSON, { th: 0.09, nu: 8, nv: 3, metal: 0.3 }); },
    shin(s, L) {
      s.ball(0.25, IRON).cap(0.33, 0.45, BRASS, { rot: [1.35, 0, 0], th: 0.09 }).cone(0.12, 0.42, BRASS, { at: [0, 0.1, 0.42], rot: [1.0, 0, 0], n: 6 });
      s.tube([[0, -0.1, 0], [0, -L * 0.4, -0.05], [0, -L, 0]], (t) => 0.2 + 0.1 * sin(t * 3) - t * 0.06, PEARL, { seg: 9, n: 10 });
      s.slab((u, v) => { const a = (u - 0.5) * 1.7, r = 0.3 - v * 0.07; return [sin(a) * r, -0.22 - v * L * 0.68, cos(a) * r + 0.05]; }, CRIMSON, { th: 0.08, nu: 6, nv: 3, metal: 0.3 });
    },
    foot(s) { s.tube([[0, 0.12, -0.28], [0, 0.08, 0.1], [0, -0.05, 0.6], [0, -0.1, 1.15]], [0.23, 0.03], CRIMSON, { seg: 9, n: 9, up: [0, 1, 0], sq: [1, 0.8], metal: 0.3 }); s.cyl(0.08, 0.05, 0.28, BRASS, { at: [0, -0.06, -0.3], n: 7 }); },
  },

  /* Un almirante astrónomo: la cabeza es un solo ojo gigante, y los planetas le giran alrededor. */
  vigia: {
    legs: 'humano', hip: 3.75, spread: 0.55, stance: 1.2, ankle: 0.2, roll: 0.018, hands: [1.7, 0.75, 0.55], top: [1.62, 2.25, -0.85],
    body(s) {
      s.lathe([[0, -0.1], [0.5, 0], [0.48, 0.5], [0.85, 1.3], [0.92, 1.7], [0.5, 2.05], [0, 2.1]], NAVY, { n: 16, scale: [1, 1, 0.8] });
      // Pechera clara con doble fila de botones.
      s.slab((u, v) => { const a = (u - 0.5) * 1.1, w = 0.52 + v * 0.42; return [sin(a) * w * 1.1, 0.3 + v * 1.35, cos(a) * w * 0.8 + 0.06]; }, PEARL, { th: 0.09, nu: 6, nv: 5 });
      for (let i = 0; i < 4; i++) s.pair((q, k) => q.ball(0.085, GOLD, { at: [k * (0.17 + i * 0.045), 0.48 + i * 0.32, 0.5 + i * 0.105], metal: 1, detail: 1 }));
      s.lathe([[0.42, 0], [0.56, 0], [0.56, 0.24], [0.42, 0.24]], EQ, { at: [0, 0, 0], n: 14, scale: [1, 1, 0.85] });
      // Levita: dos faldones largos, forrados de amarillo.
      s.pair((q, k) => q.slab((u, v) => { const a = k * (0.5 + u * 2.5), r = 0.55 + v * 0.62; return [sin(a) * r, 0.28 - v * (2.05 + u * 0.65), cos(a) * r * 0.9]; }, NAVY, { th: 0.07, nu: 12, nv: 7, sway: (p) => hem(p) * 0.6, tint: (p) => (p.v > 0.93 || p.u < 0.08 ? GOLD : p.side === -k ? NAVY : 0xd9a53a) }));
      // Cuello alto.
      s.slab((u, v) => { const a = Math.PI + (u - 0.5) * 4.6, r = 0.42 + v * 0.24; return [sin(a) * r, 1.95 + v * 0.5, cos(a) * r]; }, NAVY, { th: 0.08, nu: 18, nv: 2, tint: (p) => (p.v > 0.5 ? GOLD : NAVY) });
      s.pair((q, k) => {
        // Charreteras con flecos.
        q.cap(0.62, 0.36, GOLD, { at: [k * 1.02, 1.62, 0], rot: [0, 0, k * -0.35], scale: [1, 0.7, 1], th: 0.11, metal: 1 });
        for (let i = 0; i < 9; i++) { const a = -1.6 + i * 0.4; q.cyl(0.05, 0.065, 0.42, GOLD, { at: [k * (1.12 + cos(a) * 0.46), 1.4 - cos(a) * 0.12, sin(a) * 0.52], n: 6, metal: 0.8 }); }
        q.arm([k * 1.02, 1.55, 0], [k * 1.55, 0.95, -0.22], [k * 1.66, 0.78, 0.32], 0.17, NAVY);
        q.lathe([[0.2, 0], [0.32, 0], [0.32, 0.18], [0.2, 0.18]], GOLD, { at: [k * 1.65, 0.8, 0.12], rot: FWD, n: 12, metal: 1 });
      });
      s.tube([[0.6, 1.55, -0.45], [1.2, 1.75, -0.95], [1.62, 2.15, -0.85]], [0.15, 0.19], IRON);
      s.lathe([[0, -0.12], [0.3, -0.12], [0.22, 0.3], [0, 0.3]], IRON, { at: [0, 2.15, 0], n: 10 });
    },
    bits: [
      { at: [0, 3.1, 0.05], build(s) {
        // Cúpula de observatorio azul noche, salpicada de estrellas.
        s.ball(0.84, 0x1b2a5c, { metal: 0.35 });
        for (let i = 0; i < 16; i++) { const y = 0.85 - i * 0.1, a = i * 2.4 + 2.2, r = Math.sqrt(1 - y * y); if (cos(a) * r < 0.45) s.ball(i % 3 ? 0.035 : 0.06, MOON, { at: [sin(a) * r * 0.85, y * 0.85, cos(a) * r * 0.85], glow: 1.4, detail: 0 }); }
        s.lathe([[0.62, 0], [0.8, 0], [0.8, 0.3], [0.62, 0.36]], GOLD, { at: [0, 0, 0.42], rot: FWD, n: 24, metal: 1 }).lathe([[0, 0], [0.62, 0], [0.62, 0.1], [0, 0.1]], DARK, { at: [0, 0, 0.55], rot: FWD, n: 20 });
        s.slab((u, v) => { const a = u * Math.PI * 1.1 - Math.PI * 0.05; return [cos(a) * 0.86, sin(a) * 0.86, 0.3 + v * 0.75 - abs(u - 0.5) * 0.3]; }, NAVY, { th: 0.1, nu: 16, nv: 2, tint: (p) => (p.v > 0.5 ? GOLD : NAVY) });
      }, move: gaze(1.2, 1.4) },
      // Tubo del ojo: enfoca hacia adelante y hacia atrás.
      { on: 0, at: [0, 0, 0.6], build(s) {
        s.lathe([[0.36, 0], [0.56, 0], [0.56, 0.5], [0.62, 0.56], [0.62, 0.74], [0.44, 0.74], [0.42, 0.5]], GOLD, { rot: FWD, n: 22, metal: 1 });
        s.lathe([[0, 0], [0.44, 0], [0.3, 0.14], [0, 0.2]], 0xffdf80, { at: [0, 0, 0.5], rot: FWD, n: 18, glow: 0.75 });
        s.lathe([[0, 0], [0.22, 0], [0.14, 0.09], [0, 0.11]], 0x182350, { at: [0, 0, 0.64], rot: FWD, n: 14 });
        s.ball(0.07, 0xffffff, { at: [-0.14, 0.15, 0.7], glow: 2.2, detail: 1 });
      }, move(n, a) { n.position.z = 0.55 + wave(a.t, 0.9, 0.09) + a.fire * -0.16 + (a.t % 4.4 < 0.3 ? 0.12 : 0); } },
      // Esfera armilar: cada anillo con su astro.
      { at: [0, 3.1, 0.05], rot: [0.35, 0, 0.3], build(s) {
        s.ring(1.55, 0.055, GOLD, { rot: FWD, n: 48, metal: 1 }).ball(0.22, 0xa9d6ff, { at: [1.55, 0, 0], glow: 0.55 }).ball(0.13, EQ, { at: [-1.55, 0, 0], glow: 0.8 });
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; s.box(0.05, 0.16, 0.05, GOLD, { at: [cos(a) * 1.55, 0, sin(a) * 1.55], metal: 1, k: 0.01 }); }
      }, move(n, a) { n.rotation.y += a.dt * (0.55 + a.fire * 4); } },
      { at: [0, 3.1, 0.05], rot: [-0.45, 0, -0.55], build(s) { s.ring(1.85, 0.045, GOLD, { rot: FWD, n: 52, metal: 1 }).ball(0.3, 0xff8a3a, { at: [0, 0, 1.85], glow: 0.5 }).ring(0.48, 0.04, GOLD, { at: [0, 0, 1.85], rot: [1.2, 0.3, 0], n: 20, metal: 1 }); }, move(n, a) { n.rotation.y -= a.dt * (0.38 + a.fire * 3); } },
    ],
    pelvis(s) { s.ball(0.46, IRON, { at: [0, -0.05, 0], scale: [1.25, 0.8, 0.9] }); },
    thigh(s, L) { s.tube([[0, 0.05, 0], [0, -L * 0.5, 0.04], [0, -L, 0]], [0.27, 0.18], PEARL, { seg: 6, n: 10 }); s.tube([[0.24, -0.1, 0], [0.2, -L * 0.9, 0]], [0.04, 0.04], GOLD, { n: 5, seg: 2 }); },
    shin(s, L) { s.ball(0.23, GOLD, { metal: 1 }); s.lathe([[0, -L], [0.2, -L], [0.23, -L * 0.7], [0.28, -L * 0.25], [0.38, -L * 0.16], [0.36, -0.12], [0, -0.1]], IRON, { n: 12 }); s.lathe([[0.3, 0], [0.42, 0], [0.42, 0.12], [0.3, 0.12]], GOLD, { at: [0, -L * 0.17, 0], n: 12, metal: 1 }); },
    foot(s) { s.tube([[0, 0.12, -0.3], [0, 0.08, 0.3], [0, -0.03, 1.05]], [0.29, 0.17], IRON, { seg: 7, n: 9, up: [0, 1, 0], sq: [1, 0.85] }); s.box(0.44, 0.2, 0.1, GOLD, { at: [0, 0.27, 0.36], rot: [-0.6, 0, 0], metal: 1, k: 0.02 }); s.box(0.34, 0.24, 0.3, IRON, { at: [0, -0.08, -0.24], k: 0.04 }); },
  },

  /* Un tiburón con dos tambores de misiles por puños: muerde primero y pregunta después. */
  tormenta: {
    legs: 'ave', hip: 2.75, spread: 0.95, ankle: 0.24, roll: 0.035, hands: [1.95, 0.05, 0.85], top: [0, 2.75, -0.35],
    body(s) {
      // Fuselaje con panza clara, como un tiburón.
      s.lathe([[0, -1.75], [0.55, -1.7], [1.1, -0.9], [1.32, 0.1], [1.22, 0.9], [0.98, 1.3], [0, 1.4]], STORM, { at: [0, 1, 0], rot: FWD, n: 24, scale: [1.08, 1, 1], tint: (p) => (p.z > 0.42 ? FANG : STORM), metal: 0.3 });
      // Hocico: mandíbula de arriba, con la dentadura completa.
      s.slab((u, v) => { const a = (u - 0.5) * Math.PI, r = 1.24 - v * 0.42; return [sin(a) * r * 1.02, 1.12 + (1 - v) * 0.1 + sin(v * Q) * 0.88 * cos(a * 0.55) ** 0.5, 0.9 + cos(a) * (1.62 - v * 1.5)]; }, STORM, { th: 0.16, nu: 20, nv: 7, metal: 0.3 });
      s.ball(0.98, 0x7a1626, { at: [0, 0.82, 0.95], scale: [1.05, 0.62, 1.15] });
      s.ball(0.45, ORANGE, { at: [0, 0.75, 1.25], glow: 0.9, scale: [1.2, 0.6, 1.2] });
      for (let i = 0; i < 11; i++) { const a = (i / 10 - 0.5) * 2.75; s.cone(0.14, 0.46, FANG, { at: [sin(a) * 1.18, 1.02, 0.9 + cos(a) * 1.5], rot: [Math.PI, a, 0], n: 4, metal: 0 }); }
      s.pair((q, k) => {
        for (let i = 0; i < 3; i++) q.box(0.06, 0.55 - i * 0.07, 0.1, DARK, { at: [k * 1.34, 0.95, -0.15 - i * 0.24], rot: [0.35, 0, 0], k: 0.02 });
        q.ball(0.09, DARK, { at: [k * 0.3, 1.72, 2.02], detail: 1 });
        q.box(0.8, 0.42, 0.55, DARK, { at: [k * 0.66, 1.72, 1.5], rot: [-0.35, k * 0.45, k * 0.42], k: 0.09 });
        q.box(1.12, 0.27, 0.72, ORANGE, { at: [k * 0.68, 1.98, 1.42], rot: [-0.3, k * 0.42, k * 0.46], k: 0.09 });
        // Percha de los tambores.
        q.tube([[k * 0.9, 1.5, -0.5], [k * 1.5, 1.95, -0.5], [k * 1.95, 2.3, -0.4]], [0.36, 0.42], IRON, { n: 10 });
        q.arm([k * 1.25, 0.75, 0.1], [k * 1.85, 0.2, -0.15], [k * 1.93, 0.05, 0.5], 0.23, STORM);
        q.lathe([[0.16, 0], [0.34, 0], [0.28, 0.35], [0.42, 0.65], [0.26, 0.65]], IRON, { at: [k * 0.5, 0.95, -1.4], rot: [-Q, 0, 0], n: 12 }).ball(0.26, ORANGE, { at: [k * 0.5, 0.95, -1.85], glow: 1.3 });
      });
      s.lathe([[0, 0], [0.62, 0], [0.45, 0.45], [0, 0.45]], IRON, { at: [0, 2.15, -0.35], n: 10 });
      // Aleta.
      s.cut([[-0.75, 0], [0.7, 0], [0.12, 0.55], [-0.62, 1.55], [-0.95, 1.65], [-0.72, 0.7]], 0.2, STORM, { at: [0, 1.95, -1.15], rot: [0, -Q, 0], metal: 0.3, tint: (p) => (p.y > 0.75 && p.y < 1.5 ? EQ : STORM) });
    },
    bits: [
      // Mandíbula: mastica cuando dispara y gruñe cuando espera.
      { at: [0, 0.72, 0.55], build(s) {
        s.slab((u, v) => { const a = (u - 0.5) * Math.PI, r = 1.12 - v * 0.55; return [sin(a) * r, 0.05 - sin(v * Q) * 0.58, 0.32 + cos(a) * (1.36 - v * 0.95)]; }, FANG, { th: 0.15, nu: 18, nv: 5, tint: (p) => (p.v < 0.3 ? STORM : FANG) });
        for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.45; s.cone(0.12, 0.38, FANG, { at: [sin(a) * 1.02, 0.16, 0.32 + cos(a) * 1.24], rot: [0, a, 0], n: 4, metal: 0 }); }
      }, move(n, a) { n.rotation.x = 0.16 + a.fire * abs(sin(a.t * 16)) * 0.22 + max(0, sin(a.t * 0.9)) ** 8 * 0.24 + wave(a.t, 1.8, 0.02); } },
      { at: [0, 1.7, 1.55], build(s) { s.pair((q, k) => q.ball(0.21, 0xffc43a, { at: [k * 0.7, 0, 0.17], rot: [0, k * 0.45, k * 0.42], glow: 2, scale: [1.5, 0.72, 0.6] }).ball(0.075, DARK, { at: [k * 0.66, -0.01, 0.31], detail: 1 })); }, move: blink },
      ...([1, -1] as const).map((k): Bit => ({ at: [k * 2.1, 2.7, -0.2], rot: [-0.16, 0, 0], build(s) {
        const drum = (p: Spot) => (p.y > 0.55 && p.y < 0.78 ? EQ : ORANGE);
        s.lathe([[0, -1.2], [0.7, -1.2], [1, -0.85], [1, 0.95], [0.9, 1.08], [0, 1.08]], ORANGE, { rot: FWD, n: 20, tint: drum, metal: 0.3 });
        for (const z of [-0.72, 0.98]) s.lathe([[0.9, 0], [1.1, 0], [1.1, 0.2], [0.9, 0.2]], IRON, { at: [0, 0, z], rot: FWD, n: 20, metal: 0.7 });
        const tubeAt = (x: number, y: number) => s.lathe([[0.18, 0], [0.29, 0], [0.29, 0.12], [0.18, 0.12]], IRON, { at: [x, y, 1.04], rot: FWD, n: 12 }).lathe([[0, 0], [0.19, 0], [0.17, 0.2], [0, 0.52]], x || y ? FANG : 0xff5a2a, { at: [x, y, 1.02], rot: FWD, n: 10, glow: x || y ? 0 : 0.5 });
        for (let i = 0; i < 6; i++) tubeAt(sin((i / 6) * TAU) * 0.6, cos((i / 6) * TAU) * 0.6);
        tubeAt(0, 0);
        for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; s.cut(shape.bolt(0.42), 0.1, 0xffe25a, { at: [sin(a) * 1.02, cos(a) * 1.02, 0.1], rot: onDrum(a), glow: 0.3 }); }
      }, move(n, a) { const step = Math.floor(a.t / 1.9), f = min(1, ((a.t / 1.9) % 1) * 5); n.rotation.z = -k * ((step + f * f * (3 - 2 * f)) * (TAU / 6) + a.fire * 0.3); } })),
    ],
    pelvis(s) { s.box(1.7, 0.7, 1.1, IRON, { at: [0, 0, -0.1], k: 0.16 }); s.cyl(0.42, 0.42, 2.4, BRASS, { at: [0, -0.1, 0], rot: SIDE }); },
    thigh(s, L) { s.lathe([[0, -L], [0.28, -L], [0.58, -L * 0.4], [0.52, 0.1], [0, 0.25]], STORM, { n: 12, scale: [0.85, 1, 1.15], metal: 0.3 }); s.box(0.5, L * 0.4, 0.22, ORANGE, { at: [0, -L * 0.35, 0.6], k: 0.07 }); },
    shin(s, L) { s.cyl(0.34, 0.34, 0.74, BRASS, { rot: SIDE }); s.lathe([[0, -L], [0.28, -L], [0.36, -L * 0.7], [0.26, -0.1], [0, 0]], IRON, { n: 10, metal: 0.6 }); s.slab((u, v) => { const a = (u - 0.5) * 2, r = 0.4; return [sin(a) * r, -0.25 - v * L * 0.62, cos(a) * r]; }, STORM, { th: 0.1, nu: 7, nv: 2, metal: 0.3 }); },
    foot(s) { s.box(0.72, 0.4, 0.9, IRON, { at: [0, 0, 0], tx: 0.7, tz: 0.7, k: 0.09 }); for (const a of [-0.42, 0, 0.42]) s.tube([[0, 0.04, 0.2], [sin(a) * 0.65, 0.06, 0.25 + cos(a) * 0.5], [sin(a) * 1.05, -0.16, 0.25 + cos(a) * 0.95]], [0.2, 0.05], a ? STORM : ORANGE, { seg: 6, n: 7 }); s.tube([[0, 0, -0.2], [0, -0.05, -0.55], [0, -0.18, -0.8]], [0.17, 0.05], IRON, { seg: 4 }); },
  },

  /* El gaucho de los caminos: sombrero ancho, poncho a franjas y un farol que se bambolea. */
  nomada: {
    legs: 'humano', hip: 2.95, spread: 0.72, stance: 1.2, ankle: 0.28, roll: 0.035, hands: [2.12, 0.62, 0.75], top: [2.05, 2.45, -0.95],
    body(s) {
      s.lathe([[0, -0.1], [0.85, 0], [0.95, 0.8], [1.05, 1.8], [0.6, 2.2], [0, 2.3]], LEATHER, { n: 14, scale: [1, 1, 0.85] });
      s.lathe([[0.86, 0], [1, 0], [1, 0.32], [0.86, 0.32]], IRON, { at: [0, -0.02, 0], n: 14, scale: [1, 1, 0.88] });
      for (let i = -3; i <= 3; i++) s.ball(0.13, BRASS, { at: [sin(i * 0.36) * 1.02, 0.14, cos(i * 0.36) * 0.9], scale: [1, 1, 0.5], detail: 1 });
      s.cut(shape.star(8, 0.36, 0.22), 0.16, BRASS, { at: [0, 0.14, 0.94] });
      // Poncho: rombo con puntas adelante y atrás, guarda del equipo.
      const poncho = (p: Spot) => {
        const r = p.v;
        if (r > 0.95) return CREAM;
        if (r > 0.74 && r < 0.88) return EQ;
        if (r > 0.6 && r < 0.69) return abs(((p.u * 18) % 1) - 0.5) * 2 > (r - 0.6) * 11 ? TERRA : CREAM;
        if (r > 0.52 && r < 0.6) return TERRA;
        if (r > 0.3 && r < 0.37) return JADE;
        return SAND;
      };
      s.slab((u, v) => {
        const a = u * TAU, point = abs(cos(a)) ** 2.2, side = abs(sin(a));
        const r = 0.5 + v ** 0.72 * (1.28 + side * 0.32) + sin(a * 9) * 0.045 * v;
        return [sin(a) * r, 2.38 - v ** 1.25 * (1.12 + point * 0.95) - v * 0.1, cos(a) * r * 0.92];
      }, SAND, { th: 0.09, nu: 72, nv: 24, loop: true, tint: poncho, sway: (p) => max(0, p.v - 0.45) ** 1.4 * 0.55 });
      // Pañuelo al cuello.
      s.lathe([[0.4, 0], [0.68, 0.02], [0.72, 0.24], [0.46, 0.44]], TERRA, { at: [0, 2.2, 0], n: 16 });
      s.cut([[-0.45, 0.2], [0, -0.55], [0.45, 0.2]], 0.1, TERRA, { at: [0, 2.22, 0.76], rot: [-0.25, 0, 0] });
      s.pair((q, k) => { q.arm([k * 1.15, 1.6, 0], [k * 1.85, 0.75, -0.25], [k * 2.08, 0.62, 0.4], 0.24, LEATHER); q.lathe([[0.26, 0], [0.42, 0], [0.42, 0.3], [0.26, 0.3]], BRASS, { at: [k * 2.08, 0.62, 0.3], rot: FWD, n: 12 }); });
      // Mochila con todo lo que tiene en el mundo.
      s.box(1.5, 1.55, 0.8, LEATHER, { at: [0, 1.35, -1.5], k: 0.2 }).box(1.6, 0.5, 0.9, 0x9a6a42, { at: [0, 1.95, -1.5], k: 0.14 });
      s.cyl(0.34, 0.34, 2.3, JADE, { at: [0, 2.5, -1.5], rot: SIDE }); for (const x of [-0.75, 0.75]) s.cyl(0.38, 0.38, 0.16, BRASS, { at: [x, 2.5, -1.5], rot: SIDE });
      s.pair((q, k) => q.cyl(0.23, 0.23, 0.05, CREAM, { at: [k * 1.16, 2.5, -1.5], rot: SIDE }));
      s.lathe([[0, 0], [0.3, 0.02], [0.34, 0.3], [0.2, 0.5], [0, 0.52]], IRON, { at: [0.98, 0.72, -1.55], n: 12 }).ring(0.2, 0.035, BRASS, { at: [0.98, 1.24, -1.55], n: 12 });
      // Facón cruzado en la cintura y caña del farol.
      s.tube([[0.75, 0.32, -1.0], [0, 0.18, -1.15], [-0.85, -0.02, -1.0]], [0.07, 0.03], STEEL, { n: 6 }).tube([[0.75, 0.32, -1.0], [1.15, 0.42, -0.85]], [0.09, 0.11], BONE, { n: 7, seg: 2 });
      s.tube([[-0.6, 0.9, -1.75], [-0.75, 2.8, -1.85], [-1.05, 4.1, -1.35], [-1.65, 4.3, -0.55]], [0.085, 0.05], 0x9a6a42, { seg: 16 });
      s.tube([[0.9, 1.7, -0.7], [1.55, 2.0, -1.15], [2.05, 2.35, -0.95]], [0.18, 0.22], IRON);
    },
    bits: [
      { at: [0, 2.72, 0.05], build(s) {
        s.lathe([[0, -0.3], [0.46, -0.3], [0.52, 0], [0.5, 0.4], [0, 0.45]], IRON, { n: 16 });
        s.lathe([[0.48, 0], [0.57, 0], [0.57, 0.22], [0.48, 0.22]], DARK, { at: [0, 0.02, 0], n: 16 });
        // Ala ancha, combada, y copa con su cinta.
        s.slab((u, v) => { const a = u * TAU, r = 0.45 + v * 1.18; return [sin(a) * r * 1.04, 0.62 - v ** 1.5 * 0.34 + abs(sin(a)) ** 2 * v * v * 0.3, cos(a) * r]; }, JADE, { th: 0.11, nu: 30, nv: 5, loop: true, tint: (p) => (p.v > 0.86 ? CREAM : JADE) });
        s.lathe([[0.66, 0.5], [0.6, 0.95], [0.52, 1.22], [0.24, 1.3], [0, 1.16]], JADE, { n: 18, scale: [1, 1, 1.08] });
        s.lathe([[0.63, 0.56], [0.71, 0.56], [0.67, 0.8], [0.58, 0.8]], TERRA, { n: 18, scale: [1, 1, 1.08] });
        s.cut(shape.leaf(0.13, 1.05), 0.06, EQ, { at: [-0.6, 0.72, -0.15], rot: [-0.75, 0, 0.42], sway: (p) => max(0, p.y) * 0.1 });
      }, move(n, a) { n.rotation.y = a.look * 1.1; n.rotation.x = 0.05 + a.nod + a.walk * 0.05 + (a.still > 5 && a.t % 9 < 1.4 ? sin((a.t % 9) / 1.4 * Math.PI) * 0.28 : 0); } },
      { on: 0, at: [0, 0.13, 0.5], build(s) { s.pair((q, k) => q.box(0.25, 0.15, 0.1, 0x9dfff0, { at: [k * 0.2, 0, 0], rot: [0, k * 0.4, k * -0.08], glow: 2.2, k: 0.03 })); }, move: blink },
      { at: [-1.65, 4.28, -0.55], build(s) {
        s.tube([[0, 0, 0], [0, -0.32, 0]], [0.025, 0.025], BRASS, { n: 5, seg: 2 });
        s.lathe([[0.1, 0], [0.34, -0.02], [0.1, 0.22], [0, 0.24]], BRASS, { at: [0, -0.52, 0], n: 10 }).lathe([[0, 0], [0.3, 0], [0.3, 0.1], [0, 0.1]], BRASS, { at: [0, -1.05, 0], n: 10 });
        s.lathe([[0, 0], [0.2, 0], [0.24, 0.25], [0.17, 0.46], [0, 0.46]], 0xffc860, { at: [0, -0.97, 0], n: 12, glow: 1.6 });
        for (let i = 0; i < 4; i++) { const a = i * Q + 0.785; s.cyl(0.025, 0.025, 0.5, BRASS, { at: [sin(a) * 0.27, -0.74, cos(a) * 0.27], n: 5 }); }
      }, move(n, a) { n.rotation.x = wave(a.t, 2.1, 0.08 + a.walk * 0.25) + a.walk * 0.2; n.rotation.z = wave(a.t, 1.7, 0.08) - a.turn * 0.15; } },
    ],
    pelvis(s) { s.box(1.3, 0.6, 0.95, IRON, { at: [0, -0.05, 0], k: 0.14 }); },
    // Bombachas: anchas arriba, ajustadas en la bota.
    thigh(s, L) { s.lathe([[0, -L], [0.4, -L], [0.58, -L * 0.72], [0.54, -L * 0.3], [0.44, 0.1], [0, 0.2]], JADE, { n: 12 }); },
    shin(s, L) { s.lathe([[0, -0.2], [0.42, -0.15], [0.46, 0.1], [0.3, 0.25], [0, 0.25]], JADE, { n: 12 }); s.lathe([[0, -L], [0.34, -L], [0.3, -L * 0.6], [0.42, -0.28], [0.36, -0.12], [0, -0.1]], LEATHER, { n: 12 }); s.lathe([[0.38, 0], [0.5, 0], [0.5, 0.15], [0.38, 0.15]], BRASS, { at: [0, -0.34, 0], n: 12 }); },
    foot(s) { s.tube([[0, 0.12, -0.3], [0, 0.08, 0.25], [0, -0.06, 0.95]], [0.34, 0.2], LEATHER, { seg: 8, n: 10, up: [0, 1, 0], sq: [1, 0.85] }); s.box(0.62, 0.14, 1.5, IRON, { at: [0, -0.21, 0.28], k: 0.04 }); s.cut(shape.star(7, 0.2, 0.09), 0.07, BRASS, { at: [0, 0.08, -0.62], rot: [0, Q, 0] }).box(0.07, 0.07, 0.32, BRASS, { at: [0, 0.08, -0.42], k: 0.01 }); },
  },

  /* El médico de la peste: pico de hueso, galera, el laboratorio a la espalda y un cuervo de asistente. */
  boticario: {
    legs: 'humano', hip: 2.7, spread: 0.72, stance: 1.1, ankle: 0.26, roll: 0.035, hands: [2.0, 0.75, 0.75], top: [1.8, 2.55, -0.75],
    body(s) {
      s.lathe([[0, -0.35], [1.15, -0.4], [1.02, 0.5], [1.12, 1.3], [1, 1.95], [0.55, 2.3], [0, 2.4]], PLUM, { n: 18, scale: [1, 1, 0.9] });
      // Faldón abierto adelante.
      s.slab((u, v) => { const a = 0.55 + u * (TAU - 1.1), r = 1.08 + v * 0.6 + sin(u * 40) * 0.03 * v; return [sin(a) * r, 0.35 - v * 1.45, cos(a) * r]; }, PLUM, { th: 0.08, nu: 30, nv: 5, sway: (p) => hem(p) * 0.35, tint: (p) => (p.v > 0.84 ? EQ : PLUM) });
      // Delantal de cuero claro, con manchas de trabajo.
      s.slab((u, v) => { const a = (u - 0.5) * 1.35, w = 1.16 - v * 0.06; return [sin(a) * w, -0.75 + v * 2.35, cos(a) * w * 0.92 + 0.02]; }, CREAM, { th: 0.09, nu: 14, nv: 14, tint: (p) => (p.u < 0.08 || p.u > 0.92 || p.v < 0.08 ? 0xc9a56e : CREAM) });
      // La cruz verde de toda farmacia.
      s.cut(cross(0.16, 0.46), 0.14, 0x3fae5a, { at: [0, 1.2, 1.12], glow: 0.35 });
      s.lathe([[1, 0], [1.22, 0], [1.2, 0.28], [1, 0.28]], LEATHER, { at: [0, 0.38, 0], n: 18, scale: [1, 1, 0.95] });
      // Frasquitos del cinturón.
      for (const [a, c] of [[-0.75, 0xff5f9a], [-0.38, 0xffc24a], [0.38, SPROUT], [0.75, 0x62c8ff]] as const) { const p: V3 = [sin(a) * 1.27, 0.32, cos(a) * 1.2]; s.lathe([[0, 0], [0.13, 0], [0.16, 0.16], [0.07, 0.34], [0.07, 0.42], [0, 0.42]], c, { at: p, n: 10, glow: 0.9 }).cyl(0.085, 0.085, 0.1, LEATHER, { at: [p[0], p[1] + 0.46, p[2]], n: 8 }); }
      // Tanque del laboratorio, con jaula de bronce.
      const T: V3 = [0, 1.75, -1.55];
      s.lathe([[0, -1.2], [0.66, -1.2], [0.74, -0.95], [0.74, 0.95], [0.5, 1.35], [0, 1.45]], 0x4fd07a, { at: T, n: 18, glow: 0.5, to: SPROUT });
      for (const y of [-1.15, 0.05, 1.0]) s.lathe([[0.7, 0], [0.88, 0], [0.88, 0.2], [0.7, 0.2]], BRASS, { at: [T[0], T[1] + y, T[2]], n: 18 });
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s.cyl(0.05, 0.05, 2.1, BRASS, { at: [T[0] + sin(a) * 0.82, T[1], T[2] + cos(a) * 0.82], n: 6 }); }
      s.lathe([[0.2, 0], [0.34, 0], [0.26, 0.3], [0.34, 0.5], [0, 0.55]], BRASS, { at: [T[0], T[1] + 1.35, T[2]], n: 12 });
      s.pair((q, k) => {
        q.cap(0.72, 0.44, LEATHER, { at: [k * 1.12, 1.82, 0], rot: [0, 0, k * -0.42], th: 0.13 });
        q.arm([k * 1.08, 1.7, 0], [k * 1.75, 0.95, -0.25], [k * 1.96, 0.75, 0.42], 0.23, PLUM, IRON);
        q.lathe([[0.26, 0], [0.4, 0], [0.44, 0.34], [0.26, 0.34]], BRASS, { at: [k * 1.95, 0.76, 0.2], rot: FWD, n: 12 });
        q.hose([[k * 0.55, 2.7, -1.7], [k * 1.35, 2.75, -1.6], [k * 1.95, 1.7, -0.9], [k * 1.95, 0.9, 0.05]], 0.1, SPROUT, { rings: 14, glow: 0.35 });
      });
      s.tube([[0.8, 1.75, -0.6], [1.45, 2.05, -0.95], [1.8, 2.45, -0.75]], [0.17, 0.21], IRON);
      s.lathe([[0.45, 0], [0.8, 0.02], [0.86, 0.3], [0.5, 0.46]], IRON, { at: [0, 2.05, 0], n: 16 });
    },
    bits: [
      { at: [0, 2.7, 0.08], build(s) {
        s.ball(0.6, BONE, { scale: [0.95, 1.02, 0.95] });
        // Pico curvo con costura y remaches.
        s.tube([[0, 0, 0.3], [0, -0.03, 0.95], [0, -0.28, 1.6], [0, -0.75, 2.05]], (t) => 0.45 * (1 - t) ** 0.8 + 0.03, BONE, { seg: 16, n: 12, up: [0, 1, 0], sq: [0.82, 1], tint: (p) => (p.v < 0.12 ? LEATHER : p.v > 0.86 ? BRASS : BONE) });
        for (let i = 0; i < 5; i++) s.pair((q, k) => q.ball(0.045, BRASS, { at: [k * (0.31 - i * 0.04), -0.03 - i * i * 0.017, 0.75 + i * 0.2], detail: 1 }));
        s.pair((q, k) => q.lathe([[0.18, 0], [0.33, 0], [0.31, 0.18], [0.18, 0.18]], BRASS, { at: [k * 0.34, 0.16, 0.4], rot: [Q, 0, k * -0.45], n: 18 }).cyl(0.2, 0.2, 0.05, DARK, { at: [k * 0.36, 0.16, 0.44], rot: [Q, 0, k * -0.45], n: 14 }));
        // Galera de ala ancha, abollada.
        s.slab((u, v) => { const a = u * TAU, r = 0.4 + v * 0.98; return [sin(a) * r, 0.56 - sin(a) * v * 0.05 + abs(sin(a)) ** 3 * v * 0.13 - v * 0.05, cos(a) * r]; }, IRON, { th: 0.09, nu: 28, nv: 3, loop: true });
        s.lathe([[0.62, 0.5], [0.55, 1.1], [0.66, 1.75], [0, 1.82]], IRON, { n: 18, k: 0.07, rot: [-0.05, 0, -0.05] });
        s.lathe([[0.58, 0.54], [0.67, 0.54], [0.62, 0.86], [0.54, 0.86]], EQ, { n: 18, rot: [-0.05, 0, -0.05] });
        s.box(0.28, 0.32, 0.08, BRASS, { at: [0.03, 0.72, 0.65], k: 0.03 });
      }, move(n, a) { n.rotation.y = a.look * 1.1; n.rotation.z = a.look * 0.4; n.rotation.x = a.nod + wave(a.t, 1.4, 0.03); } },
      { on: 0, at: [0, 0.16, 0], build(s) { s.pair((q, k) => q.ball(0.185, SPROUT, { at: [k * 0.38, 0, 0.49], glow: 1.7, scale: [1, 1, 0.6] }).ball(0.055, 0xffffff, { at: [k * 0.36, 0.08, 0.6], glow: 2, detail: 1 })); }, move: blink },
      // Cuervo mecánico: el que de verdad sabe de medicina.
      { at: [-1.35, 2.42, 0.05], rot: [0, 0.35, 0], build(s) {
        s.ball(0.32, 0x2b2740, { at: [0, 0.32, 0], scale: [0.85, 1, 1.3], rot: [0.55, 0, 0], metal: 0.5 });
        s.cut(shape.leaf(0.17, 0.85), 0.07, 0x2b2740, { at: [0, 0.22, -0.25], rot: [-1.95, 0, 0], metal: 0.5 });
        s.pair((q, k) => { q.cut(shape.leaf(0.2, 0.8), 0.06, 0x41396a, { at: [k * 0.27, 0.45, 0.12], rot: [-2.2, k * 0.1, 0], metal: 0.5 }); q.tube([[k * 0.12, 0.1, 0.05], [k * 0.12, -0.12, 0.08]], [0.035, 0.03], BRASS, { n: 5, seg: 2 }); });
      }, move(n, a) { n.position.y = 2.42 + a.walk * abs(sin(a.t * 9)) * 0.06; n.rotation.x = a.fire * 0.25; } },
      { on: 2, at: [0, 0.68, 0.24], build(s) { s.ball(0.21, 0x2b2740, { metal: 0.5 }).cone(0.09, 0.42, BRASS, { at: [0, -0.03, 0.32], rot: [Q + 0.12, 0, 0], n: 6 }); s.pair((q, k) => q.ball(0.055, 0xff5f6a, { at: [k * 0.15, 0.05, 0.13], glow: 2, detail: 1 })); }, move(n, a) { const s = Math.floor(a.t * 1.3); n.rotation.y = sin(s * 12.9) * 0.9; n.rotation.z = sin(s * 7.3) * 0.35; } },
      // Burbujas del tanque.
      { at: [0, 0.7, -1.55], build(s) { for (let i = 0; i < 10; i++) { const a = i * 2.4; s.ball(0.07 + (i % 3) * 0.035, 0xe6ffd8, { at: [sin(a) * 0.74, i * 0.2, cos(a) * 0.74], glow: 1.5, detail: 1 }); } }, move(n, a) { n.position.y = 0.6 + ((a.t * 0.35) % 0.42); n.rotation.y = a.t * 0.5; } },
    ],
    thigh(s, L) { s.lathe([[0, -L], [0.36, -L], [0.5, -L * 0.45], [0.42, 0.1], [0, 0.2]], IRON, { n: 12 }); },
    shin(s, L) { s.ball(0.34, BRASS); s.lathe([[0, -L], [0.38, -L], [0.34, -L * 0.55], [0.46, -0.3], [0.38, -0.12], [0, -0.1]], LEATHER, { n: 12 }); for (const y of [0.45, 0.65]) s.lathe([[0.34, 0], [0.44, 0], [0.44, 0.1], [0.34, 0.1]], BRASS, { at: [0, -L * y, 0], n: 12 }); },
    foot(s) { s.tube([[0, 0.12, -0.28], [0, 0.1, 0.3], [0, 0.02, 0.85], [0, 0.18, 1.2]], (t) => 0.34 - t * 0.2, LEATHER, { seg: 9, n: 10, up: [0, 1, 0], sq: [1, 0.85] }); s.box(0.62, 0.13, 1.25, IRON, { at: [0, -0.19, 0.22], k: 0.04 }); },
  },

  /* Un buzo de aguas profundas con piloto amarillo, un ancla al hombro y un pulpo que vive en la escafandra. */
  pescador: {
    legs: 'humano', hip: 2.55, spread: 0.85, stance: 1.12, ankle: 0.36, roll: 0.05, hands: [2.2, 0.75, 0.8], top: [1.95, 2.75, -0.7],
    body(s) {
      s.lathe([[0, -0.2], [1.1, -0.2], [1.22, 0.6], [1.35, 1.4], [1.15, 2.05], [0.7, 2.3], [0, 2.35]], SLICKER, { n: 20, scale: [1, 1, 0.92] });
      s.slab((u, v) => { const a = 0.3 + u * (TAU - 0.6), r = 1.2 + v * 0.58 + sin(u * 34) * 0.035 * v; return [sin(a) * r, 0.55 - v * 1.35, cos(a) * r]; }, SLICKER, { th: 0.1, nu: 30, nv: 5, sway: (p) => hem(p) * 0.25, tint: (p) => (p.v > 0.6 && p.v < 0.8 ? EQ : p.v > 0.93 ? 0xc27a1c : SLICKER) });
      // Solapa con alamares.
      const chest = (y: number) => 1.27 - (y - 1.3) ** 2 * 0.19;
      s.slab((u, v) => [(u - 0.5) * 0.46, -0.05 + v * 1.85, chest(-0.05 + v * 1.85)], 0xc27a1c, { th: 0.12, nu: 2, nv: 8 });
      for (let i = 0; i < 3; i++) s.cyl(0.08, 0.08, 0.7, BONE, { at: [0, 0.72 + i * 0.42, chest(0.72 + i * 0.42) + 0.12], rot: SIDE, n: 8 }).ring(0.12, 0.035, SEA, { at: [0, 0.72 + i * 0.42, chest(0.72 + i * 0.42) + 0.12], rot: [0, Q, 0], n: 10 });
      s.lathe([[1.12, 0], [1.34, 0], [1.34, 0.26], [1.12, 0.26]], SEA, { at: [0, 0.3, 0], n: 20, scale: [1, 1, 0.96] });
      // Pechera de bronce de la escafandra.
      s.lathe([[1.28, 0], [1.34, 0.12], [1.05, 0.5], [0.72, 0.68], [0.6, 0.62]], BRASS, { at: [0, 1.78, 0], n: 22, scale: [1, 1, 0.95] }).studs(12, 1.18, 2.08, 0.085, COPPER);
      // Ancla atravesada en la espalda.
      const A = (x: number, y: number): V3 => [x * 0.82 + y * 0.57, 1.7 - x * 0.57 + y * 0.82, -1.5];
      s.tube([A(0, -1.75), A(0, 0), A(0, 1.95)], [0.2, 0.15], SEA, { n: 9, metal: 0.6 });
      s.tube([A(-1.35, -0.75), A(-0.85, -1.5), A(0, -1.8), A(0.85, -1.5), A(1.35, -0.75)], (t) => 0.13 + 0.12 * sin(t * Math.PI), SEA, { n: 9, seg: 18, metal: 0.6 });
      for (const k of [1, -1]) { const p = A(k * 1.35, -0.72); s.cut([[-0.34, -0.2], [0.34, -0.2], [0, 0.55]], 0.22, SEA, { at: p, rot: [0, 0, -0.61 + k * -0.35], metal: 0.6 }); }
      s.tube([A(-0.72, 1.35), A(0.72, 1.35)], [0.12, 0.12], LEATHER, { n: 8, seg: 2 }).ring(0.3, 0.08, BRASS, { at: A(0, 2.2), n: 18 });
      s.hose([[0.9, 2.95, -1.5], [0.4, 2.3, -1.75], [-0.5, 1.5, -1.8], [-1, 0.6, -1.5], [-0.9, -0.1, -1.4]], 0.09, 0xd9b884, { rings: 26 });
      // Boyas y red al costado.
      for (const [x, y, c] of [[-1.42, 0.15, TERRA], [-1.52, -0.32, BONE], [-1.3, -0.72, TERRA]] as const) s.ball(0.25, c, { at: [x, y, -0.35] });
      s.pair((q, k) => {
        q.cap(0.82, 0.45, SLICKER, { at: [k * 1.28, 1.78, 0], rot: [0, 0, k * -0.5], th: 0.14 });
        q.arm([k * 1.25, 1.65, 0], [k * 1.98, 0.95, -0.28], [k * 2.16, 0.76, 0.42], 0.28, SLICKER, SEA);
        q.lathe([[0.3, 0], [0.48, 0], [0.48, 0.24], [0.3, 0.24]], BRASS, { at: [k * 2.14, 0.77, 0.24], rot: FWD, n: 14 });
      });
      s.tube([[0.95, 1.85, -0.6], [1.6, 2.2, -0.95], [1.95, 2.65, -0.7]], [0.19, 0.23], IRON);
    },
    bits: [
      // Escafandra con ojos detrás del vidrio.
      { at: [0, 2.95, 0.05], build(s) {
        s.ball(0.95, BRASS, { scale: [1, 0.98, 1] });
        s.lathe([[0.55, 0], [0.72, 0], [0.72, 0.24], [0.55, 0.3]], COPPER, { at: [0, 0, 0.74], rot: FWD, n: 22 }).cyl(0.6, 0.6, 0.1, 0x0d2a3d, { at: [0, 0, 0.88], rot: FWD, n: 20 });
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.39; s.ball(0.06, BRASS, { at: [sin(a) * 0.65, cos(a) * 0.65, 1.02], detail: 1 }); }
        s.pair((q, k) => q.lathe([[0.2, 0], [0.38, 0], [0.38, 0.16], [0.2, 0.16]], COPPER, { at: [k * 0.83, 0.05, 0.1], rot: [0, 0, k * -Q], n: 16 }).cyl(0.24, 0.24, 0.05, 0xffdf8c, { at: [k * 0.95, 0.05, 0.1], rot: SIDE, n: 14, glow: 0.7 }));
        s.lathe([[0.62, 0], [0.8, 0], [0.8, 0.2], [0.62, 0.2]], COPPER, { at: [0, -0.86, 0], n: 20 });
      }, move: gaze(0.9, 0.8) },
      { on: 0, at: [0, 0.04, 0.97], build(s) { s.pair((q, k) => q.ball(0.165, 0xffdf8c, { at: [k * 0.25, 0, 0], glow: 2, scale: [0.9, 1.15, 0.45] })); }, move: blink },
      // El pulpo. Es el que manda.
      { on: 0, at: [0.08, 0.86, -0.12], rot: [-0.12, 0, -0.12], build(s) {
        s.ball(0.62, OCTO, { at: [0, 0.52, -0.12], scale: [1, 1.12, 1.08], to: 0xff9a5a, metal: 0.05 });
        s.ball(0.44, OCTO, { at: [0, 0.12, 0.12], scale: [1.35, 0.8, 1.2], metal: 0.05 });
        for (const [x, y, z, r] of [[0.3, 0.95, 0.12, 0.09], [-0.12, 1.12, 0.1, 0.07], [0.45, 0.6, -0.3, 0.1], [-0.42, 0.85, -0.2, 0.08]]) s.ball(r, 0xffc49a, { at: [x, y, z], detail: 1 });
        for (let i = 0; i < 7; i++) {
          const a = 0.72 + (i * (TAU - 1.44)) / 6, c = sin(a), d = cos(a), w = i % 2 ? 1 : 0.78;
          s.tube([[c * 0.3, 0.12, d * 0.3 + 0.05], [c * 0.88, -0.08, d * 0.88], [c * 1.14, -0.55 * w, d * 1.14], [c * 1.22 + d * 0.12, -1.0 * w, d * 1.22 - c * 0.12], [c * 1.5 + d * 0.3, -1.12 * w, d * 1.5 - c * 0.3], [c * 1.52 + d * 0.32, -0.88 * w, d * 1.52 - c * 0.32]], (t) => 0.2 * (1 - t) ** 0.7 + 0.03, OCTO, { seg: 20, n: 8, to: 0xff9a5a, metal: 0.05, sway: (p) => p.v ** 2 * 0.4 });
        }
        s.pair((q, k) => q.ball(0.17, FANG, { at: [k * 0.3, 0.36, 0.52] }));
      }, move(n, a) { const b = 1 + sin(a.t * 2.2) * 0.045 + a.air * 0.18; n.scale.set(2 - b, b, 2 - b); n.rotation.z = -0.12 + wave(a.t, 1.1, 0.06) - a.turn * 0.04; } },
      { on: 2, at: [0, 0.36, 0.52], build(s) { s.pair((q, k) => q.box(0.2, 0.075, 0.09, DARK, { at: [k * 0.3, 0, 0.15], k: 0.03 }).cap(0.2, 0.36, OCTO, { at: [k * 0.3, 0.01, 0], rot: [0.35, 0, k * 0.22], th: 0.06, metal: 0.05, n: 12 })); }, move(n, a) { n.position.x = a.look * 0.05; } },
    ],
    pelvis(s) { s.box(1.5, 0.65, 1.1, SEA, { at: [0, -0.05, 0], k: 0.16 }); },
    thigh(s, L) { s.lathe([[0, -L], [0.48, -L], [0.6, -L * 0.5], [0.5, 0.1], [0, 0.2]], SEA, { n: 12 }); },
    shin(s, L) { s.ball(0.42, SEA); s.lathe([[0, -L], [0.5, -L], [0.46, -L * 0.5], [0.58, -0.32], [0.5, -0.16], [0, -0.1]], SLICKER, { n: 14, k: 0.06 }); s.lathe([[0.5, 0], [0.62, 0], [0.62, 0.16], [0.5, 0.16]], 0xc27a1c, { at: [0, -0.38, 0], n: 14 }); },
    // Zapatos de plomo.
    foot(s) { s.lathe([[0, 0], [0.62, 0], [0.62, 0.3], [0.44, 0.55], [0, 0.62]], SLICKER, { at: [0, -0.18, 0.3], n: 14, scale: [0.95, 1, 1.5] }); s.lathe([[0, 0], [0.72, 0], [0.72, 0.2], [0, 0.2]], IRON, { at: [0, -0.36, 0.3], n: 14, scale: [0.95, 1, 1.5], metal: 0.7 }); s.cap(0.5, 0.4, BRASS, { at: [0, -0.1, 0.82], rot: [1.1, 0, 0], scale: [1, 0.8, 0.8], th: 0.1 }); },
  },
};
