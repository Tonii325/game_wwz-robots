/**
 * El robot en movimiento: esqueleto, patas con cinemática inversa, armas y las piezas que
 * le dan vida (cabeza que mira, ojos que parpadean, alas, péndulos). Cómo es cada uno está en `looks.ts`.
 */
import * as THREE from 'three';
import { ROBOT_BY_ID } from '../../shared/robots.ts';
import type { RobotDef } from '../../shared/robots.ts';
import type { WeaponId } from '../../shared/weapons.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import { clamp, wrapAngle } from '../../shared/constants.ts';
import { paintMaterial } from './paint.ts';
import type { PaintMaterial } from './paint.ts';
import { Forge, IRON } from './forms.ts';
import { GUNS } from './guns.ts';
import { LOOKS } from './looks.ts';
import type { Life, Look, Bit } from './looks.ts';

/* ---------------- Robot articulado ---------------- */
interface Leg {
  group: THREE.Group; thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group;
  l1: number; l2: number; phase: number; home: THREE.Vector3; down: boolean;
}
export interface Gun { node: THREE.Group; muzzle: THREE.Vector3; recoil: number; group: 0 | 1; barrel: THREE.Object3D | null; rate: number }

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
  private bits: { node: THREE.Object3D; bit: Bit }[] = [];
  /** Lo que las piezas sueltas necesitan saber para moverse. Cada robot arranca en otro momento, así no respiran a coro. */
  private life: Life = { t: Math.random() * 50, dt: 0, walk: 0, speed: 0, air: 0, fire: 0, look: 0, nod: 0, blink: 1, turn: 0, still: 0 };
  private nextBlink = 2;
  private nextLook = 1;
  private lookTo = [0, 0];
  private lastYaw = 0;
  /** Se llama en cada pisada, con la posición en el mundo. */
  onStep: ((x: number, z: number) => void) | null = null;

  constructor(id: string, loadoutIdx: 0 | 1, team: number) {
    const def = ROBOT_BY_ID[id], l = LOOKS[def.id];
    this.def = def; this.look = l; this.smoke = l.smoke ?? [];
    this.mat = paintMaterial({ scale: 0.3, rim: 0.7, strokes: 0.62, robot: true });
    this.mat.paint.uTeam.value.set(team);
    const mesh = (key: string, build: (s: Forge) => void) => {
      const g = cached(key, () => { const s = new Forge(); build(s); return s.geometry(); });
      const m = new THREE.Mesh(g, this.mat);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    this.root.add(this.hips);
    this.hips.add(this.torso);
    this.torso.add(mesh(`${id}:torso`, l.body));
    this.hips.position.y = l.hip;
    l.bits?.forEach((bit, i) => {
      const node = new THREE.Group();
      node.position.set(...bit.at);
      if (bit.rot) node.rotation.set(...bit.rot);
      node.add(mesh(`${id}:pieza${i}`, bit.build));
      (bit.on === undefined ? this.torso : this.bits[bit.on].node).add(node);
      this.bits.push({ node, bit });
    });

    // Patas.
    const n = l.legs === 'arana' ? 4 : 2;
    // Apenas más larga que la distancia al piso: la pata queda flexionada, no agachada.
    const reach = n === 4 ? l.hip * 1.35 : (l.hip * 0.97 - 0.1 - l.ankle) * (l.reach ?? (l.legs === 'ave' ? 1.16 : 1.09));
    const l1 = reach * (l.legs === 'ave' ? 0.47 : 0.5), l2 = reach - l1;
    if (l.pelvis) this.hips.add(mesh(`${id}:pelvis`, l.pelvis));
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? -1 : 1, front = i < 2 ? 1 : -1;
      const leg: Leg = {
        group: new THREE.Group(), thigh: new THREE.Group(), shin: new THREE.Group(), foot: new THREE.Group(),
        l1, l2, phase: n === 2 ? i * 0.5 : (i === 0 || i === 3 ? 0 : 0.5), down: true,
        home: n === 2 ? new THREE.Vector3(side * l.spread * (l.stance ?? 1), 0, 0) : new THREE.Vector3(side * l.spread * 1.35, 0, front * l.spread * 1.15),
      };
      leg.group.position.set(side * l.spread * (n === 2 ? 1 : 0.55), -0.1, n === 2 ? 0 : front * 0.95);
      // La derecha es el espejo de la izquierda, así las piezas de afuera quedan afuera.
      leg.thigh.add(mesh(`${id}:muslo${side}`, (s) => l.thigh(s, l1, side)));
      leg.shin.position.y = -l1;
      leg.shin.add(mesh(`${id}:canilla${side}`, (s) => l.shin(s, l2, side)));
      leg.foot.position.y = -l2;
      leg.foot.add(mesh(`${id}:pie${side}`, (s) => l.foot(s, side)));
      leg.shin.add(leg.foot); leg.thigh.add(leg.shin); leg.group.add(leg.thigh); this.hips.add(leg.group);
      this.legs.push(leg);
    }

    // Armas: dos en los brazos y, si hay una tercera, montada arriba.
    const lo = def.loadouts[loadoutIdx];
    const list = [lo.primary, lo.secondary].flatMap((m, g) => Array.from({ length: m.count }, () => ({ w: m.weapon, g: g as 0 | 1 })));
    const size = 0.62 + def.radius * 0.2;
    list.forEach((e, i) => {
      const node = new THREE.Group(), low = i < 2, [x, y, z] = low ? l.hands : l.top ?? l.hands;
      node.position.set(i === 1 ? -x : x, y, z);
      node.scale.setScalar(low ? size : size * 0.95);
      const gun = GUNS[e.w], body = mesh(`arma:${e.w}`, (s) => { gun.build(s); s.cyl(0.26, 0.26, 0.9, IRON, { rot: [0, 0, Math.PI / 2], n: 9 }); });
      node.add(body);
      let barrel: THREE.Object3D | null = null;
      if (gun.spin) { barrel = mesh(`arma:${e.w}:giro`, gun.spin.build); barrel.position.set(...gun.spin.at); body.add(barrel); }
      this.torso.add(node);
      this.guns.push({ node, muzzle: new THREE.Vector3(0, 0, gun.muzzle), recoil: 0, group: e.g, barrel, rate: 0 });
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
    g.rate = 26;
    this.life.fire = 1;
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
    const bobT = walk * Math.abs(Math.sin(this.phase * Math.PI * 2)) * l.hip * 0.045 - (1 - walk) * l.hip * (0.03 + 0.008 * Math.sin(this.life.t * 1.7));
    this.bob += (bobT - this.bob) * Math.min(1, dt * 14);
    this.hips.position.y = l.hip * 0.97 + this.bob;
    // Inclinación hacia el movimiento.
    const fx = Math.sin(this.legYaw), fz = Math.cos(this.legYaw);
    const f = (s.vx * fx + s.vz * fz) * 0.009;
    this.tilt.x += (f - this.tilt.x) * Math.min(1, dt * 6);
    this.torso.rotation.x = this.tilt.x;
    this.torso.rotation.z = Math.sin(this.phase * Math.PI * 2) * (l.roll ?? 0.03) * walk;
    this.live(dt, s, speed, walk);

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
      const ankle = l.ankle;
      const tx = leg.home.x, tz = leg.home.z + z * walk + (this.legs.length === 2 ? (leg.home.x > 0 ? 0.12 : -0.12) * l.hip * (1 - walk) : 0);
      const ty = y * walk + ankle + this.air * l.hip * 0.28;
      this.solve(leg, tx, ty - this.hips.position.y, tz - this.air * 0.3 * l.hip);
    }
    const pitch = s.aim ?? 0;
    for (const g of this.guns) {
      g.recoil = Math.max(0, g.recoil - dt * 6);
      g.node.rotation.x += (-pitch - g.node.rotation.x) * Math.min(1, dt * 12);
      g.node.children[0].position.z = -g.recoil * 0.4;
      if (g.barrel) { g.rate *= Math.exp(-dt * 2.2); g.barrel.rotation.z += g.rate * dt; }
    }
  }
  /** Respiración, parpadeo, mirada y viento: lo que hace que parezca alguien y no algo. */
  private live(dt: number, s: { yaw: number; vx: number; vz: number }, speed: number, walk: number) {
    const a = this.life, ease = (k: number) => 1 - Math.exp(-dt * k);
    a.t += dt; a.dt = dt; a.walk = walk; a.speed = speed; a.air = this.air;
    a.fire = Math.max(0, a.fire - dt * 2.5);
    const spin = clamp(wrapAngle(s.yaw - this.lastYaw) / Math.max(dt, 1e-3), -4, 4);
    this.lastYaw = s.yaw;
    a.turn += (spin - a.turn) * ease(6);
    a.still = walk < 0.1 && a.fire === 0 ? a.still + dt : 0;
    if ((this.nextBlink -= dt) < 0) this.nextBlink = 1.6 + Math.random() * 4;
    a.blink = this.nextBlink < 0.16 ? Math.max(0.08, Math.abs(this.nextBlink - 0.08) / 0.08) : 1;
    // Quieto, mira alrededor. En movimiento o disparando, la vista va adelante.
    if ((this.nextLook -= dt) < 0) { this.nextLook = 1.2 + Math.random() * 2.6; this.lookTo = Math.random() < 0.35 ? [0, 0] : [(Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 0.3]; }
    const calm = a.still > 0.6 ? 1 : 0;
    a.look += (this.lookTo[0] * calm + clamp(a.turn * 0.14, -0.4, 0.4) - a.look) * ease(5);
    a.nod += (this.lookTo[1] * calm - a.nod) * ease(5);
    // El viento de la marcha, visto desde el torso.
    const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw), w = this.mat.paint.uWind.value;
    w.x += (clamp(-(s.vx * cs - s.vz * sn) * 0.05 - a.turn * 0.1, -0.9, 0.9) - w.x) * ease(5);
    w.y += (Math.min(0.5, speed * 0.022) + this.air * 0.45 - w.y) * ease(5);
    w.z += (clamp(-(s.vx * sn + s.vz * cs) * 0.06, -1.1, 0.7) - w.z) * ease(5);
    for (const { node, bit } of this.bits) bit.move?.(node, a, bit);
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
