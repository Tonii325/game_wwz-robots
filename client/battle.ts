/**
 * Partida del lado del cliente. El servidor manda; acá se predice el movimiento
 * propio, se suaviza el de los demás y se dibuja todo.
 */
import * as THREE from 'three';
import { BEACON_RADIUS, DT, FIRE_ARC, NO_TARGET, clamp, lerp, turnTowards, wrapAngle } from '../shared/constants.ts';
import { MODES } from '../shared/modes.ts';
import type { ModeDef } from '../shared/modes.ts';
import { ABILITIES, ROBOT_BY_ID } from '../shared/robots.ts';
import type { AbilityId, RobotDef } from '../shared/robots.ts';
import { WEAPONS } from '../shared/weapons.ts';
import type { WeaponDef } from '../shared/weapons.ts';
import { clearLine, groundAt, moveAbility, newMover, stepMover, traceMap } from '../shared/physics.ts';
import type { Mover } from '../shared/physics.ts';
import * as P from '../shared/protocol.ts';
import type { MatchState, ServerMsg, ShotEvt, SlotInfo, Snapshot, SpawnInfo } from '../shared/protocol.ts';
import { audio } from './audio.ts';
import type { Input } from './input.ts';
import { net } from './net.ts';
import { Fx, domeMesh } from './render/fx.ts';
import { RobotView } from './render/robots.ts';
import type { Stage } from './render/stage.ts';
import { hitRobot, hitWorld, newContact } from './render/surface.ts';
import { TEAM, WorldView } from './render/world.ts';
import { store } from './store.ts';
import { WEAPON_FX } from './weaponFx.ts';

/**
 * Los demás se ven con un atraso, para tener siempre dos posiciones entre las cuales
 * moverse. Se adapta a la red: corto si es pareja, más largo si llega a los saltos.
 */
const MIN_DELAY = 0.07, MAX_DELAY = 0.24;
/** Estas dependen de un blanco que valida el servidor: no se adelantan. */
const NEEDS_TARGET: AbilityId[] = ['marca', 'enjambre', 'arpon'];

interface Sample { t: number; x: number; y: number; z: number; yaw: number }
export interface Unit {
  i: number; def: RobotDef; loadout: 0 | 1; view: RobotView; ally: boolean; own: boolean;
  samples: Sample[];
  x: number; y: number; z: number; yaw: number; vx: number; vz: number;
  hp: number; shield: number; flags: number; target: number; seen: number; flash: number;
  dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null;
}
/** `sx, sy, sz`: la boca del cañón de donde salió. `ended`: ya no se dibuja, sólo espera la confirmación del servidor. */
interface Shot { owner: number; sx: number; sy: number; sz: number; ended: boolean; id: number; w: WeaponDef; x: number; y: number; z: number; vx: number; vy: number; vz: number; left: number; target: number; ox: number; oy: number; oz: number; age: number; puff: number }
export interface Popup { to: number; amount: number; t: number; x: number; y: number; z: number; shielded: boolean; dx: number }
export interface SelfHud { ammo: [number, number]; reload: [number, number]; cooldown: number }

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const touch = newContact();

export class Battle {
  readonly mode: ModeDef;
  readonly world: WorldView;
  readonly fx = new Fx();
  readonly units = new Map<number, Unit>();
  readonly you: number;
  slots = new Map<number, SlotInfo>();
  state: MatchState;
  warmup: number;
  popups: Popup[] = [];
  /** Golpes recibidos hace poco, para la marca de dirección. */
  hurts: { x: number; z: number; t: number }[] = [];
  self: SelfHud = { ammo: [-1, -1], reload: [0, 0], cooldown: 0 };
  target = NO_TARGET;
  manual = false;
  ended = false;
  /** Confirmación visual de impacto en la mira. */
  hitmark = 0;
  private lostFor = 0;
  private shots = new Map<number, Shot>();
  /** Tiros terminados, listos para volver a usarse. */
  private spare: Shot[] = [];
  private mover: Mover = newMover(0, 0, 0);
  private prev = { x: 0, y: 0, z: 0 };
  private err = { x: 0, y: 0, z: 0 };
  private pending: { seq: number; mx: number; mz: number; cast: boolean; yaw: number }[] = [];
  private seq = 0;
  private acc = 0;
  private offset: number | null = null;
  private delay = 0.1;
  /** Peor demora reciente de los datos respecto de lo habitual. */
  private jitter = 0.04;
  /** Habilidad que ya se ve en esta pantalla y el servidor todavía no confirmó. */
  private castSeq = -1;
  private castShown = -9;
  /** Gatillo local: fogonazo y sonido salen en el acto, sin esperar la ida y vuelta. */
  private trig = [{ next: 0, owed: 0, mount: 0, at: 0 }, { next: 0, owed: 0, mount: 0, at: 0 }];
  private shake = 0;
  /** Golpe seco de la cámara hacia atrás con cada tiro propio. Sólo se ve. */
  private punch = 0;
  private camDist = 14;
  private look = new THREE.Vector3();
  private orbit = 0;
  private hurtLevel = 0;
  private killer = -1;
  private stage: Stage;
  private input: Input;

