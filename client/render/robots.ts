/**
 * Los 12 robots, esculpidos por código. Cada uno tiene su silueta: se tiene que
 * poder reconocer de lejos y a contraluz.
 */
import * as THREE from 'three';
import { ROBOT_BY_ID } from '../../shared/robots.ts';
import type { RobotDef, RobotId } from '../../shared/robots.ts';
import type { WeaponId } from '../../shared/weapons.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import { clamp, wrapAngle } from '../../shared/constants.ts';
import { Sculpt, paintMaterial } from './paint.ts';
import type { PaintMaterial } from './paint.ts';

type Legs = 'humano' | 'ave' | 'arana';
interface Look {
  legs: Legs;
  /** Altura de la cadera, separación y grosor de las patas. */
  hip: number; spread: number; thick: number;
  main: number; second: number; metal: number; glow: number;
  /** Medio ancho del torso a la altura de los brazos, y altura de los brazos sobre la cadera. */
  arm: number; armY: number;
  body: (s: Sculpt, l: Look, team: number) => void;
  /** Bocas de humo sobre el torso. */
  smoke?: [number, number, number][];
}

const BRASS = 0xb3834a, DARK = 0x23222f, BONE = 0xe8dcc2;

const LOOKS: Record<RobotId, Look> = {
  bastion: {
    legs: 'humano', hip: 3.3, spread: 1.35, thick: 1.35, main: 0xb9b3a6, second: 0x3f5a78, metal: 0x4a4b58, glow: 0x7fd6ff, arm: 2.75, armY: 1.7,
    body(s, l, t) {
      s.box(3.7, 2.9, 2.6, l.main, { at: [0, 1.75, 0], tx: 1.18, k: 0.3 });
      s.box(2.5, 0.9, 2.2, l.metal, { at: [0, 0.2, 0] });
      // Reja de portón con la luz detrás.
      s.box(2.1, 1.5, 0.2, l.glow, { at: [0, 1.75, 1.28], glow: 0.8 });
      for (let i = -3; i <= 3; i++) s.box(0.16, 1.9, 0.22, DARK, { at: [i * 0.33, 1.7, 1.42], k: 0.03 });
      for (const y of [1.25, 1.75, 2.25]) s.box(2.3, 0.14, 0.2, DARK, { at: [0, y, 1.42], k: 0.03 });
      s.box(2.9, 0.4, 0.5, BRASS, { at: [0, 2.8, 1.3] });
      // Almenas.
      for (let i = -2; i <= 2; i++) s.box(0.62, 0.75, 0.75, i % 2 ? l.main : l.second, { at: [i * 0.88, 3.55, 0.95], k: 0.1 });
      for (let i = -2; i <= 2; i++) s.box(0.62, 0.7, 0.75, l.main, { at: [i * 0.88, 3.5, -0.95], k: 0.1 });
      s.box(4.4, 0.35, 2.8, l.metal, { at: [0, 3.1, 0] });
      s.pair((q, k) => {
        // Escudos torre en los hombros.
        q.box(0.5, 4.3, 2.9, l.second, { at: [k * 3.35, 1.7, 0.35], rot: [0, 0, k * -0.07], k: 0.22, tz: 0.82 });
        q.box(0.16, 3.4, 0.5, BRASS, { at: [k * 3.66, 1.7, 0.35], rot: [0, 0, k * -0.07] });
        q.box(0.18, 0.7, 2.3, t, { at: [k * 3.7, 2.6, 0.35], rot: [0, 0, k * -0.07], glow: 0.22 });
        q.cyl(0.42, 0.42, 1, l.metal, { at: [k * 2.6, 2.5, 0], rot: [0, 0, Math.PI / 2] });
      });
    },
  },
  yunque: {
    legs: 'arana', hip: 2.7, spread: 2.3, thick: 1.1, main: 0x4b4652, second: 0x8c3b2a, metal: 0x2d2b37, glow: 0xff8a3a, arm: 2.5, armY: 1.5,
    body(s, l, t) {
      // Cuerpo de yunque: base angosta, cintura y mesa ancha con cuerno adelante.
      s.box(3.2, 0.9, 3, l.metal, { at: [0, 0.2, 0], tx: 0.72, tz: 0.75, k: 0.2 });
      s.box(2.2, 1, 2.1, l.main, { at: [0, 1.05, 0], tx: 1.5, tz: 1.3, k: 0.15 });
      s.box(3.9, 1.25, 3.3, l.main, { at: [0, 2.15, -0.25], k: 0.28 });
      s.box(2.4, 1, 2.3, l.main, { at: [0, 2.2, 2.2], rot: [Math.PI / 2, 0, 0], tx: 0.25, tz: 0.4, k: 0.15 });
      s.box(3.5, 0.18, 2.9, l.second, { at: [0, 2.85, -0.25], k: 0.06 });
      // Grietas de brasa.
      s.box(1.5, 0.22, 0.12, l.glow, { at: [0, 1.75, 1.45], glow: 1 });
      s.pair((q, k) => {
        q.box(0.5, 0.2, 0.1, l.glow, { at: [k * 1.15, 1.3, 1.25], rot: [0, 0, k * 0.4], glow: 1 });
        q.box(0.12, 0.3, 2.2, l.glow, { at: [k * 1.99, 1.95, -0.3], glow: 0.8 });
        q.box(1.4, 0.9, 1.9, l.second, { at: [k * 2.15, 3.05, -0.4], rot: [0, 0, k * -0.28], k: 0.2, tx: 0.7 });
        q.box(0.9, 0.16, 1.5, t, { at: [k * 2.25, 3.55, -0.4], rot: [0, 0, k * -0.28], glow: 0.25 });
        q.cyl(0.3, 0.36, 1.5, l.metal, { at: [k * 0.8, 3.5, -1.3], rot: [-0.25, 0, 0], n: 8 });
      });
      s.cyl(0.75, 0.95, 0.7, BRASS, { at: [0, 3.15, 0.4], n: 8 });
      s.ball(0.42, l.glow, { at: [0, 3.45, 0.4], glow: 1, detail: 1 });
    },
    smoke: [[0.8, 4.3, -1.5], [-0.8, 4.3, -1.5]],
  },
  caldera: {
    legs: 'humano', hip: 2.6, spread: 1.25, thick: 1.25, main: 0xa8512f, second: 0xe0cfa8, metal: 0x5a4a44, glow: 0xffb14a, arm: 2.55, armY: 1.9,
    body(s, l, t) {
      s.cyl(1.95, 2.05, 3.1, l.main, { at: [0, 1.9, 0], n: 14 });
      s.ball(1.9, l.main, { at: [0, 3.35, 0], scale: [1, 0.62, 1] });
      s.cyl(2.12, 2.12, 0.34, BRASS, { at: [0, 0.75, 0], n: 14 });
      s.cyl(2.08, 2.08, 0.34, BRASS, { at: [0, 2.95, 0], n: 14 });
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + 0.2;
        s.ball(0.11, BONE, { at: [Math.sin(a) * 2.13, 2.95, Math.cos(a) * 2.13], detail: 0 });
      }
      // Puerta del horno.
      s.cyl(0.98, 0.98, 0.35, l.metal, { at: [0, 1.75, 1.9], rot: [Math.PI / 2, 0, 0], n: 10 });
      s.cyl(0.72, 0.72, 0.4, l.glow, { at: [0, 1.75, 1.95], rot: [Math.PI / 2, 0, 0], n: 10, glow: 0.9 });
      for (let i = -1; i <= 1; i++) s.box(0.12, 1.4, 0.14, DARK, { at: [i * 0.36, 1.75, 2.2], k: 0.03 });
      s.cyl(0.42, 0.5, 2.3, l.metal, { at: [0.75, 4.9, -0.75], n: 9 });
      s.cyl(0.62, 0.45, 0.42, BRASS, { at: [0.75, 6, -0.75], n: 9 });
      s.cyl(0.34, 0.42, 1.5, l.metal, { at: [-0.7, 4.6, -0.8], n: 9 });
      s.cyl(0.5, 0.38, 0.34, BRASS, { at: [-0.7, 5.35, -0.8], n: 9 });
      s.cyl(0.4, 0.4, 0.25, l.second, { at: [-0.95, 2.6, 1.85], rot: [Math.PI / 2, 0, -0.4], n: 10 });
      s.pair((q, k) => {
        q.ball(0.98, l.second, { at: [k * 2.35, 2.75, 0], scale: [1, 0.9, 1.1] });
        q.box(1.1, 0.24, 1.5, t, { at: [k * 2.5, 3.45, 0], rot: [0, 0, k * -0.4], glow: 0.22 });
        q.ring(0.62, 0.13, BRASS, { at: [k * 1.55, 1.1, 1.45], rot: [0, k * 0.8, 0], n: 10 });
      });
    },
    smoke: [[0.75, 6.4, -0.75], [-0.7, 5.7, -0.8]],
  },
  colibri: {
    legs: 'ave', hip: 2.35, spread: 0.62, thick: 0.52, main: 0x1f8f86, second: 0xc93f7c, metal: 0x37414f, glow: 0x7dffd9, arm: 1.05, armY: 0.95,
    body(s, l, t) {
      s.box(1.25, 1.2, 2, l.main, { at: [0, 0.95, 0], tx: 0.75, tz: 0.72, sz: 0.2, k: 0.2 });
      s.box(0.85, 0.7, 1.1, l.second, { at: [0, 0.6, 0.75], k: 0.14 });
      // Cabeza y pico.
      s.box(0.8, 0.68, 0.95, l.main, { at: [0, 1.75, 0.75], tx: 0.7, tz: 0.8, k: 0.14 });
      s.cone(0.17, 1.9, BRASS, { at: [0, 1.68, 2.05], rot: [Math.PI / 2, 0, 0], n: 6 });
      s.pair((q, k) => {
        q.ball(0.15, l.glow, { at: [k * 0.36, 1.82, 1.02], glow: 1.4, detail: 1 });
        // Alas-aleta: tres plumas de chapa.
        for (let i = 0; i < 3; i++) {
          q.box(0.09, 0.42, 2 - i * 0.35, i === 0 ? l.main : i === 1 ? t : l.second, {
            at: [k * (0.85 + i * 0.3), 1.5 + i * 0.34, -1.05 - i * 0.1], rot: [0.42 + i * 0.2, k * -0.42, k * -0.35], k: 0.04, tz: 0.5, glow: i === 1 ? 0.25 : 0,
          });
        }
        q.cyl(0.2, 0.3, 0.75, l.metal, { at: [k * 0.34, 0.75, -1.15], rot: [Math.PI / 2 - 0.2, 0, 0], n: 7 });
        q.ball(0.2, l.glow, { at: [k * 0.34, 0.82, -1.5], glow: 1, detail: 1 });
      });
      s.box(0.14, 0.7, 0.8, l.second, { at: [0, 2.3, 0.45], sz: -0.5, tz: 0.4, k: 0.04 });
    },
  },
  espectro: {
    legs: 'ave', hip: 2.7, spread: 0.6, thick: 0.5, main: 0x3c3560, second: 0xa79cc4, metal: 0x24223a, glow: 0xb58cff, arm: 1.1, armY: 1.1,
    body(s, l, t) {
      s.box(1.15, 1.75, 1.15, l.metal, { at: [0, 1, 0], tx: 1.15, k: 0.16 });
      // Capucha.
      s.box(1.35, 1.35, 1.5, l.main, { at: [0, 2.35, -0.05], tx: 0.42, tz: 0.5, sz: -0.35, k: 0.16 });
      s.box(0.95, 0.8, 0.3, DARK, { at: [0, 2.2, 0.68], tx: 0.5, k: 0.05 });
      s.ball(0.21, l.glow, { at: [0, 2.2, 0.86], glow: 1.8, detail: 1 });
      // Capa de chapas largas.
      for (let i = -2; i <= 2; i++) {
        s.box(0.52, 2.7 - Math.abs(i) * 0.25, 0.13, i % 2 ? l.second : l.main, {
          at: [i * 0.42, 0.75 + Math.abs(i) * 0.1, -0.85 + Math.abs(i) * 0.13], rot: [0.22, i * -0.22, i * 0.07], tx: 0.8, k: 0.05,
        });
      }
      s.pair((q, k) => {
        q.box(0.7, 1.7, 1.25, l.main, { at: [k * 0.95, 1.55, -0.05], rot: [0, 0, k * 0.24], tx: 0.55, k: 0.12 });
        q.box(0.13, 1.2, 0.3, t, { at: [k * 1.27, 1.45, 0.1], rot: [0, 0, k * 0.24], glow: 0.3 });
      });
    },
  },
  grillo: {
    legs: 'ave', hip: 2.5, spread: 0.85, thick: 0.62, main: 0x8a9a2f, second: 0x5b4a26, metal: 0x3a3b33, glow: 0xe9ff7a, arm: 1.05, armY: 0.7,
    body(s, l, t) {
      s.box(1.3, 0.95, 2.6, l.main, { at: [0, 0.75, -0.2], tx: 0.7, tz: 0.85, k: 0.22 });
      s.box(1, 0.6, 1.9, l.second, { at: [0, 0.35, -0.1], k: 0.14 });
      for (let i = 0; i < 3; i++) s.box(1.2 - i * 0.16, 0.2, 0.62, i === 1 ? t : l.main, { at: [0, 1.32 - i * 0.05, -0.2 - i * 0.6], rot: [-0.18, 0, 0], k: 0.06, glow: i === 1 ? 0.22 : 0 });
      s.box(0.98, 0.85, 0.85, l.main, { at: [0, 1.05, 1.3], tx: 0.72, k: 0.17 });
      s.pair((q, k) => {
        q.ball(0.27, l.glow, { at: [k * 0.44, 1.2, 1.5], glow: 0.9, detail: 1 });
        q.cyl(0.03, 0.05, 2.1, BRASS, { at: [k * 0.42, 2.25, 0.8], rot: [-0.75, 0, k * -0.3], n: 5 });
        q.ball(0.09, l.glow, { at: [k * 0.71, 3.05, 0.08], glow: 1.4, detail: 0 });
        q.box(0.12, 0.42, 0.3, BONE, { at: [k * 0.24, 0.6, 1.78], rot: [0.3, 0, k * 0.3], k: 0.03 });
      });
    },
  },
  estoque: {
    legs: 'humano', hip: 3.1, spread: 0.72, thick: 0.68, main: 0xa3202f, second: 0xe6d8bd, metal: 0x3d3743, glow: 0xffd06a, arm: 1.5, armY: 1.55,
    body(s, l, t) {
      s.box(1.15, 0.9, 1, l.metal, { at: [0, 0.3, 0], k: 0.12 });
      s.box(1.7, 1.75, 1.35, l.main, { at: [0, 1.5, 0], tx: 1.35, tz: 1.15, k: 0.2 });
      s.box(0.7, 1.35, 0.3, l.second, { at: [0, 1.5, 0.76], tx: 1.4, k: 0.08 });
      s.box(0.26, 0.26, 0.2, l.glow, { at: [0, 1.7, 0.95], rot: [0, 0, Math.PI / 4], glow: 1.3 });
      // Yelmo con ranura y penacho.
      s.box(0.72, 0.95, 0.85, l.second, { at: [0, 2.95, 0.1], tx: 0.75, tz: 0.8, k: 0.14 });
      s.box(0.62, 0.11, 0.15, l.glow, { at: [0, 2.95, 0.5], glow: 1.8 });
      for (let i = 0; i < 5; i++) s.box(0.13, 0.75 - i * 0.05, 0.42, i % 2 ? l.main : t, { at: [0, 3.72 - i * 0.17, 0.05 - i * 0.36], rot: [-0.3 - i * 0.28, 0, 0], k: 0.04, tz: 0.6, glow: i % 2 ? 0 : 0.2 });
      // Hombrera grande de un solo lado y capa corta: la asimetría lo define.
      s.box(1.35, 1.05, 1.6, l.main, { at: [1.5, 2.45, 0], rot: [0, 0, -0.32], tx: 0.7, k: 0.22 });
      s.box(1.5, 0.18, 1.75, BRASS, { at: [1.55, 2, 0], rot: [0, 0, -0.32], k: 0.06 });
      s.box(0.9, 0.65, 1.15, l.metal, { at: [-1.35, 2.25, 0], rot: [0, 0, 0.2], k: 0.15 });
      for (let i = 0; i < 3; i++) s.box(0.62, 2.3 - i * 0.2, 0.1, i === 1 ? t : l.main, { at: [0.95 - i * 0.55, 1.15, -0.98], rot: [0.17, 0, 0.05 * (1 - i)], k: 0.04, glow: i === 1 ? 0.15 : 0 });
    },
  },
  vigia: {
    legs: 'humano', hip: 3.9, spread: 0.68, thick: 0.6, main: 0xc99a3c, second: 0x2f4468, metal: 0x3c4150, glow: 0xffe9a3, arm: 1.3, armY: 1.35,
    body(s, l, t) {
      s.box(1.05, 0.8, 0.95, l.metal, { at: [0, 0.25, 0], k: 0.12 });
      s.box(1.4, 1.7, 1.15, l.second, { at: [0, 1.35, 0], tx: 1.2, k: 0.18 });
      s.box(1.5, 0.22, 1.25, t, { at: [0, 1.55, 0], k: 0.05, glow: 0.22 });
      // La cabeza es un telescopio enorme.
      s.cyl(0.32, 0.4, 0.5, l.metal, { at: [0, 2.4, 0], n: 8 });
      s.cyl(0.68, 0.55, 1.7, l.main, { at: [0, 3, 0.35], rot: [Math.PI / 2, 0, 0], n: 12 });
      s.cyl(0.8, 0.76, 0.4, BRASS, { at: [0, 3, 1.25], rot: [Math.PI / 2, 0, 0], n: 12 });
      s.cyl(0.6, 0.6, 0.12, l.glow, { at: [0, 3, 1.45], rot: [Math.PI / 2, 0, 0], n: 12, glow: 1.2 });
      s.cyl(0.36, 0.46, 0.75, l.metal, { at: [0, 3, -0.8], rot: [Math.PI / 2, 0, 0], n: 10 });
      s.cyl(0.18, 0.18, 1, BRASS, { at: [0.52, 3.55, 0.3], rot: [Math.PI / 2, 0, 0], n: 7 });
      s.pair((q, k) => {
        q.box(0.7, 0.62, 1, l.main, { at: [k * 1.15, 2.05, 0], rot: [0, 0, k * -0.2], k: 0.14 });
        q.cyl(0.045, 0.06, 2.1, l.metal, { at: [k * 0.55, 3.1, -0.85], rot: [-0.2, 0, k * -0.16], n: 5 });
      });
      s.box(0.72, 0.5, 0.05, t, { at: [0.98, 4, -1.03], k: 0.02, glow: 0.35 });
    },
  },
  tormenta: {
    legs: 'ave', hip: 3, spread: 1, thick: 0.85, main: 0x24566b, second: 0xe07a2f, metal: 0x333b49, glow: 0xffa35c, arm: 1.6, armY: 0.95,
    body(s, l, t) {
      s.box(2.1, 1.35, 2.1, l.main, { at: [0, 0.95, 0], tx: 0.85, tz: 0.85, k: 0.22 });
      s.box(1.3, 0.75, 0.9, l.metal, { at: [0, 0.9, 1.2], tx: 0.75, k: 0.14 });
      s.box(1, 0.16, 0.12, l.glow, { at: [0, 1.02, 1.62], glow: 1.7 });
      // Dos cajones de misiles inclinados hacia atrás.
      s.pair((q, k) => {
        q.box(1.5, 1.65, 2, l.second, { at: [k * 1.02, 2.65, -0.35], rot: [-0.28, 0, 0], k: 0.14 });
        q.box(1.32, 1.42, 0.12, DARK, { at: [k * 1.02, 2.94, 0.63], rot: [-0.28, 0, 0], k: 0.04 });
        for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) {
          q.cone(0.15, 0.34, (x + y) % 2 ? l.glow : BONE, {
            at: [k * 1.02 + (x - 1) * 0.42, 2.98 + (y - 1) * 0.42, 0.78 + (y - 1) * 0.12], rot: [Math.PI / 2 - 0.28, 0, 0], n: 6, glow: (x + y) % 2 ? 0.35 : 0,
          });
        }
        q.box(0.16, 1.3, 1.5, t, { at: [k * 1.82, 2.65, -0.35], rot: [-0.28, 0, 0], k: 0.05, glow: 0.25 });
        q.cyl(0.2, 0.2, 0.9, l.metal, { at: [k * 0.9, 1.75, -0.2], n: 7 });
      });
      s.box(0.55, 1.5, 1.5, l.metal, { at: [0, 2.3, -0.5], k: 0.1 });
    },
  },
  nomada: {
    legs: 'humano', hip: 2.95, spread: 0.85, thick: 0.85, main: 0xc7a873, second: 0x2f6f74, metal: 0x4a4644, glow: 0x8ff0e0, arm: 1.7, armY: 1.45,
    body(s, l, t) {
      s.box(1.5, 0.8, 1.2, l.metal, { at: [0, 0.3, 0], k: 0.12 });
      s.box(2.15, 1.7, 1.6, l.main, { at: [0, 1.5, 0], tx: 1.12, k: 0.24 });
      s.box(1.2, 0.62, 0.3, l.second, { at: [0, 1.75, 0.85], k: 0.08 });
      s.box(0.9, 0.2, 0.2, l.glow, { at: [0, 1.75, 1.01], glow: 1.2 });
      // Cabeza con ala, como un sombrero de chapa.
      s.cyl(0.42, 0.5, 0.6, l.metal, { at: [0, 2.7, 0.05], n: 9 });
      s.box(0.6, 0.13, 0.2, l.glow, { at: [0, 2.7, 0.48], glow: 1.5 });
      s.cyl(0.55, 1.12, 0.26, l.second, { at: [0, 3.08, 0], n: 11 });
      s.cyl(0.38, 0.55, 0.42, l.second, { at: [0, 3.35, 0], n: 11 });
      // Mochila, rollo de lona y farol.
      s.box(1.6, 1.6, 0.85, 0x7a5a3a, { at: [0, 1.5, -1.15], k: 0.18 });
      s.cyl(0.36, 0.36, 2.3, BONE, { at: [0, 2.6, -1.15], rot: [0, 0, Math.PI / 2], n: 9 });
      for (const x of [-0.7, 0.7]) s.cyl(0.39, 0.39, 0.16, 0x7a5a3a, { at: [x, 2.6, -1.15], rot: [0, 0, Math.PI / 2], n: 9 });
      s.ball(0.2, l.glow, { at: [0.95, 1.1, -1.35], glow: 1.1, detail: 1 });
      s.pair((q, k) => {
        q.box(1.05, 0.85, 1.35, l.second, { at: [k * 1.6, 2.2, 0], rot: [0, 0, k * -0.22], tx: 0.75, k: 0.2 });
        q.box(0.75, 0.13, 1.1, t, { at: [k * 1.7, 2.66, 0], rot: [0, 0, k * -0.22], k: 0.04, glow: 0.25 });
      });
    },
  },
  boticario: {
    legs: 'humano', hip: 2.8, spread: 0.85, thick: 0.8, main: 0x6b4a3a, second: 0x9fcfa8, metal: 0x3f3d44, glow: 0x7dffa0, arm: 1.6, armY: 1.4,
    body(s, l, t) {
      s.box(1.5, 0.7, 1.2, l.metal, { at: [0, 0.25, 0], k: 0.12 });
      s.box(1.95, 1.9, 1.5, l.main, { at: [0, 1.5, 0], tx: 0.9, k: 0.24 });
      s.box(1.2, 1.7, 0.14, l.second, { at: [0, 1.25, 0.82], tx: 0.75, k: 0.05 });
      // Máscara de pico y sombrero.
      s.ball(0.52, BONE, { at: [0, 2.85, 0.05], detail: 1 });
      s.cone(0.32, 1.25, BONE, { at: [0, 2.68, 0.85], rot: [Math.PI / 2 + 0.3, 0, 0], n: 7 });
      s.cyl(0.95, 0.95, 0.11, DARK, { at: [0, 3.2, 0], rot: [-0.08, 0, 0], n: 12 });
      s.cyl(0.46, 0.52, 0.62, DARK, { at: [0, 3.5, -0.03], rot: [-0.08, 0, 0], n: 10 });
      // Frascos a la espalda.
      s.box(2.3, 0.35, 1.05, BRASS, { at: [0, 0.75, -1.2], k: 0.09 });
      for (const [x, h] of [[-0.72, 2.1], [0, 2.7], [0.72, 1.8]]) {
        s.cyl(0.3, 0.3, h, l.glow, { at: [x, 0.95 + h / 2, -1.25], n: 9, glow: 0.4 });
        s.cyl(0.36, 0.36, 0.2, BRASS, { at: [x, 0.98 + h, -1.25], n: 9 });
      }
      s.pair((q, k) => {
        q.ball(0.17, l.glow, { at: [k * 0.27, 2.98, 0.45], glow: 1.6, detail: 1 });
        q.box(0.85, 0.95, 1.2, l.main, { at: [k * 1.45, 1.95, 0], rot: [0, 0, k * -0.18], tx: 0.7, k: 0.18 });
        q.box(0.13, 0.62, 0.62, t, { at: [k * 1.86, 1.95, 0], rot: [0, 0, k * -0.05], k: 0.04, glow: 0.4 });
      });
    },
  },
  pescador: {
    legs: 'humano', hip: 2.75, spread: 0.95, thick: 0.95, main: 0x27405e, second: 0xb65a34, metal: 0x4b4d52, glow: 0xffdf8c, arm: 1.75, armY: 1.4,
    body(s, l, t) {
      s.box(1.7, 0.8, 1.3, l.metal, { at: [0, 0.3, 0], k: 0.12 });
      s.box(2.2, 1.8, 1.8, l.main, { at: [0, 1.5, 0], tx: 1.05, k: 0.28 });
      s.box(1.6, 0.22, 0.2, l.second, { at: [0, 1.1, 0.95], k: 0.05 });
      // Escafandra de buzo.
      s.ball(0.72, BRASS, { at: [0, 2.85, 0.1], detail: 2 });
      s.cyl(0.46, 0.46, 0.22, l.metal, { at: [0, 2.85, 0.72], rot: [Math.PI / 2, 0, 0], n: 10 });
      s.cyl(0.35, 0.35, 0.26, l.glow, { at: [0, 2.85, 0.74], rot: [Math.PI / 2, 0, 0], n: 10, glow: 1 });
      s.cyl(0.82, 0.9, 0.24, BRASS, { at: [0, 2.35, 0.05], n: 12 });
      // Grúa con el arpón y su carrete.
      s.box(0.36, 3.1, 0.4, l.second, { at: [-0.75, 3, -1.05], rot: [-0.32, 0, 0], k: 0.07 });
      s.box(0.3, 0.3, 2.9, l.second, { at: [-0.75, 4.6, 0], rot: [0.12, 0, 0], k: 0.06 });
      s.cyl(0.02, 0.02, 0.95, BONE, { at: [-0.75, 3.95, 1.3], n: 4 });
      s.ring(0.3, 0.09, l.metal, { at: [-0.75, 3.35, 1.3], rot: [0, Math.PI / 2, 0], arc: 4.4, n: 10 });
      s.cyl(0.56, 0.56, 0.62, l.metal, { at: [0.6, 1.9, -1.25], rot: [0, 0, Math.PI / 2], n: 11 });
      s.cyl(0.4, 0.4, 0.75, BONE, { at: [0.6, 1.9, -1.25], rot: [0, 0, Math.PI / 2], n: 11 });
      s.pair((q, k) => {
        q.box(1.1, 0.95, 1.5, l.second, { at: [k * 1.65, 2.1, 0], rot: [0, 0, k * -0.26], tx: 0.72, k: 0.22 });
        q.box(0.8, 0.14, 1.2, t, { at: [k * 1.77, 2.6, 0], rot: [0, 0, k * -0.26], k: 0.04, glow: 0.25 });
      });
    },
  },
};

