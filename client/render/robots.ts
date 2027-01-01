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
import { heatable, paintMaterial } from './paint.ts';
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
export interface Gun { node: THREE.Group; muzzle: THREE.Vector3; recoil: number; group: 0 | 1; barrel: THREE.Object3D | null; rate: number;
  /** Calor del caño de 0 a 1, si se pone al rojo, y segundos desde el último tiro. */
  heat: number; hot: boolean; idle: number;
  /** Cuánto se tuerce con este tiro. */
  twist: number;
  weapon: WeaponId;
  /** Ya sonó la carga de este tiro. */
  charged: boolean;
}
const MUZZLE_TIME = 0.07;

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
  /** Mallas que pueden recibir marcas. */
  readonly pieces: THREE.Mesh[] = [];
  /** Estado que miran las marcas: el robot ya no existe, o está traslúcido. */
  gone = false; faded = false;
  private extra: PaintMaterial[] = [];
  /** Sacudida del torso por golpes y por los propios tiros: posición y velocidad. */
  private jolt = { x: 0, z: 0, vx: 0, vz: 0 };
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
    const torsoMat = paintMaterial({ scale: 0.3, rim: 0.7, strokes: 0.62, robot: true, arms: true, share: this.mat.paint });
    torsoMat.paint.uHand.value.set(...l.hands);
    this.extra.push(torsoMat);
    const mesh = (key: string, build: (s: Forge) => void, mat = this.mat) => {
      const g = cached(key, () => { const s = new Forge(); build(s); return s.geometry(); });
      const m = new THREE.Mesh(g, mat);
      m.castShadow = m.receiveShadow = true;
      this.pieces.push(m);
      return m;
    };
    this.root.add(this.hips);
    this.hips.add(this.torso);
    this.torso.add(mesh(`${id}:torso`, l.body, torsoMat));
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
      if (gun.spin) {
        const { build, at } = gun.spin;
        barrel = new THREE.Mesh(cached(`arma:${e.w}:giro`, () => { const s = new Forge(); build(s); return heatable(s.geometry()); }), this.mat);
        // No entra en `pieces`: gira, y una marca de bala daría vueltas con él.
        barrel.castShadow = barrel.receiveShadow = true; barrel.position.set(...at); body.add(barrel);
      }
      this.torso.add(node);
      this.guns.push({ node, muzzle: new THREE.Vector3(0, 0, gun.muzzle), recoil: 0, group: e.g, barrel, rate: 0, heat: 0, hot: !!barrel, idle: 9, twist: 0, weapon: e.w, charged: true });
    });
  }

  gunAt(group: number, mount: number): Gun | undefined {
    let n = 0;
    for (const g of this.guns) if (g.group === group) n++;
    let k = n ? mount % n : 0;
    for (const g of this.guns) if (g.group === group && k-- === 0) return g;
    return undefined;
  }
  /** Boca del cañón en el mundo. `mount` es el índice dentro de su grupo. */
  muzzleOf(group: number, mount: number, out: THREE.Vector3): THREE.Vector3 {
    const g = this.gunAt(group, mount);
    return g ? g.node.localToWorld(out.copy(g.muzzle)) : this.torso.getWorldPosition(out);
  }
  /** `power`: retroceso respecto de un tiro común. */
  kick(group: number, mount: number, power = 1) {
    const g = this.gunAt(group, mount);
    if (!g) return;
    g.recoil = Math.min(Math.max(1, power * 0.8), g.recoil + (g.hot ? 0.75 : 0.55) * power);
    g.twist = Math.random() - 0.5;
    g.rate = 26; g.idle = 0; g.charged = false;
    if (g.hot) g.heat = Math.min(1, g.heat + 0.04);
    this.life.fire = 1;
    const side = Math.sign(g.node.position.x);
    this.shove(-0.16 * power, side * 0.07 * power);
  }
  /** Empujón al torso, en su propio espacio: `x` lo inclina hacia adelante y `z` hacia el costado. Sólo se ve. */
  shove(x: number, z: number) { this.jolt.vx += x; this.jolt.vz += z; }
  /** Un golpe que llega viajando en `dir`. */
  struck(dir: { x: number; z: number }, k: number) {
    const s = Math.sin(this.lastYaw), c = Math.cos(this.lastYaw);
    this.shove((dir.x * s + dir.z * c) * k, -(dir.x * c - dir.z * s) * k);
  }
  /** Ilumina el robot con su propio fogonazo. */
  lightUp(at: THREE.Vector3, color: number, k: number) {
    const u = this.mat.paint;
    if (k < u.uMuzzle.value.w) return;
    u.uMuzzle.value.set(at.x, at.y, at.z, k); u.uMuzzleColor.value.set(color).multiplyScalar(3.2);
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
    const j = this.jolt;
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      j.vx += (-j.x * 320 - j.vx * 17) * h; j.vz += (-j.z * 320 - j.vz * 17) * h;
      j.x = clamp(j.x + j.vx * h, -0.35, 0.35); j.z = clamp(j.z + j.vz * h, -0.35, 0.35);
    }
    this.torso.rotation.x = this.tilt.x + j.x;
    this.torso.rotation.z = Math.sin(this.phase * Math.PI * 2) * (l.roll ?? 0.03) * walk + j.z;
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
    const mz = this.mat.paint.uMuzzle.value;
    mz.w = Math.max(0, mz.w - dt / MUZZLE_TIME);
    let hottest = 0;
    for (const [i, g] of this.guns.entries()) {
      g.idle += dt;
      // La ametralladora golpea y vuelve rápido; las demás, con más calma.
      g.recoil = g.hot ? g.recoil * Math.exp(-dt * 13) : Math.max(0, g.recoil - dt * (g.recoil > 0.5 ? 9 : 2.6));
      g.node.rotation.x += (-pitch - g.node.rotation.x) * Math.min(1, dt * 12);
      const body = g.node.children[0];
      body.position.z = -g.recoil * 0.42;
      if (g.hot) { body.rotation.x = -g.recoil * 0.07; body.rotation.y = g.recoil * g.twist * 0.06; g.heat = Math.max(0, g.heat - dt * 0.15); hottest = Math.max(hottest, g.heat); }
      // El brazo acompaña al arma, así no parece que se le resbala de la mano.
      if (i < 2) (i ? this.mat.paint.uArmR : this.mat.paint.uArmL).value.set(0, 0, body.position.z * g.node.scale.x).applyQuaternion(g.node.quaternion);
      if (g.barrel) { g.rate *= Math.exp(-dt * 2.2); g.barrel.rotation.z += g.rate * dt; }
    }
    this.mat.paint.uHeat.value = hottest;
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
  dispose() { this.gone = true; this.mat.dispose(); for (const m of this.extra) m.dispose(); this.root.removeFromParent(); }
}
export const weaponColor = (w: WeaponId) => WEAPONS[w].color;