  constructor(m: Extract<ServerMsg, { t: 'match' }>, stage: Stage, input: Input) {
    this.stage = stage; this.input = input;
    this.mode = MODES[m.mode];
    this.you = m.you; this.state = m.state; this.warmup = m.warmup;
    this.world = new WorldView(m.map, stage, this.mode.beacons);
    this.world.scene.add(this.fx.group);
    this.fx.load(stage.fxLoad);
    this.fx.shells.floor = (x, z, y) => groundAt(this.world.map, x, z, y);
    this.fx.shells.onBounce = (x, y, z, first) => audio.casing({ x, y, z }, first);
    // Las marcas se ubican con las piezas ya movidas en este cuadro.
    this.world.scene.onBeforeRender = () => this.fx.marks.sync();
    this.setSlots(m.slots);
    stage.scene = this.world.scene;
    stage.camera.fov = 60; stage.camera.updateProjectionMatrix();
    for (const r of m.robots) this.spawn(r, true);
    this.setState(m.state);
    const s = this.world.map.spawns[(this.team as 0 | 1) === 1 ? 1 : 0][2];
    this.look.set(s.x, 6, s.z);
    this.input.yaw = Math.atan2(-s.x, -s.z);
    this.input.onCycle = () => this.cycle();
  }
  get team() { return this.slots.get(this.you)?.team ?? 0; }
  /** Hacia dónde mira la cámara. */
  get stageYaw() { return this.input.yaw; }
  get me(): Unit | undefined { return this.units.get(this.you); }
  isAlly(i: number) { return this.slots.get(i)?.team === this.team; }
  setSlots(l: SlotInfo[]) { this.slots = new Map(l.map((s) => [s.idx, s])); }

  /* ---------------- Mensajes ---------------- */
  spawn(r: SpawnInfo, quiet = false) {
    this.remove(r.i);
    const ally = this.isAlly(r.i), own = r.i === this.you;
    const view = new RobotView(r.robot, r.loadout, ally ? TEAM.ally : TEAM.enemy);
    const def = ROBOT_BY_ID[r.robot], heavy = def.radius / 2.2;
    view.onStep = (x, z) => {
      const u = this.units.get(r.i);
      if (!u || !u.view.root.visible) return;
      audio.step({ x, z }, heavy);
      this.fx.step(x, u.y, z, heavy);
      if (own && heavy > 1.3) this.addShake(0.05);
    };
    this.world.scene.add(view.root);
    this.units.set(r.i, {
      i: r.i, def, loadout: r.loadout, view, ally, own, samples: [], x: r.x, y: r.y, z: r.z, yaw: r.yaw, vx: 0, vz: 0,
      hp: def.hp, shield: 0, flags: P.F_ALIVE, target: NO_TARGET, seen: performance.now(), flash: 0, dome: null,
    });
    if (own) {
      this.mover = newMover(r.x, r.y, r.z);
      this.prev = { x: r.x, y: r.y, z: r.z };
      this.err = { x: 0, y: 0, z: 0 };
      this.pending = []; this.castSeq = -1;
      this.trig = [{ next: 0, owed: 0, mount: 0, at: 0 }, { next: 0, owed: 0, mount: 0, at: 0 }];
      this.input.yaw = r.yaw; this.input.pitch = -0.08;
      this.target = NO_TARGET; this.killer = -1;
    }
    if (!quiet) this.fx.spawn(r.x, r.y, r.z, ally ? TEAM.ally : TEAM.enemy);
  }
  private remove(i: number) {
    const u = this.units.get(i);
    if (!u) return;
    if (u.dome) { u.dome.removeFromParent(); u.dome.geometry.dispose(); u.dome.material.dispose(); }
    u.view.dispose();
    this.units.delete(i);
  }
  kill(victim: number, killer: number) {
    const u = this.units.get(victim);
    if (u) {
      if (u.view.root.visible) {
        this.fx.death(u.x, u.y, u.z, u.def.height, [0xb3834a, 0x4a4b58, u.ally ? TEAM.ally : TEAM.enemy]);
        audio.boom(u, 9);
        const me = this.me;
        this.addShake(clamp(1.1 - (me ? Math.hypot(me.x - u.x, me.z - u.z) : 20) / 45, 0, 1));
      }
      if (u.own) { this.killer = killer; this.orbit = this.input.yaw; this.look.set(u.x, u.y + 5, u.z); }
      this.remove(victim);
    }
    if (victim === this.target) { this.target = NO_TARGET; this.manual = false; }
    if (killer === this.you && victim !== this.you) audio.chime('baja');
  }
  cast(i: number, ability: string, target: number, local = false) {
    const u = this.units.get(i);
    if (!u) return;
    const now = performance.now() / 1000;
    if (local) this.castShown = now;
    else if (u.own && now - this.castShown < 2) { this.castShown = -9; return; }
    audio.ability(ability, u);
    const c = u.ally ? TEAM.ally : TEAM.enemy, t = this.units.get(target);
    switch (ability) {
      case 'pisoton': this.fx.wave(u.x, u.y, u.z, 20, 0xff9a4a, 0.7); this.fx.explosion(u.x, u.y + 0.5, u.z, 4, 0xff9a4a); this.addShake(clamp(1.2 - this.distTo(u) / 40, 0, 0.9)); break;
      case 'pulso': this.fx.wave(u.x, u.y, u.z, 28, 0x9ad4ff, 0.8); this.fx.wave(u.x, u.y + 2, u.z, 22, 0x9ad4ff, 0.6); break;
      case 'taller': this.fx.wave(u.x, u.y, u.z, 16, 0x8dffb0, 0.8); break;
      case 'salto': for (let k = 0; k < 6; k++) this.fx.jet(u.x, u.y + 1, u.z, 0xe9ff7a); this.fx.wave(u.x, u.y, u.z, 5, c, 0.35); break;
      case 'arpon': if (t) this.fx.beam(v1.set(u.x, u.y + 4, u.z), v2.set(t.x, t.y + 3, t.z), 0xffdf8c, 0.22, 0.7); break;
      case 'marca': if (t) { this.fx.beam(v1.set(u.x, u.y + 6.5, u.z), v2.set(t.x, t.y + 3, t.z), 0xff6a5a, 0.1, 0.4); this.fx.wave(t.x, t.y, t.z, 6, 0xff5a4a, 0.6); } break;
      default: this.fx.wave(u.x, u.y, u.z, 7, c, 0.5);
    }
  }
  private distTo(u: { x: number; z: number }) { const c = this.stage.camera.position; return Math.hypot(c.x - u.x, c.z - u.z); }
  setState(s: MatchState) {
    this.state = s;
    const sign = this.team === 1 ? 1 : -1;
    s.beacons.forEach((b, i) => this.world.beacons[i]?.set(b.o < 0 ? 0 : b.o === this.team ? 1 : -1, b.p * sign));
    s.repairs.forEach((r, i) => this.world.setPad(i, r));
  }