/* ---------------- Armas ---------------- */
interface GunModel { build: (s: Sculpt) => void; muzzle: number }
const GUNS: Record<WeaponId, GunModel> = {
  repetidora: { muzzle: 1.95, build(s) {
    s.box(0.5, 0.58, 1.1, 0x4b4d5c, { at: [0, 0, 0.1], k: 0.09 });
    s.cyl(0.36, 0.36, 0.4, BRASS, { at: [0, -0.42, 0.05], rot: [0, 0, Math.PI / 2], n: 9 });
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; s.cyl(0.055, 0.055, 1.3, 0x2b2b38, { at: [Math.cos(a) * 0.15, Math.sin(a) * 0.15, 1.25], rot: [Math.PI / 2, 0, 0], n: 5 }); }
    s.cyl(0.24, 0.24, 0.14, BRASS, { at: [0, 0, 1.75], rot: [Math.PI / 2, 0, 0], n: 9 });
  } },
  arco: { muzzle: 1.75, build(s) {
    s.box(0.5, 0.5, 1.2, 0x3f4659, { at: [0, 0, 0.15], tx: 0.8, k: 0.1 });
    s.cyl(0.17, 0.17, 1.3, 0x62e6ff, { at: [0, 0, 1.05], rot: [Math.PI / 2, 0, 0], n: 7, glow: 0.75 });
    for (const z of [0.75, 1.1, 1.45]) s.ring(0.29, 0.065, BRASS, { at: [0, 0, z], n: 10 });
    s.pair((q, k) => { q.box(0.09, 0.2, 1.2, BRASS, { at: [k * 0.3, 0.12, 1.15], rot: [0, k * -0.08, 0], k: 0.03 }); });
  } },
  dispersor: { muzzle: 1.5, build(s) {
    s.box(0.72, 0.6, 1.1, 0x5a3a2e, { at: [0, 0, 0], k: 0.1 });
    s.pair((q, k) => { q.cyl(0.27, 0.2, 1.05, 0x363641, { at: [k * 0.21, 0.03, 0.98], rot: [Math.PI / 2, 0, 0], n: 8 }); });
    s.box(0.85, 0.16, 0.24, BRASS, { at: [0, 0, 0.75], k: 0.04 });
  } },
  avispero: { muzzle: 0.95, build(s) {
    s.box(0.95, 0.95, 1.5, 0x7b3b2c, { at: [0, 0.1, 0.1], k: 0.1 });
    s.box(0.8, 0.8, 0.1, DARK, { at: [0, 0.1, 0.87], k: 0.03 });
    s.pair((q, k) => { for (const y of [-0.1, 0.3]) q.cone(0.14, 0.3, 0xffa35c, { at: [k * 0.2, y, 0.95], rot: [Math.PI / 2, 0, 0], n: 6, glow: 0.3 }); });
  } },
  aguja: { muzzle: 3.15, build(s) {
    s.box(0.46, 0.6, 1.4, 0x3c3a58, { at: [0, 0, -0.05], tx: 0.7, k: 0.1 });
    s.box(0.14, 0.26, 2.7, 0x55566a, { at: [0, 0.12, 1.75], tz: 1, k: 0.04 });
    s.box(0.14, 0.14, 2.5, 0x55566a, { at: [0, -0.16, 1.65], k: 0.04 });
    s.box(0.06, 0.09, 2.4, 0xc9a2ff, { at: [0, -0.02, 1.7], glow: 1.1, k: 0.01 });
    s.cyl(0.14, 0.14, 0.7, BRASS, { at: [0, 0.46, 0.05], rot: [Math.PI / 2, 0, 0], n: 7 });
  } },
  canon: { muzzle: 2.25, build(s) {
    s.box(0.78, 0.78, 1.15, 0x4a4b55, { at: [0, 0, 0], k: 0.14 });
    s.cyl(0.26, 0.34, 1.65, 0x33343f, { at: [0, 0, 1.3], rot: [Math.PI / 2, 0, 0], n: 9 });
    s.cyl(0.38, 0.38, 0.34, BRASS, { at: [0, 0, 2.08], rot: [Math.PI / 2, 0, 0], n: 9 });
  } },
  mortero: { muzzle: 1.35, build(s) {
    s.box(0.8, 0.5, 1, 0x4d463f, { at: [0, -0.1, 0], k: 0.1 });
    s.cyl(0.46, 0.38, 1.6, 0x383a44, { at: [0, 0.45, 0.42], rot: [Math.PI / 3.6, 0, 0], n: 10 });
    s.cyl(0.53, 0.53, 0.22, BRASS, { at: [0, 0.96, 0.8], rot: [Math.PI / 3.6, 0, 0], n: 10 });
  } },
  soplete: { muzzle: 1.7, build(s) {
    s.box(0.5, 0.5, 1.1, 0x4b3f3b, { at: [0, 0, 0.1], k: 0.1 });
    s.cyl(0.3, 0.3, 1.15, 0xa8512f, { at: [0, 0.46, -0.1], rot: [Math.PI / 2, 0, 0], n: 9 });
    s.cyl(0.15, 0.2, 0.75, 0x33343f, { at: [0, 0, 0.95], rot: [Math.PI / 2, 0, 0], n: 7 });
    s.cyl(0.33, 0.17, 0.42, BRASS, { at: [0, 0, 1.45], rot: [Math.PI / 2, 0, 0], n: 8 });
    s.ball(0.12, 0xff8a2b, { at: [0, 0, 1.55], glow: 1.5, detail: 0 });
  } },
};

/* ---------------- Robot articulado ---------------- */
interface Leg {
  group: THREE.Group; thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group;
  l1: number; l2: number; phase: number; home: THREE.Vector3; down: boolean;
}
export interface Gun { node: THREE.Group; muzzle: THREE.Vector3; recoil: number; group: 0 | 1 }

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, build: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = build()));
  return g;
}

export class RobotView {
  readonly def: RobotDef;
  readonly root = new THREE.Group();
  readonly hips = new THREE.Group();
  readonly torso = new THREE.Group();
  readonly guns: Gun[] = [];
  readonly mat: PaintMaterial;
  readonly smoke: [number, number, number][];
  private look: Look;
  private legs: Leg[] = [];
  private legYaw = 0;
  private phase = 0;
  private bob = 0;
  private tilt = new THREE.Vector2();
  private air = 0;
  /** Se llama en cada pisada, con la posición en el mundo. */
  onStep: ((x: number, z: number) => void) | null = null;

  constructor(id: string, loadoutIdx: 0 | 1, team: number) {
    const def = ROBOT_BY_ID[id], l = LOOKS[def.id];
    this.def = def; this.look = l; this.smoke = l.smoke ?? [];
    this.mat = paintMaterial({ scale: 0.3, rim: 0.75, strokes: 0.8 });
    const mesh = (key: string, build: (s: Sculpt) => void) => {
      const g = cached(key, () => { const s = new Sculpt(); build(s); return s.geometry(); });
      const m = new THREE.Mesh(g, this.mat);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    this.root.add(this.hips);
    this.hips.add(this.torso);
    this.torso.add(mesh(`${id}:${team}`, (s) => l.body(s, l, team)));
    this.hips.position.y = l.hip;

    // Patas.
    const n = l.legs === 'arana' ? 4 : 2, k = l.thick;
    const reach = l.hip * (l.legs === 'arana' ? 1.35 : 1.1);
    const l1 = reach * (l.legs === 'ave' ? 0.47 : 0.5), l2 = reach - l1;
    if (n === 2) {
      this.hips.add(mesh(`${id}:pelvis`, (s) => {
        s.box(l.spread * 1.7, k * 0.9, k * 1.1, l.metal, { at: [0, -0.1, 0], k: 0.12 * k });
        s.cyl(k * 0.42, k * 0.42, l.spread * 2 + k * 0.5, BRASS, { at: [0, -0.1, 0], rot: [0, 0, Math.PI / 2], n: 9 });
      }));
    }
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? -1 : 1, front = i < 2 ? 1 : -1;
      const leg: Leg = {
        group: new THREE.Group(), thigh: new THREE.Group(), shin: new THREE.Group(), foot: new THREE.Group(),
        l1, l2, phase: n === 2 ? i * 0.5 : (i === 0 || i === 3 ? 0 : 0.5), down: true,
        home: n === 2 ? new THREE.Vector3(side * l.spread, 0, 0) : new THREE.Vector3(side * l.spread * 1.35, 0, front * l.spread * 1.15),
      };
      leg.group.position.set(side * l.spread * (n === 2 ? 1 : 0.55), -0.1, n === 2 ? 0 : front * 0.95);
      leg.thigh.add(mesh(`${id}:muslo`, (s) => {
        s.box(k * 0.72, l1 * 0.95, k * 0.8, l.main, { at: [0, -l1 * 0.48, 0], tx: 1.25, tz: 1.3, k: 0.1 * k });
        s.box(k * 0.5, l1 * 0.5, k * 0.2, l.second, { at: [0, -l1 * 0.42, k * 0.46], k: 0.05 * k });
      }));
      leg.shin.position.y = -l1;
      leg.shin.add(mesh(`${id}:canilla`, (s) => {
        s.cyl(k * 0.36, k * 0.36, k * 0.84, BRASS, { rot: [0, 0, Math.PI / 2], n: 9 });
        s.box(k * 0.58, l2 * 0.88, k * 0.62, l.metal, { at: [0, -l2 * 0.48, 0], tx: 1.2, tz: 1.35, k: 0.08 * k });
        s.box(k * 0.64, l2 * 0.52, k * 0.26, l.main, { at: [0, -l2 * 0.38, k * 0.34], tx: 1.12, k: 0.06 * k });
      }));
      leg.foot.position.y = -l2;
      leg.foot.add(mesh(`${id}:pie`, (s) => {
        s.box(k * 0.95, k * 0.42, k * 1.55, l.metal, { at: [0, -0.02, k * 0.22], tx: 0.72, tz: 0.62, k: 0.08 * k });
        if (l.legs === 'ave') s.pair((q, sd) => { q.box(k * 0.3, k * 0.28, k * 0.95, BRASS, { at: [sd * k * 0.36, -k * 0.06, k * 1.05], rot: [0, sd * 0.25, 0], tz: 0.5, k: 0.05 * k }); });
        else s.box(k * 0.85, k * 0.3, k * 0.42, BRASS, { at: [0, -k * 0.03, k * 1], k: 0.06 * k });
      }));
      leg.shin.add(leg.foot); leg.thigh.add(leg.shin); leg.group.add(leg.thigh); this.hips.add(leg.group);
      this.legs.push(leg);
    }

    // Armas: la misma distribución que usa el servidor para saber de dónde sale el tiro.
    const lo = def.loadouts[loadoutIdx];
    const list = [lo.primary, lo.secondary].flatMap((m, g) => Array.from({ length: m.count }, () => ({ w: m.weapon, g: g as 0 | 1 })));
    const size = 0.62 + def.radius * 0.2;
    list.forEach((e, i) => {
      const node = new THREE.Group();
      const side = i % 2 ? -1 : 1, low = i < 2;
      node.position.set(side * (low ? l.arm + 0.42 * size : l.arm * 0.72), low ? l.armY : l.armY + 1.75, low ? 0.35 : -0.15);
      node.scale.setScalar(low ? size : size * 0.92);
      node.add(mesh(`arma:${e.w}`, (s) => {
        GUNS[e.w].build(s);
        s.cyl(0.24, 0.24, 0.8, 0x3b3f4d, { rot: [0, 0, Math.PI / 2], n: 7 });
      }));
      this.torso.add(node);
      this.guns.push({ node, muzzle: new THREE.Vector3(0, 0, GUNS[e.w].muzzle), recoil: 0, group: e.g });
    });
  }