  snapshot(s: Snapshot) {
    const now = performance.now() / 1000, st = s.tick * DT;
    const off = now - st;
    // Se adapta rápido si la red mejora y despacio si empeora.
    const late = this.offset === null ? 0 : off - this.offset;
    this.jitter = Math.max(this.jitter * 0.997, Math.min(0.2, late));
    if (this.offset === null || Math.abs(off - this.offset) > 0.5) this.offset = off;
    else this.offset += (off - this.offset) * (off < this.offset ? 0.12 : 0.02);
    for (const r of s.robots) {
      const u = this.units.get(r.i);
      if (!u) continue;
      const back = performance.now() - u.seen > 250;
      u.seen = performance.now();
      if (back) u.samples.length = 0;
      u.samples.push({ t: st, x: r.x, y: r.y, z: r.z, yaw: r.yaw });
      if (u.samples.length > 20) u.samples.shift();
      u.hp = r.hp; u.shield = r.shield; u.flags = r.flags; u.target = r.target;
    }
    if (s.self) this.reconcile(s.self);
    // Con la pestaña oculta no se dibuja nada: guardar efectos sólo juntaría trabajo para después.
    if (document.hidden) { audio.hush(); for (const p of this.shots.values()) this.drop(p); return; }
    for (const e of s.shots) this.addShot(e, s.shots);
    let ownHit = false;
    for (const h of s.hits) {
      const p = this.shots.get(h.id), mine = p?.owner === this.you;
      if (p) this.drop(p);
      const f = p && WEAPON_FX[p.w.id];
      if (p && f) {
        // Una pared frena la bala dibujada antes que la del servidor: ahí la dirección sale de su recorrido.
        v3.set(p.vx, p.vy, p.vz);
        if (v3.lengthSq() < 1) v3.set(h.x - p.sx, h.y - p.sy, h.z - p.sz);
        v3.normalize();
        const u = h.robot ? this.victim(p, h, s) : undefined;
        if (u && hitRobot(u.view.pieces, v1.set(h.x, h.y, h.z).add(this.lagOf(u, v2)), v3, touch)) u.view.struck(v3, f.melt?.push ?? 0.22);
        else hitWorld(this.world.map, h.x, h.y, h.z, v3, touch);
        const { x, y, z } = touch.p, owner = touch.piece ? u!.view : null;
        if (f.tracer && !p.ended) this.fx.tracers.finish(p.sx, p.sy, p.sz, x, y, z, f.tracer);
        if (f.impact) this.fx.bulletHit(touch, v3, f.impact, owner);
        if (f.energy) this.fx.beamDone(f.energy, p.sx, p.sy, p.sz, x, y, z);
        if (f.melt && f.energy) this.fx.energyHit(touch, v3, f.melt, f.energy, owner);
        if (f.blast) {
          this.fx.blast(touch, v3, f.blast, owner, groundAt(this.world.map, x, z, y));
          this.addShake(f.blast.shake * clamp(1 - this.distTo(h) / 60, 0, 1));
          // La onda empuja a todos los que están cerca. Es sólo un vaivén del torso.
          for (const o of this.units.values()) {
            const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz) || 1, reach = p.w.splash + o.def.radius;
            if (d < reach && o.view.root.visible) o.view.struck({ x: dx / d, z: dz / d }, f.blast.shake * 1.7 * (1 - (d / reach) * 0.6));
          }
        }
      } else this.fx.impact(h.x, h.y, h.z, p?.w ?? null, h.robot);
      if (p) audio.impact(p.w, h, h.robot, mine);
      if (f && mine && h.robot) ownHit = true;
    }
    for (const d of s.dmg) {
      const u = this.units.get(d.to);
      if (u) u.flash = Math.max(u.flash, Math.min(0.5, 0.03 + (d.amount / u.def.hp) * 4));
      if (d.from === this.you) {
        // Si el arma ya tiene su propio sonido de impacto, el "tic" genérico sobra.
        if (d.shielded || !ownHit) audio.hit(d.shielded ? 'escudo' : 'da');
        this.hitmark = 1;
        const at = u ?? { x: 0, y: 0, z: 0 }, last = this.popups.find((p) => p.to === d.to && p.t < 0.3);
        if (last) { last.amount += d.amount; last.t = Math.min(last.t, 0.08); }
        else this.popups.push({ to: d.to, amount: d.amount, t: 0, x: at.x, y: at.y + (u?.def.height ?? 6), z: at.z, shielded: d.shielded, dx: Math.random() - 0.5 });
      }
      if (d.to === this.you && d.from !== this.you) {
        audio.hit(d.shielded ? 'escudo' : 'recibe');
        const a = this.units.get(d.from);
        if (a) this.hurts.push({ x: a.x, z: a.z, t: 0 });
        if (this.hurts.length > 6) this.hurts.shift();
        const k = d.amount / (this.me?.def.hp ?? 9000);
        this.hurtLevel = Math.min(1, this.hurtLevel + k * 5);
        this.addShake(Math.min(0.4, k * 5));
      }
    }
  }

  /** A quién le pegó un tiro: el protocolo no lo dice, pero sale de la distancia a cada robot. */
  private victim(p: Shot, h: P.HitEvt, s: Snapshot): Unit | undefined {
    let best: Unit | undefined, low = 4;
    const team = this.slots.get(p.owner)?.team;
    for (const r of s.robots) {
      const u = this.units.get(r.i);
      if (!u || this.slots.get(r.i)?.team === team || h.y < r.y - 1 || h.y > r.y + u.def.height + 1) continue;
      const d = Math.abs(Math.hypot(h.x - r.x, h.z - r.z) - u.def.radius);
      if (d < low) { low = d; best = u; }
    }
    return best;
  }
  /** Diferencia entre dónde se ve un robot y dónde lo tiene el servidor. */
  private lagOf(u: Unit, out: THREE.Vector3): THREE.Vector3 {
    const q = u.samples[u.samples.length - 1];
    return q ? out.set(u.x - q.x, u.y - q.y, u.z - q.z) : out.set(0, 0, 0);
  }

  private reconcile(s: P.SelfSnap) {
    const lastCd = this.self.cooldown;
    if (this.castSeq >= 0 && ((s.ack - this.castSeq) & 0xffff) < 32768) this.castSeq = -1;
    this.self = { ammo: s.ammo, reload: s.reload, cooldown: this.castSeq >= 0 ? lastCd : s.cooldown };
    if (lastCd > 0 && this.self.cooldown === 0) audio.chime('lista');
    const me = this.me;
    if (!me) return;
    const bx = this.mover.x, by = this.mover.y, bz = this.mover.z;
    Object.assign(this.mover, { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, dashT: s.dashT, dashX: s.dashX, dashZ: s.dashZ, speedMul: s.speedMul });
    this.mover.grounded = (me.flags & P.F_AIR) === 0;
    // Se descartan las entradas que el servidor ya usó y se repiten las demás.
    this.pending = this.pending.filter((p) => ((p.seq - s.ack) & 0xffff) < 32768 && p.seq !== s.ack);
    for (const p of this.pending) {
      stepMover(this.mover, me.def, p.mx, p.mz, this.world.map, DT);
      this.nudge(me);
      if (p.cast) moveAbility(this.mover, me.def.ability, p.mx, p.mz, p.yaw);
    }
    const ex = bx - this.mover.x, ey = by - this.mover.y, ez = bz - this.mover.z;
    if (Math.hypot(ex, ey, ez) < 6) { this.err.x += ex; this.err.y += ey; this.err.z += ez; }
    this.prev.x -= ex; this.prev.y -= ey; this.prev.z -= ez;
  }

  /** El mismo empujón entre robots que aplica el servidor, para no atravesarlos y volver. */
  private nudge(me: Unit) {
    for (const u of this.units.values()) {
      if (u.own || !u.view.root.visible || Math.abs(u.y - this.mover.y) > 5) continue;
      const dx = u.x - this.mover.x, dz = u.z - this.mover.z, d = Math.hypot(dx, dz) || 0.01, min = u.def.radius + me.def.radius;
      if (d >= min) continue;
      const push = (min - d) * 0.5 * (u.def.hp / (u.def.hp + me.def.hp));
      this.mover.x -= (dx / d) * push; this.mover.z -= (dz / d) * push;
    }
  }

  private addShot(e: ShotEvt, all: ShotEvt[]) {
    const u = this.units.get(e.owner);
    if (!u) return;
    const lo = u.def.loadouts[u.loadout];
    const w = e.special ? WEAPONS.avispero : WEAPONS[e.group ? lo.secondary.weapon : lo.primary.weapon];
    let ox = 0, oy = 0, oz = 0;
    if (!e.special && u.view.root.visible) {
      u.view.muzzleOf(e.group, e.mount, v1);
      if (Math.hypot(v1.x - e.x, v1.z - e.z) < 9) { ox = v1.x - e.x; oy = v1.y - e.y; oz = v1.z - e.z; }
      // Un destello por disparo, no uno por perdigón.
      if (all.find((q) => q.owner === e.owner && q.group === e.group && q.mount === e.mount) === e) {
        const q = this.trig[e.group];
        if (u.own && q.owed > 0) q.owed--;
        else {
          if (u.own) q.mount = (e.mount + 1) % (e.group ? lo.secondary : lo.primary).count;
          this.flash(u, e.group, e.mount, w, v2.set(e.vx, e.vy, e.vz));
        }
      }
    } else if (e.special) audio.shot(w, u, u.own, u.i);
    const old = this.shots.get(e.id);
    if (old) this.drop(old);
    const p = this.spare.pop() ?? ({} as Shot);
    p.owner = e.owner; p.id = e.id; p.w = w; p.x = e.x; p.y = e.y; p.z = e.z; p.vx = e.vx; p.vy = e.vy; p.vz = e.vz;
    p.left = w.kind === 'arc' ? 400 : w.range * 1.12; p.target = e.target; p.age = 0; p.puff = 0; p.ended = false;
    p.sx = e.x + ox; p.sy = e.y + oy; p.sz = e.z + oz;
    p.ox = ox; p.oy = oy; p.oz = oz;
    this.shots.set(e.id, p);
  }
  private drop(p: Shot) { if (this.shots.delete(p.id)) this.spare.push(p); }

  /** Lo que se ve y se oye al disparar: retroceso, fogonazo, sonido y sacudida. */
  private flash(u: Unit, group: number, mount: number, w: WeaponDef, vel: THREE.Vector3) {
    u.view.muzzleOf(group, mount, v1);
    if (w.kind === 'flame') this.fx.flame(v1.x, v1.y, v1.z, vel.x, vel.y, vel.z, w.range / w.speed);
    this.fx.muzzle(v1, w, vel.normalize(), u.own);
    audio.shot(w, u, u.own, u.i);
    const f = WEAPON_FX[w.id];
    u.view.kick(group, mount, f?.kick);
    const g = f?.casing ? u.view.gunAt(group, mount) : undefined;
    if (f) { u.view.lightUp(v1, f.muzzle.mid, store.flashes); if (u.own) this.punch = Math.min(1, this.punch + f.punch); }
    if (g) {
      // Las vainas salen por el costado de afuera y heredan la marcha del robot.
      const k = Math.sign(g.node.position.x) || 1, q = k * (4.5 + Math.random() * 3), cs = Math.cos(u.yaw), sn = Math.sin(u.yaw), b = -1.5 - Math.random() * 2;
      this.fx.casing(g.node.localToWorld(v2.set(k * 0.34, 0.2, 0.1)), cs * q + sn * b + u.vx, 5 + Math.random() * 3.5, -sn * q + cs * b + u.vz, u.own);
    }
    if (u.own && ['shell', 'rail', 'pellet', 'arc'].includes(w.kind)) this.addShake(0.13);
  }
  /** Repite la cadencia del servidor para mostrar el disparo propio sin esperar la respuesta. */
  private trigger(me: Unit, buttons: number) {
    const t = this.units.get(this.target), lo = me.def.loadouts[me.loadout], now = performance.now();
    const facing = !t || Math.abs(wrapAngle(Math.atan2(t.x - me.x, t.z - me.z) - me.yaw)) <= FIRE_ARC;
    for (const g of [0, 1] as const) {
      const m = g ? lo.secondary : lo.primary, w = WEAPONS[m.weapon], q = this.trig[g];
      q.next -= DT;
      if (q.owed && now - q.at > 700) q.owed = 0;
      const ready = !w.clip || (this.self.reload[g] <= 0 && this.self.ammo[g] - q.owed >= 1);
      if (!(buttons & (g ? P.BTN_SECONDARY : P.BTN_PRIMARY)) || !facing || !ready || this.warmup > 0) { q.next = Math.max(q.next, 0); continue; }
      while (q.next <= 0) {
        q.next += w.interval / m.count / (me.flags & P.F_OVER ? 1.45 : 1);
        if (t) v2.set(t.x - me.x, t.y + t.def.height * 0.5 - me.y - me.def.height * 0.62, t.z - me.z);
        else v2.set(Math.sin(this.input.yaw), Math.sin(this.input.pitch), Math.cos(this.input.yaw));
        this.flash(me, g, q.mount, w, v2.normalize().multiplyScalar(w.speed));
        q.mount = (q.mount + 1) % m.count; q.owed++; q.at = now;
      }
    }
  }
  private canCast(me: Unit): boolean {
    return this.warmup <= 0 && this.castSeq < 0 && !(me.flags & P.F_JAMMED) && !NEEDS_TARGET.includes(me.def.ability)
      && this.self.cooldown - this.pending.length * DT <= 0;
  }

  /* ---------------- Blancos ---------------- */
  get maxRange() {
    const m = this.me;
    if (!m) return 0;
    const l = m.def.loadouts[m.loadout];
    return Math.max(WEAPONS[l.primary.weapon].range, WEAPONS[l.secondary.weapon].range);
  }
  sees(u: Unit): boolean {
    const m = this.me;
    return !!m && clearLine(this.world.map, m.x, m.y + m.def.height * 0.62, m.z, u.x, u.y + u.def.height * 0.55, u.z);
  }
  distance(u: Unit) { const m = this.me; return m ? Math.hypot(u.x - m.x, u.z - m.z) : 0; }
  /** ¿El arma puede pegarle al blanco ahora? Se muestra al lado de cada arma. */
  weaponStatus(w: WeaponDef): 'libre' | 'lista' | 'lejos' | 'tapado' | 'girando' {
    const t = this.units.get(this.target), m = this.me;
    if (!t || !m) return 'libre';
    if (this.distance(t) > w.range + t.def.radius) return 'lejos';
    if (Math.abs(wrapAngle(Math.atan2(t.x - m.x, t.z - m.z) - m.yaw)) > FIRE_ARC) return 'girando';
    if (w.kind !== 'arc' && !this.sees(t)) return 'tapado';
    return 'lista';
  }
  private candidates(cone: number): { u: Unit; score: number }[] {
    const out: { u: Unit; score: number }[] = [], lim = this.maxRange * 1.25;
    this.stage.camera.getWorldDirection(v3);
    for (const u of this.units.values()) {
      if (u.ally || !u.view.root.visible) continue;
      const d = this.distance(u);
      if (d > lim) continue;
      v1.set(u.x, u.y + u.def.height * 0.55, u.z).sub(this.stage.camera.position).normalize();
      const ang = Math.acos(clamp(v1.dot(v3), -1, 1));
      if (ang > cone || !this.sees(u)) continue;
      out.push({ u, score: ang + d * 0.0022 });
    }
    return out.sort((a, b) => a.score - b.score);
  }
  cycle() {
    const l = this.candidates(1.1).map((c) => c.u.i);
    if (!l.length) return;
    this.setTarget(l[(l.indexOf(this.target) + 1) % l.length], true);
  }
  private setTarget(i: number, manual: boolean) {
    if (i !== this.target && i !== NO_TARGET) audio.chime('fijado');
    this.target = i; this.manual = manual && i !== NO_TARGET; this.lostFor = 0;
  }
  private lock(dt: number) {
    if (!this.me) { this.target = NO_TARGET; return; }
    const t = this.units.get(this.target);
    const good = t && t.view.root.visible && this.distance(t) < this.maxRange * 1.3;
    if (!good) { if (this.target !== NO_TARGET) this.setTarget(NO_TARGET, false); }
    else this.lostFor = this.sees(t) ? 0 : this.lostFor + dt;
    if (good && this.lostFor > (this.manual ? 3 : 1)) this.setTarget(NO_TARGET, false);
    if (this.manual && this.target !== NO_TARGET) return;
    const best = this.candidates(0.55)[0];
    if (!best) return;
    // Sólo cambia solo si el otro está claramente más centrado: si no, parpadea entre dos.
    if (this.target === NO_TARGET) this.setTarget(best.u.i, false);
    else if (best.u.i !== this.target && t) {
      v1.set(t.x, t.y + t.def.height * 0.55, t.z).sub(this.stage.camera.position).normalize();
      this.stage.camera.getWorldDirection(v3);
      const cur = Math.acos(clamp(v1.dot(v3), -1, 1)) + this.distance(t) * 0.0022;
      if (best.score < cur - 0.14) this.setTarget(best.u.i, false);
    }
  }

  /* ---------------- Cuadro a cuadro ---------------- */
  addShake(k: number) { this.shake = Math.min(1, this.shake + k * store.shake); }

  update(dt: number, time: number) {
    if (this.warmup > 0) this.warmup = Math.max(0, this.warmup - dt);
    this.state.time = Math.max(0, this.state.time - (this.warmup > 0 || this.ended ? 0 : dt));
    this.acc = Math.min(this.acc + dt, 0.2);
    while (this.acc >= DT) { this.acc -= DT; this.tick(); }
    // La corrección se reparte por cuadro, no por tick: si no, se nota como un temblor.
    const k = Math.exp(-dt * 4.8);
    this.err.x *= k; this.err.y *= k; this.err.z *= k;
    this.delay += clamp(clamp(0.055 + this.jitter * 1.1, MIN_DELAY, MAX_DELAY) - this.delay, -dt * 0.05, dt * 0.12);
    this.lock(dt);
    this.moveUnits(dt);
    this.moveShots(dt);
    this.fx.load(this.stage.fxLoad); this.fx.flashes.power = store.flashes;
    this.fx.eye.copy(this.stage.camera.position);
    this.fx.update(dt);
    this.camera(dt, time);
    this.world.update(dt, time, this.look, this.stage.camera);
    this.popups = this.popups.filter((p) => (p.t += dt) < 1.1);
    this.hurts = this.hurts.filter((h) => (h.t += dt) < 1.3);
    this.hitmark = Math.max(0, this.hitmark - dt * 6);
    this.hurtLevel = Math.max(0, this.hurtLevel - dt * 0.9);
    const g = this.stage.grade.uniforms, me = this.me;
    const low = me ? clamp(0.3 - me.hp / me.def.hp, 0, 0.3) * 1.6 * (0.75 + Math.sin(time * 6) * 0.25) : 0;
    g.hurt.value = clamp(this.hurtLevel * 0.7 + low, 0, 0.8);
    g.gray.value = lerp(g.gray.value, me || this.warmup > 0 || this.ended ? 0 : 0.7, Math.min(1, dt * 3));
  }
  private tick() {
    const me = this.me;
    if (!me || this.ended) return;
    const [ax, az] = this.input.move();
    const mx = P.quantizeMove(ax), mz = P.quantizeMove(az);
    this.seq = (this.seq + 1) & 0xffff;
    const buttons = this.input.buttons(), yaw = wrapAngle(this.input.yaw);
    net.input({ seq: this.seq, mx: ax, mz: az, yaw, pitch: this.input.pitch, buttons, target: this.target });
    this.prev = { x: this.mover.x, y: this.mover.y, z: this.mover.z };
    const frozen = this.warmup > 0;
    const p = { seq: this.seq, mx: frozen ? 0 : mx, mz: frozen ? 0 : mz, cast: false, yaw };
    stepMover(this.mover, me.def, frozen ? 0 : mx, frozen ? 0 : mz, this.world.map, DT);
    this.nudge(me);
    if (buttons & P.BTN_ABILITY && this.canCast(me) && moveAbility(this.mover, me.def.ability, mx, mz, yaw)) {
      p.cast = true;
      this.castSeq = this.seq;
      this.self.cooldown = ABILITIES[me.def.ability].cooldown;
      this.cast(this.you, me.def.ability, NO_TARGET, true);
    }
    this.pending.push(p);
    if (this.pending.length > 60) this.pending.shift();
    this.trigger(me, buttons);
  }
  private moveUnits(dt: number) {
    const rt = performance.now() / 1000 - (this.offset ?? 0) - this.delay;
    const a = this.acc / DT;
    for (const u of this.units.values()) {
      if (u.own) {
        u.x = lerp(this.prev.x, this.mover.x, a) + this.err.x;
        u.y = lerp(this.prev.y, this.mover.y, a) + this.err.y;
        u.z = lerp(this.prev.z, this.mover.z, a) + this.err.z;
        u.vx = this.mover.vx; u.vz = this.mover.vz;
        const t = this.units.get(this.target);
        u.yaw = turnTowards(u.yaw, t ? Math.atan2(t.x - u.x, t.z - u.z) : this.input.yaw, u.def.torsoTurn * dt);
      } else if (u.samples.length) {
        const s = u.samples;
        let i = s.length - 1;
        while (i > 0 && s[i - 1].t > rt) i--;
        const q = s[i], p = s[Math.max(0, i - 1)], span = q.t - p.t;
        const k = span > 0 ? clamp((rt - p.t) / span, 0, 1.6) : 1;
        const nx = lerp(p.x, q.x, k), nz = lerp(p.z, q.z, k);
        if (span > 0) { const f = Math.min(1, dt * 12); u.vx += ((q.x - p.x) / span - u.vx) * f; u.vz += ((q.z - p.z) / span - u.vz) * f; }
        u.x = nx; u.y = lerp(p.y, q.y, Math.min(k, 1)); u.z = nz;
        u.yaw = wrapAngle(p.yaw + wrapAngle(q.yaw - p.yaw) * Math.min(k, 1));
      }
      u.view.root.visible = u.own || performance.now() - u.seen < 250;
      if (!u.view.root.visible) { if (u.dome) u.dome.visible = false; continue; }
      const t = this.units.get(u.target);
      const aim = u.own && !t ? this.input.pitch : t ? Math.atan2(t.y + t.def.height * 0.5 - u.y - u.def.height * 0.62, Math.max(4, Math.hypot(t.x - u.x, t.z - u.z))) : 0;
      u.view.update(dt, { x: u.x, y: u.y, z: u.z, yaw: u.yaw, vx: u.vx, vz: u.vz, air: (u.flags & P.F_AIR) !== 0, aim });
      this.dress(u, dt);
    }
  }
  /** Traduce los estados del robot a color, brillo y partículas. */
  private dress(u: Unit, dt: number) {
    const m = u.view.mat.paint, f = u.flags, now = performance.now() / 1000;
    u.flash = Math.max(0, u.flash - dt * 4);
    m.uFlash.value = u.flash;
    // El robot propio también se trasluce si una pared empuja la cámara contra él: si no, tapa la pantalla.
    const ghost = Math.max(f & P.F_STEALTH ? 0.62 : 0, u.own ? clamp((0.5 - this.camDist) * 3, 0, 0.72) : 0);
    m.uGhost.value += (ghost - m.uGhost.value) * Math.min(1, dt * 8);
    u.view.faded = m.uGhost.value > 0.25;
    for (const g of u.view.guns) if (g.heat > 0.3 && g.idle > 0.12 && Math.random() < dt * 22 * g.heat * this.fx.density && this.distTo(u) < 60) {
      g.node.localToWorld(v1.copy(g.muzzle)); this.fx.barrelSmoke(v1.x, v1.y, v1.z, g.heat);
    }
    this.charge(u, dt);
    const c = m.uTint.value;
    if (f & P.F_PROTECTED) c.setRGB(0.5, 0.75, 0.9).multiplyScalar(0.6 + 0.4 * Math.sin(now * 9));
    else if (f & P.F_CORAZA) c.setRGB(0.95, 0.55, 0.15);
    else if (f & P.F_MARKED) c.setRGB(0.8, 0.08, 0.05).multiplyScalar(0.7 + 0.3 * Math.sin(now * 7));
    else if (f & P.F_OVER) c.setRGB(0.7, 0.45, 0.05).multiplyScalar(0.6 + 0.4 * Math.sin(now * 20));
    else if (f & P.F_JAMMED) c.setRGB(0.04, 0.12, 0.28);
    else c.setRGB(0, 0, 0);
    m.uGlow.value = f & P.F_JAMMED ? 0.15 : f & P.F_OVER ? 2 : 1;
    const often = (n: number) => Math.random() < dt * n;
    if (f & P.F_HEALING && often(9)) this.fx.heal(u.x, u.y, u.z, u.def.radius);
    if (f & P.F_JAMMED && often(10)) this.fx.jam(u.x, u.y, u.z, u.def.radius);
    if (f & P.F_AIR && Math.hypot(u.vx, u.vz) > 1 && often(20)) this.fx.jet(u.x, u.y + 0.8, u.z, 0xffc47a);
    for (const p of u.view.smoke) if (often(3)) this.fx.chimney(...(u.view.torso.localToWorld(v1.set(...p)).toArray() as [number, number, number]));
    if (u.hp < u.def.hp * 0.35 && !(f & P.F_STEALTH) && often(u.own ? 1.5 : 5)) this.fx.chimney(u.x, u.y + u.def.height * 0.7, u.z);
    if (f & P.F_SHIELD) {
      if (!u.dome) { u.dome = domeMesh(); u.dome.renderOrder = 4; this.world.scene.add(u.dome); }
      u.dome.visible = true;
      u.dome.position.set(u.x, u.y + u.def.height * 0.45, u.z);
      u.dome.scale.setScalar(u.def.height * 0.72);
      u.dome.material.uniforms.t.value = now;
      u.dome.material.uniforms.k.value = 0.5 + 0.7 * Math.min(1, u.shield / 5500) + u.flash * 2;
    } else if (u.dome) u.dome.visible = false;
  }
  /** Anticipación de las armas de energía. Sale del tiempo que pasó desde el último tiro de cada cañón; a un robot en la niebla no lo delata. */
  private charge(u: Unit, dt: number) {
    if (u.view.faded && !u.own) return;
    for (const [i, g] of u.view.guns.entries()) {
      const f = WEAPON_FX[g.weapon], ch = f?.charge, e = f?.energy;
      if (!f || !ch || !e) continue;
      const w = WEAPONS[g.weapon], cycle = w.interval / (u.flags & P.F_OVER ? 1.45 : 1), k = clamp(1 - (cycle - g.idle) / ch.time, 0, 1);
      if (k <= 0) continue;
      if (!g.charged) { g.charged = true; audio.charge(w, u, u.own); }
      const r = g.node.scale.x;
      if (ch.style === 'horquilla') {
        // El arco trepa por las púas: al llegar arriba, sale el tiro. En reposo sube despacio, de a ratos.
        const rest = g.idle - cycle, up = rest > 0.25 ? (rest * 0.55 + i * 0.37) % 2 : k;
        if (up > 1) continue;
        const z = 0.85 + up * 1.08, x = 0.47 - Math.abs(up - 0.25) * 0.36;
        g.node.localToWorld(v1.set(-x, 0.02, z)); g.node.localToWorld(v2.set(x, 0.02, z));
      } else {
        g.node.localToWorld(v1.copy(g.muzzle));
        if (k < 1) u.view.lightUp(v1, f.muzzle.mid, k * k * 0.3 * store.flashes);
      }
      this.fx.charge(ch, e, v1, v2, k, r, i * 2.3 + u.i * 0.7, dt);
    }
  }
  private moveShots(dt: number) {
    this.fx.beginStreaks();
    for (const p of this.shots.values()) {
      const w = p.w, look = WEAPON_FX[w.id];
      if (w.kind === 'arc') p.vy -= 30 * dt;
      else if (p.target !== NO_TARGET) {
        const t = this.units.get(p.target);
        if (t) {
          v1.set(p.vx, p.vy, p.vz).normalize();
          v2.set(t.x - p.x, t.y + t.def.height * 0.5 - p.y, t.z - p.z).normalize();
          const ang = v1.angleTo(v2);
          v1.lerp(v2, ang < 1e-3 ? 1 : Math.min(1, (w.homing * dt) / ang)).normalize().multiplyScalar(w.speed);
          p.vx = v1.x; p.vy = v1.y; p.vz = v1.z;
        }
      }
      const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
      p.age += dt;
      p.left -= Math.hypot(p.vx, p.vy, p.vz) * dt;
      // Contra una pared deja de verse ya; el estallido lo confirma el servidor.
      if (p.age > 5) { this.drop(p); continue; }
      const wall = traceMap(this.world.map, p.x, p.y, p.z, nx, ny, nz) <= 1;
      if (wall || p.left <= 0) {
        if (look?.tracer && !p.ended) { const k = Math.exp(-p.age * 9); this.fx.tracers.finish(p.sx, p.sy, p.sz, p.x + p.ox * k, p.y + p.oy * k, p.z + p.oz * k, look.tracer); }
        p.ended = true;
        // El haz espera entero la confirmación. Si no le pegó a nada, se deshace en el aire.
        const lost = p.left <= 0 || p.age > 1;
        if (look?.energy?.beam) {
          if (lost) this.fx.beamDone(look.energy, p.sx, p.sy, p.sz, p.x, p.y, p.z);
          else this.fx.energy(look.energy, p.sx, p.sy, p.sz, p.x, p.y, p.z, p.id);
        }
        if (lost) this.drop(p);
        if (wall) { p.vx = p.vy = p.vz = 0; p.target = NO_TARGET; p.left -= dt * 40; }
        continue;
      }
      p.x = nx; p.y = ny; p.z = nz;
      // Sale de la boca del cañón y se acomoda a la trayectoria real.
      const k = Math.exp(-p.age * 9), x = nx + p.ox * k, y = ny + p.oy * k, z = nz + p.oz * k;
      if (p.ended) continue;
      if (look?.tracer) this.fx.tracers.draw(p.sx, p.sy, p.sz, x, y, z, look.tracer);
      if (look?.energy) this.fx.energy(look.energy, p.sx, p.sy, p.sz, x, y, z, p.id);
      if (look?.body) {
        p.puff = this.fx.missile(look.body, x, y, z, p.vx, p.vy, p.vz, p.age, p.puff + Math.hypot(p.vx, p.vy, p.vz) * dt);
        audio.fly(p.id, w, x, y, z, p.vx, p.vy, p.vz);
      }
      if (!look && (p.vx || p.vz)) this.fx.streak(x, y, z, p.vx, p.vy, p.vz, w);
    }
  }
  private camera(dt: number, time: number) {
    const cam = this.stage.camera, me = this.me;
    let yaw = this.input.yaw, pitch = this.input.pitch, want: number, side = 0;
    if (me) {
      const h = me.def.height;
      this.look.set(me.x, me.y + h * 1.12, me.z);
      want = h * 1.4 + 5.5;
      side = me.def.radius * 1.35;
    } else {
      // Mirando a quien te destruyó, o la plaza girando despacio.
      const k = this.units.get(this.killer) ?? [...this.units.values()].find((u) => u.ally);
      if (k?.view.root.visible) this.look.lerp(v1.set(k.x, k.y + k.def.height * 0.8, k.z), Math.min(1, dt * 2.5));
      this.orbit += dt * 0.12;
      yaw = this.orbit; pitch = -0.35; want = 24;
    }
    const cp = Math.cos(pitch), fx = Math.sin(yaw) * cp, fy = Math.sin(pitch), fz = Math.cos(yaw) * cp;
    const px = this.look.x - Math.cos(yaw) * side, pz = this.look.z + Math.sin(yaw) * side, py = this.look.y;
    const bx = px - fx * want, by = Math.max(0.8, py - fy * want + 1.4), bz = pz - fz * want;
    let t = traceMap(this.world.map, px, py, pz, bx, by, bz);
    // El muro que rodea el mapa no es un obstáculo del juego, pero la cámara tampoco lo atraviesa.
    const { halfX, halfZ } = this.world.map, lx = halfX - 1.5, lz = halfZ - 1.5;
    if (Math.abs(bx) > lx) t = Math.min(t, (Math.sign(bx) * lx - px) / (bx - px));
    if (Math.abs(bz) > lz) t = Math.min(t, (Math.sign(bz) * lz - pz) / (bz - pz));
    const dist = t <= 1 ? Math.max(0.12, t - 0.06) : 1;
    // Se acerca de golpe si hay una pared y se aleja con calma.
    this.camDist = dist < this.camDist ? dist : lerp(this.camDist, dist, Math.min(1, dt * 4));
    const d = Math.min(1, this.camDist);
    cam.position.set(lerp(px, bx, d), lerp(py, by, d) + (1 - d) * 1.8, lerp(pz, bz, d));
    if (this.punch > 0.001) {
      const s = this.punch * 0.16 * store.shake;
      cam.position.x -= fx * s; cam.position.y -= fy * s - s * 0.25; cam.position.z -= fz * s;
      this.punch *= Math.exp(-dt * 20);
    }
    if (this.shake > 0.001) {
      const s = this.shake * this.shake * 1.1;
      cam.position.x += Math.sin(time * 61) * s; cam.position.y += Math.sin(time * 73 + 1) * s; cam.position.z += Math.cos(time * 67) * s;
      this.shake = Math.max(0, this.shake - dt * 1.8);
    }
    cam.lookAt(cam.position.x + fx * 50, cam.position.y + fy * 50 - (me ? 0 : 6), cam.position.z + fz * 50);
    const speed = me ? Math.hypot(me.vx, me.vz) : 0;
    const fov = 60 + clamp((speed - 14) * 0.55, 0, 14);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 7); cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    audio.listen(cam.position.x, cam.position.y, cam.position.z, yaw);
  }
  /** Sin robots propios: la cámara deja a quien te destruyó y sigue a un compañero. */
  spectate() { this.killer = -1; }
  /** Baliza en la que estás parado, o -1. */
  standingOn(): number {
    const m = this.me;
    return m ? this.world.map.beacons.findIndex((b, i) => this.state.beacons[i] && Math.hypot(b.x - m.x, b.z - m.z) < BEACON_RADIUS) : -1;
  }
  dispose() {
    for (const i of [...this.units.keys()]) this.remove(i);
    this.fx.dispose(); audio.hush();
    this.world.dispose();
    const g = this.stage.grade.uniforms;
    g.hurt.value = 0; g.gray.value = 0;
  }
}