  /** Boca del cañón en el mundo. `mount` es el índice dentro de su grupo. */
  muzzleOf(group: number, mount: number, out: THREE.Vector3): THREE.Vector3 {
    const own = this.guns.filter((g) => g.group === group);
    const g = own[mount % own.length];
    return g ? g.node.localToWorld(out.copy(g.muzzle)) : this.torso.getWorldPosition(out);
  }
  kick(group: number, mount: number) {
    const own = this.guns.filter((g) => g.group === group);
    const g = own[mount % own.length];
    if (!g) return;
    g.recoil = Math.min(1, g.recoil + 0.55);
  }

  /** `aim`: hacia dónde inclinar los cañones, en radianes. */
  update(dt: number, s: { x: number; y: number; z: number; yaw: number; vx: number; vz: number; air: boolean; aim?: number }) {
    const l = this.look, speed = Math.hypot(s.vx, s.vz);
    this.root.position.set(s.x, s.y, s.z);
    // La cadera mira hacia donde camina; si va para atrás, camina de espaldas.
    let dir = 1, want = this.legYaw;
    if (speed > 0.6) {
      want = Math.atan2(s.vx, s.vz);
      if (Math.abs(wrapAngle(want - s.yaw)) > 1.85) { want += Math.PI; dir = -1; }
    } else if (Math.abs(wrapAngle(s.yaw - this.legYaw)) > 0.9) want = s.yaw;
    this.legYaw = wrapAngle(this.legYaw + wrapAngle(want - this.legYaw) * Math.min(1, dt * 8));
    this.hips.rotation.y = this.legYaw;
    this.torso.rotation.y = wrapAngle(s.yaw - this.legYaw);

    const stride = l.hip * 1.05 + speed * 0.09;
    this.phase += (speed * dt * dir) / (stride * 1.65);
    const walk = clamp(speed / 5, 0, 1);
    this.air += ((s.air ? 1 : 0) - this.air) * Math.min(1, dt * 10);
    const bobT = walk * Math.abs(Math.sin(this.phase * Math.PI * 2)) * l.hip * 0.045 - (1 - walk) * l.hip * 0.03;
    this.bob += (bobT - this.bob) * Math.min(1, dt * 14);
    this.hips.position.y = l.hip * 0.97 + this.bob;
    // Inclinación hacia el movimiento.
    const fx = Math.sin(this.legYaw), fz = Math.cos(this.legYaw);
    const f = (s.vx * fx + s.vz * fz) * 0.009;
    this.tilt.x += (f - this.tilt.x) * Math.min(1, dt * 6);
    this.torso.rotation.x = this.tilt.x;
    this.torso.rotation.z = Math.sin(this.phase * Math.PI * 2) * 0.03 * walk;

    for (const leg of this.legs) {
      const c = (((this.phase + leg.phase) % 1) + 1) % 1;
      const STANCE = 0.58;
      let z: number, y = 0;
      if (c < STANCE) z = (0.5 - c / STANCE) * stride;
      else {
        const u = (c - STANCE) / (1 - STANCE);
        z = (-0.5 + u * u * (3 - 2 * u)) * stride;
        y = Math.sin(u * Math.PI) * l.hip * 0.24;
      }
      const down = c < STANCE;
      if (down && !leg.down && walk > 0.3 && this.air < 0.2 && this.onStep) {
        this.onStep(s.x + fx * z + fz * leg.home.x, s.z + fz * z - fx * leg.home.x);
      }
      leg.down = down;
      const ankle = l.thick * 0.22;
      const tx = leg.home.x, tz = leg.home.z + z * walk + (this.legs.length === 2 ? (leg.home.x > 0 ? 0.12 : -0.12) * l.hip * (1 - walk) : 0);
      const ty = y * walk + ankle + this.air * l.hip * 0.28;
      this.solve(leg, tx, ty - this.hips.position.y, tz - this.air * 0.3 * l.hip);
    }
    const pitch = s.aim ?? 0;
    for (const g of this.guns) {
      g.recoil = Math.max(0, g.recoil - dt * 6);
      g.node.rotation.x += (-pitch - g.node.rotation.x) * Math.min(1, dt * 12);
      g.node.children[0].position.z = -g.recoil * 0.4;
    }
  }
  /** Cinemática inversa de dos huesos en el plano de la pata. */
  private solve(leg: Leg, x: number, y: number, z: number) {
    const gx = x - leg.group.position.x, gy = y - leg.group.position.y, gz = z - leg.group.position.z;
    let fwd = gz;
    if (this.look.legs === 'arana') {
      leg.group.rotation.y = Math.atan2(gx, gz);
      fwd = Math.hypot(gx, gz);
    } else leg.group.rotation.z = Math.atan2(gx, -gy);
    const { l1, l2 } = leg;
    const d = clamp(Math.hypot(fwd, gy), Math.abs(l1 - l2) + 0.05, l1 + l2 - 0.01);
    const base = Math.atan2(-fwd, -gy);
    const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const b = Math.acos(clamp((l2 * l2 + d * d - l1 * l1) / (2 * l2 * d), -1, 1));
    const bend = this.look.legs === 'ave' ? -1 : 1;
    const th = base - bend * a, sh = base + bend * b;
    leg.thigh.rotation.x = th;
    leg.shin.rotation.x = sh - th;
    leg.foot.rotation.x = -sh;
  }
  dispose() { this.mat.dispose(); this.root.removeFromParent(); }
}
export const weaponColor = (w: WeaponId) => WEAPONS[w].color;
