/**
 * Simulación completa de una partida. No sabe nada de red ni de sockets:
 * recibe entradas, avanza de a un tick y deja eventos para que los mande la sala.
 */
import {
  BEACON_RADIUS, DT, FIRE_ARC, GRAVITY, NO_TARGET, STEALTH_REVEAL_DISTANCE, TICK_RATE, clamp, turnTowards, wrapAngle,
} from '../shared/constants.ts';
import { ABILITIES, ROBOT_BY_ID } from '../shared/robots.ts';
import type { DeckEntry, Loadout, RobotDef } from '../shared/robots.ts';
import { WEAPONS } from '../shared/weapons.ts';
import type { WeaponDef } from '../shared/weapons.ts';
import { MAPS } from '../shared/maps.ts';
import type { MapDef, MapId, Point } from '../shared/maps.ts';
import { MODES } from '../shared/modes.ts';
import type { ModeDef, ModeId } from '../shared/modes.ts';
import { clearLine, moveAbility, newMover, segVsRobot, stepMover, traceMap } from '../shared/physics.ts';
import type { Mover } from '../shared/physics.ts';
import * as P from '../shared/protocol.ts';
import type { DeckState, DmgEvt, EndReason, HitEvt, InputFrame, MatchState, ServerMsg, ShotEvt, Snapshot, SpawnInfo } from '../shared/protocol.ts';

const ARC_GRAVITY = 30;
const RESPAWN_WAIT = 4;
const AUTO_DEPLOY = 14;
const ASSIST_WINDOW = 9;
const REPAIR_RADIUS = 4.5;
const REPAIR_COOLDOWN = 25;
/** Entradas que se guardan como máximo. Más que esto sería jugar en el pasado. */
const MAX_QUEUE = 4;

interface Group { w: WeaponDef; count: number; ammo: number; max: number; reload: number; next: number; mount: number; idle: number }

export interface Robot {
  slot: number; team: number;
  def: RobotDef; loadout: Loadout; loadoutIdx: 0 | 1; deckIdx: number;
  m: Mover; torso: number;
  hp: number; shield: number; shieldT: number;
  groups: [Group, Group];
  cooldown: number;
  stealthT: number; corazaT: number; overT: number; markedT: number; jamT: number; protectT: number;
  slowT: number; slowMul: number;
  workshopT: number; healingT: number;
  /** Velocidad suavizada: es la que se usa para anticipar, por eso zigzaguear sirve. */
  avgVx: number; avgVz: number;
  hurtBy: Map<number, number>;
  lastHurt: number;
}

export interface Slot {
  idx: number; name: string; team: number; bot: boolean;
  deck: DeckEntry[];
  /** Momento en que cada robot vuelve a estar listo. Infinity = perdido. */
  readyAt: number[];
  robot: Robot | null;
  respawnAt: number;
  out: boolean;
  input: InputFrame;
  /** Entradas de una persona que esperan su tick. */
  queue: InputFrame[];
  /** Ticks seguidos sin entradas nuevas. */
  dry: number;
  /** Cuántas sobraron siempre en la última ventana, y cuánto lleva la ventana. */
  slack: number; slackT: number;
  kills: number; deaths: number; assists: number; damage: number; captures: number;
}

interface Projectile {
  id: number; w: WeaponDef; owner: number; team: number; dmg: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  left: number; target: number;
}
interface Beacon extends Point { owner: number; progress: number; y: number }

const idleInput = (): InputFrame => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0, target: NO_TARGET });

export class World {
  readonly mode: ModeDef;
  readonly map: MapDef;
  slots: Slot[] = [];
  time = 0;
  tick = 0;
  warmup: number;
  score: [number, number];
  beacons: Beacon[] = [];
  repairAt: number[];
  projectiles: Projectile[] = [];
  events: ServerMsg[] = [];
  shots: ShotEvt[] = [];
  hits: HitEvt[] = [];
  dmg: DmgEvt[] = [];
  /** Avisos para un solo jugador (estado de su mazo). */
  deckDirty = new Set<number>();
  result: { winner: number; reason: EndReason } | null = null;
  /** Daño por robot, para el informe de balance. */
  stats = new Map<string, { dmg: number; kills: number; deaths: number; alive: number }>();
  private nextId = 1;
  private readonly rng: () => number;

  constructor(mode: ModeId, map: MapId, rng: () => number = Math.random, warmup = 6) {
    this.mode = MODES[mode];
    this.map = MAPS[map];
    this.rng = rng;
    this.warmup = warmup;
    this.score = mode === 'balizas' ? [this.mode.goal, this.mode.goal] : [0, 0];
    if (this.mode.beacons) this.beacons = this.map.beacons.map((b) => ({ ...b, owner: -1, progress: 0, y: 0 }));
    this.repairAt = this.map.repairs.map(() => 0);
  }

  addSlot(name: string, team: number, bot: boolean, deck: DeckEntry[]): Slot {
    const idx = this.slots.length;
    const s: Slot = {
      idx, name, bot, deck, team: this.mode.teams ? team : idx,
      readyAt: deck.map(() => 0), robot: null, respawnAt: 0, out: false, input: idleInput(),
      queue: [], dry: 0, slack: 99, slackT: 0,
      kills: 0, deaths: 0, assists: 0, damage: 0, captures: 0,
    };
    this.slots.push(s);
    return s;
  }
  /** Fija la entrada y la mantiene hasta que se cambie. Es la que usan los bots. */
  setInput(idx: number, i: InputFrame) { const s = this.slots[idx]; s.input = i; s.queue.length = 0; s.dry = -Infinity; }
  /**
   * Entrada de una persona. Se usa una por tick y en orden, igual que en su pantalla:
   * si se tomara siempre la última, cada variación de la red comería o repetiría un paso.
   */
  queueInput(idx: number, i: InputFrame) {
    const s = this.slots[idx], q = s.queue;
    const ahead = (i.seq - (q.length ? q[q.length - 1].seq : s.input.seq)) & 0xffff;
    if (ahead === 0 || ahead > 32767) return;
    q.push(i);
    while (q.length > MAX_QUEUE) this.skipInput(s);
  }
  /** Cuando otra persona (o la misma, al volver) toma el lugar, su cuenta empieza de cero. */
  resetInput(s: Slot) {
    s.input = { ...s.input, seq: 0, buttons: 0, mx: 0, mz: 0, target: NO_TARGET };
    s.queue.length = 0; s.dry = 0; s.slack = 99; s.slackT = 0;
  }
  /** Descarta la entrada más vieja sin perder un toque de habilidad. */
  private skipInput(s: Slot) {
    const old = s.queue.shift()!;
    if (s.queue.length) s.queue[0].buttons |= old.buttons & P.BTN_ABILITY;
  }
  private nextInput(s: Slot) {
    const q = s.queue;
    if (!q.length) {
      s.slack = 0;
      // Con la red cortada el robot sigue un momento con lo último que se pidió y después se detiene.
      if (++s.dry > TICK_RATE / 2) s.input = { ...s.input, mx: 0, mz: 0, buttons: 0 };
      return;
    }
    s.dry = 0;
    s.input = q.shift()!;
    // Si durante un rato siempre sobraron entradas, la cola es más larga de lo que esta red necesita.
    s.slack = Math.min(s.slack, q.length);
    if (++s.slackT < TICK_RATE) return;
    if (s.slack > 0) this.skipInput(s);
    s.slack = 99; s.slackT = 0;
  }
  random() { return this.rng(); }

  /* ---------------- Despliegue ---------------- */
  canDeploy(s: Slot) { return !s.robot && !s.out && !this.result && this.time >= s.respawnAt; }

  deploy(s: Slot, deckIdx: number, at: number): boolean {
    const e = s.deck[deckIdx];
    if (!e || !this.canDeploy(s) || this.time < s.readyAt[deckIdx]) return false;
    const def = ROBOT_BY_ID[e.robot];
    const p = this.spawnPoint(s, at);
    const loadout = def.loadouts[e.loadout];
    const group = (m: { weapon: keyof typeof WEAPONS; count: number }): Group => {
      const w = WEAPONS[m.weapon];
      return { w, count: m.count, ammo: w.clip * m.count, max: w.clip * m.count, reload: 0, next: 0, mount: 0, idle: 0 };
    };
    const yaw = Math.atan2(-p.x, -p.z);
    s.robot = {
      slot: s.idx, team: s.team, def, loadout, loadoutIdx: e.loadout, deckIdx,
      m: newMover(p.x, this.topAt(p), p.z), torso: yaw, hp: def.hp, shield: 0, shieldT: 0,
      groups: [group(loadout.primary), group(loadout.secondary)],
      cooldown: 2, stealthT: 0, corazaT: 0, overT: 0, markedT: 0, jamT: 0, protectT: 3, slowT: 0, slowMul: 1,
      workshopT: 0, healingT: 0, avgVx: 0, avgVz: 0, hurtBy: new Map(), lastHurt: -99,
    };
    s.input = { ...idleInput(), seq: s.queue.length ? s.queue[s.queue.length - 1].seq : s.input.seq, yaw };
    s.queue.length = 0;
    this.events.push({ t: 'spawn', ...this.spawnInfo(s.robot) });
    this.deckDirty.add(s.idx);
    return true;
  }
  spawnInfo(r: Robot): SpawnInfo {
    return { i: r.slot, robot: r.def.id, loadout: r.loadoutIdx, x: r.m.x, y: r.m.y, z: r.m.z, yaw: r.torso };
  }
  private topAt(p: Point) {
    let y = 0;
    for (const b of this.map.boxes) {
      if (b.kind === 'plataforma' && Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.z - b.z) <= b.d / 2) y = Math.max(y, b.h);
    }
    return y;
  }
  private spawnPoint(s: Slot, at: number): Point {
    if (!this.mode.teams) {
      let best = this.map.ffaSpawns[0], bd = -1;
      for (const p of this.map.ffaSpawns) {
        let d = 200;
        for (const o of this.slots) if (o.robot) d = Math.min(d, Math.hypot(o.robot.m.x - p.x, o.robot.m.z - p.z));
        d += this.rng() * 12;
        if (d > bd) { bd = d; best = p; }
      }
      return best;
    }
    const b = this.beacons[at];
    if (b && b.owner === s.team) {
      // Aparece del lado de su base, así no cae mirando a la pared.
      const side = s.team === 0 ? -1 : 1;
      return { x: b.x + side * 3 + (this.rng() - 0.5) * 3, z: b.z + (this.rng() - 0.5) * 6 };
    }
    const base = this.map.spawns[s.team as 0 | 1];
    let best = base[0], bd = -1;
    for (const p of base) {
      let d = 60;
      for (const o of this.slots) if (o.robot) d = Math.min(d, Math.hypot(o.robot.m.x - p.x, o.robot.m.z - p.z));
      d += this.rng();
      if (d > bd) { bd = d; best = p; }
    }
    return best;
  }
  deckState(s: Slot): DeckState[] {
    return s.readyAt.map((t) => ({ ready: t <= this.time, wait: t === Infinity ? -1 : Math.max(0, t - this.time) }));
  }
  robotsLeft(s: Slot) { return this.mode.lives ? s.readyAt.filter((t) => t !== Infinity).length : s.readyAt.length; }

  /* ---------------- Tick ---------------- */
  step(): void {
    this.events = []; this.shots = []; this.hits = []; this.dmg = [];
    this.tick++;
    if (this.result) return;
    if (this.warmup > 0) this.warmup = Math.max(0, this.warmup - DT);
    else this.time += DT;

    for (const s of this.slots) {
      this.nextInput(s);
      if (s.robot) this.stepRobot(s, s.robot);
      else if (!s.out && !s.bot && this.warmup === 0 && this.time > s.respawnAt + AUTO_DEPLOY) {
        const i = s.readyAt.findIndex((t) => t <= this.time);
        if (i >= 0) this.deploy(s, i, -1);
      }
    }
    this.separate();
    if (this.warmup > 0) return;
    this.stepProjectiles();
    if (this.mode.beacons) this.stepBeacons();
    this.stepRepairs();
    this.checkEnd();
  }

  private stepRobot(s: Slot, r: Robot) {
    const dec = (k: 'stealthT' | 'corazaT' | 'overT' | 'markedT' | 'jamT' | 'protectT' | 'slowT' | 'workshopT' | 'healingT') => {
      if (r[k] > 0) r[k] = Math.max(0, r[k] - DT);
    };
    dec('stealthT'); dec('overT'); dec('markedT'); dec('jamT'); dec('protectT'); dec('slowT'); dec('healingT');
    if (r.shieldT > 0) { r.shieldT -= DT; if (r.shieldT <= 0) r.shield = 0; }
    if (r.corazaT > 0) { dec('corazaT'); this.heal(r, (r.def.hp * 0.18 * DT) / 5); }
    if (r.workshopT > 0) {
      dec('workshopT');
      for (const o of this.slots) {
        const q = o.robot;
        if (q && q.team === r.team && Math.hypot(q.m.x - r.m.x, q.m.z - r.m.z) < 16) this.heal(q, q.def.hp * 0.035 * DT);
      }
    }
    r.cooldown = Math.max(0, r.cooldown - DT);
    r.m.speedMul = (r.slowT > 0 ? r.slowMul : 1) * (r.corazaT > 0 ? 0.85 : 1);

    const inp = s.input;
    const target = this.lockedTarget(r, inp.target);
    const wantYaw = target ? Math.atan2(target.m.x - r.m.x, target.m.z - r.m.z) : inp.yaw;
    r.torso = turnTowards(r.torso, wantYaw, r.def.torsoTurn * DT);

    const frozen = this.warmup > 0;
    stepMover(r.m, r.def, frozen ? 0 : inp.mx, frozen ? 0 : inp.mz, this.map, DT);
    const k = Math.min(1, DT / 0.3);
    r.avgVx += (r.m.vx - r.avgVx) * k;
    r.avgVz += (r.m.vz - r.avgVz) * k;
    if (frozen) return;

    if (inp.buttons & P.BTN_ABILITY) this.cast(s, r, target);
    for (let g = 0; g < 2; g++) this.stepGroup(s, r, g as 0 | 1, target, (inp.buttons & (g ? P.BTN_SECONDARY : P.BTN_PRIMARY)) !== 0);

    const st = this.stat(r);
    st.alive += DT;
  }

  private heal(r: Robot, n: number) {
    if (r.hp >= r.def.hp) return;
    r.hp = Math.min(r.def.hp, r.hp + n);
    r.healingT = 0.25;
  }

  /** Blanco pedido por el jugador, sólo si las reglas permiten fijarlo. */
  lockedTarget(r: Robot, idx: number): Robot | null {
    const t = this.slots[idx]?.robot;
    if (!t || t.team === r.team || !this.visibleTo(t, r.team)) return null;
    const range = Math.max(r.groups[0].w.range, r.groups[1].w.range) * 1.3;
    return Math.hypot(t.m.x - r.m.x, t.m.z - r.m.z) <= range ? t : null;
  }
  visibleTo(t: Robot, team: number): boolean {
    if (t.team === team || t.stealthT <= 0) return true;
    for (const s of this.slots) {
      const r = s.robot;
      if (r && r.team === team && Math.hypot(r.m.x - t.m.x, r.m.z - t.m.z) < STEALTH_REVEAL_DISTANCE) return true;
    }
    return false;
  }

  private separate() {
    for (let i = 0; i < this.slots.length; i++) {
      const a = this.slots[i].robot;
      if (!a) continue;
      for (let j = i + 1; j < this.slots.length; j++) {
        const b = this.slots[j].robot;
        if (!b || Math.abs(a.m.y - b.m.y) > 5) continue;
        const dx = b.m.x - a.m.x, dz = b.m.z - a.m.z;
        const d = Math.hypot(dx, dz) || 0.01, min = a.def.radius + b.def.radius;
        if (d >= min) continue;
        const wa = b.def.hp / (a.def.hp + b.def.hp), push = (min - d) * 0.5;
        a.m.x -= (dx / d) * push * wa; a.m.z -= (dz / d) * push * wa;
        b.m.x += (dx / d) * push * (1 - wa); b.m.z += (dz / d) * push * (1 - wa);
      }
    }
  }

  /* ---------------- Armas ---------------- */
  private stepGroup(s: Slot, r: Robot, gi: 0 | 1, target: Robot | null, firing: boolean) {
    const g = r.groups[gi];
    g.next -= DT;
    if (g.reload > 0) {
      g.reload -= DT;
      if (g.reload > 0) return;
      g.reload = 0; g.ammo = g.max;
    }
    let blocked = !firing;
    if (firing && target) {
      const yaw = Math.atan2(target.m.x - r.m.x, target.m.z - r.m.z);
      blocked = Math.abs(wrapAngle(yaw - r.torso)) > FIRE_ARC;
    }
    if (blocked) {
      if (g.next < 0) g.next = 0;
      g.idle += DT;
      // Si dejás de tirar, el cargador se va llenando solo.
      if (g.max && g.idle > 1.2 && g.ammo < g.max) g.ammo = Math.min(g.max, g.ammo + (g.max / g.w.reload) * DT);
      return;
    }
    g.idle = 0;
    const every = g.w.interval / g.count / (r.overT > 0 ? 1.45 : 1);
    while (g.next <= 0 && (!g.max || g.ammo >= 1)) {
      g.next += every;
      if (g.max) g.ammo -= 1;
      this.fire(s, r, gi, g, target);
      r.protectT = 0;
    }
    if (g.max && g.ammo < 1) { g.reload = g.w.reload; g.ammo = 0; }
  }

  private fire(s: Slot, r: Robot, gi: number, g: Group, target: Robot | null) {
    const mount = g.mount;
    g.mount = (g.mount + 1) % g.count;
    const total = r.groups[0].count + r.groups[1].count;
    const k = gi === 0 ? mount : r.groups[0].count + mount;
    const side = total > 1 ? (k % 2 ? 1 : -1) * (k >= 2 ? 0.6 : 1) : 0;
    const fx = Math.sin(r.torso), fz = Math.cos(r.torso);
    const cy = r.m.y + r.def.height * 0.62;
    let ox = r.m.x + fx * r.def.radius * 0.9 + fz * side * r.def.radius * 0.85;
    let oz = r.m.z + fz * r.def.radius * 0.9 - fx * side * r.def.radius * 0.85;
    // Si el cañón atraviesa una pared, el tiro sale del centro del robot.
    if (!clearLine(this.map, r.m.x, cy, r.m.z, ox, cy, oz)) { ox = r.m.x; oz = r.m.z; }
    for (let p = 0; p < g.w.pellets; p++) this.launch(s, r, g.w, g.w.damage * r.def.power, ox, cy, oz, target, g.w.spread, gi, mount, false);
  }

  private launch(
    s: Slot, r: Robot, w: WeaponDef, dmg: number, ox: number, oy: number, oz: number,
    target: Robot | null, spread: number, group: number, mount: number, special: boolean,
  ) {
    let vx: number, vy: number, vz: number, left = w.range * 1.12;
    const j = () => (this.rng() + this.rng() - 1) * spread;
    let ax: number, ay: number, az: number;
    if (target) {
      const d = Math.hypot(target.m.x - ox, target.m.z - oz);
      const t = (w.kind === 'arc' ? Math.max(0.7, d / w.speed) : d / w.speed) * w.lead;
      ax = target.m.x + target.avgVx * t;
      az = target.m.z + target.avgVz * t;
      ay = w.kind === 'arc' ? target.m.y : target.m.y + target.def.height * 0.52;
    } else {
      const far = w.kind === 'arc' ? w.range * 0.7 : w.range;
      const cp = Math.cos(s.input.pitch);
      ax = ox + Math.sin(s.input.yaw) * cp * far;
      az = oz + Math.cos(s.input.yaw) * cp * far;
      ay = w.kind === 'arc' ? 0 : oy + Math.sin(s.input.pitch) * far;
    }
    if (w.kind === 'arc') {
      let dx = ax - ox, dz = az - oz;
      const d = Math.hypot(dx, dz) || 1, lim = Math.min(d, w.range) / d;
      dx *= lim * (1 + j()); dz *= lim * (1 + j());
      const t = Math.max(0.7, (d * lim) / w.speed);
      vx = dx / t + j() * 20; vz = dz / t + j() * 20;
      vy = (ay - oy + 0.5 * ARC_GRAVITY * t * t) / t;
      left = 400;
    } else {
      let dx = ax - ox, dy = ay - oy, dz = az - oz;
      const d = Math.hypot(dx, dy, dz) || 1;
      dx /= d; dy /= d; dz /= d;
      const h = Math.hypot(dx, dz) || 1e-3;
      const a = j(), b = j();
      vx = (dx + (dz / h) * a) * w.speed;
      vz = (dz - (dx / h) * a) * w.speed;
      vy = (dy + b + (w.kind === 'rocket' ? 0.22 + this.rng() * 0.15 : 0)) * w.speed;
    }
    const id = this.nextId;
    this.nextId = (this.nextId % 65535) + 1;
    const ti = target && w.homing ? target.slot : NO_TARGET;
    this.projectiles.push({ id, w, owner: s.idx, team: s.team, dmg, x: ox, y: oy, z: oz, vx, vy, vz, left, target: ti });
    this.shots.push({ id, owner: s.idx, group, mount, target: ti, x: ox, y: oy, z: oz, vx, vy, vz, special });
  }

  private stepProjectiles() {
    let n = 0;
    for (const p of this.projectiles) if (this.stepProjectile(p)) this.projectiles[n++] = p;
    this.projectiles.length = n;
  }
  /** Devuelve false cuando el proyectil terminó. */
  private stepProjectile(p: Projectile): boolean {
    if (p.w.kind === 'arc') p.vy -= ARC_GRAVITY * DT;
    else if (p.target !== NO_TARGET) {
      const t = this.slots[p.target]?.robot;
      if (!t || !this.visibleTo(t, p.team)) p.target = NO_TARGET;
      else steer(p, t.m.x, t.m.y + t.def.height * 0.5, t.m.z, p.w.homing * DT, p.w.speed);
    }
    const x1 = p.x + p.vx * DT, y1 = p.y + p.vy * DT, z1 = p.z + p.vz * DT;
    let t = traceMap(this.map, p.x, p.y, p.z, x1, y1, z1);
    let hit: Robot | null = null;
    const fat = p.w.kind === 'flame' ? 1 : p.w.kind === 'rocket' ? 0.4 : 0.15;
    for (const s of this.slots) {
      const r = s.robot;
      if (!r || r.team === p.team) continue;
      const k = segVsRobot(p.x, p.y, p.z, x1, y1, z1, r.m.x, r.m.y, r.m.z, r.def.radius + fat, r.def.height);
      if (k <= 1 && k < t) { t = k; hit = r; }
    }
    if (t <= 1) {
      const hx = p.x + (x1 - p.x) * t, hy = p.y + (y1 - p.y) * t, hz = p.z + (z1 - p.z) * t;
      this.hits.push({ id: p.id, x: hx, y: Math.max(0, hy), z: hz, robot: hit !== null });
      if (hit) this.damage(hit, p.owner, p.dmg, p.w.name);
      if (p.w.splash) this.splash(p, hx, hy, hz, hit);
      return false;
    }
    p.left -= Math.hypot(x1 - p.x, y1 - p.y, z1 - p.z);
    p.x = x1; p.y = y1; p.z = z1;
    return p.left > 0 && Math.abs(p.x) < 160 && Math.abs(p.z) < 160;
  }
  private splash(p: Projectile, x: number, y: number, z: number, direct: Robot | null) {
    // Se retrocede un poco para no empezar adentro de la pared que chocó.
    const l = Math.hypot(p.vx, p.vy, p.vz) || 1;
    const bx = x - (p.vx / l) * 0.4, by = Math.max(0.3, y - (p.vy / l) * 0.4), bz = z - (p.vz / l) * 0.4;
    for (const s of this.slots) {
      const r = s.robot;
      if (!r || r === direct || r.team === p.team) continue;
      const cy = clamp(by, r.m.y, r.m.y + r.def.height);
      const d = Math.max(0, Math.hypot(r.m.x - x, cy - y, r.m.z - z) - r.def.radius);
      if (d > p.w.splash || !clearLine(this.map, bx, by, bz, r.m.x, r.m.y + r.def.height * 0.6, r.m.z)) continue;
      this.damage(r, p.owner, p.dmg * (1 - 0.65 * (d / p.w.splash)), p.w.name);
    }
  }

  damage(r: Robot, from: number, amount: number, how: string) {
    if (r.protectT > 0 || r.hp <= 0) return;
    if (r.markedT > 0) amount *= 1.25;
    if (r.corazaT > 0) amount *= 0.5;
    let shielded = false;
    let hpLoss = amount;
    if (r.shield > 0) {
      const a = Math.min(r.shield, amount);
      r.shield -= a; hpLoss -= a; shielded = hpLoss <= 0;
      if (r.shield <= 0) r.shieldT = 0;
    }
    const attacker = this.slots[from];
    const dealt = amount - Math.max(0, hpLoss - r.hp);
    r.hp -= hpLoss;
    attacker.damage += dealt;
    if (attacker.robot) this.stat(attacker.robot).dmg += dealt;
    r.hurtBy.set(from, this.time);
    r.lastHurt = this.time;
    const e = this.dmg.find((q) => q.from === from && q.to === r.slot);
    if (e) { e.amount += dealt; e.shielded &&= shielded; } else this.dmg.push({ from, to: r.slot, amount: dealt, shielded });
    if (r.hp <= 0) this.kill(r, from, how);
  }

  private kill(r: Robot, by: number, how: string) {
    const s = this.slots[r.slot];
    if (s.robot !== r) return;
    s.robot = null;
    s.deaths++;
    this.stat(r).deaths++;
    s.readyAt[r.deckIdx] = this.mode.lives ? Infinity : this.time + this.mode.repair;
    s.respawnAt = this.time + RESPAWN_WAIT;
    s.out = this.mode.lives && this.robotsLeft(s) === 0;
    if (by >= 0 && by !== r.slot) {
      const k = this.slots[by];
      k.kills++;
      if (k.robot) this.stat(k.robot).kills++;
      if (this.mode.id === 'balizas') this.score[s.team as 0 | 1] = Math.max(0, this.score[s.team as 0 | 1] - 5);
      else if (this.mode.teams) this.score[k.team as 0 | 1]++;
      for (const [i, t] of r.hurtBy) if (i !== by && this.time - t < ASSIST_WINDOW) this.slots[i].assists++;
    }
    this.events.push({ t: 'kill', v: r.slot, k: by, how });
    this.deckDirty.add(s.idx);
  }
  /** Abandonar el robot. Si alguien lo venía dañando, se lleva el mérito. */
  eject(s: Slot) {
    const r = s.robot;
    if (!r || this.warmup > 0) return;
    let by = -1, last = this.time - 8;
    for (const [i, t] of r.hurtBy) if (t > last) { last = t; by = i; }
    this.kill(r, by, 'Abandono');
  }

  /* ---------------- Habilidades ---------------- */
  private cast(s: Slot, r: Robot, target: Robot | null) {
    if (r.cooldown > 0 || r.jamT > 0) return;
    const a = ABILITIES[r.def.ability];
    const m = r.m;
    const enemiesIn = (radius: number) => this.slots.flatMap((o) =>
      o.robot && o.robot.team !== r.team && o.robot.protectT <= 0 && Math.hypot(o.robot.m.x - m.x, o.robot.m.z - m.z) <= radius ? [o.robot] : []);
    switch (a.id) {
      case 'domo': r.shield = 5500; r.shieldT = a.duration; break;
      case 'coraza': r.corazaT = a.duration; break;
      case 'niebla': r.stealthT = a.duration; break;
      case 'sobrecarga': r.overT = a.duration; break;
      case 'taller': r.workshopT = a.duration; break;
      case 'pisoton':
        for (const e of enemiesIn(20)) { this.damage(e, s.idx, 1100, a.name); e.slowT = 2.5; e.slowMul = 0.5; }
        break;
      case 'pulso':
        for (const e of enemiesIn(28)) { e.jamT = a.duration; e.slowT = a.duration; e.slowMul = 0.65; }
        break;
      case 'rafaga': case 'salto':
        if (!moveAbility(m, a.id, s.input.mx, s.input.mz, s.input.yaw)) return;
        break;
      case 'marca':
        if (!target) return;
        target.markedT = a.duration;
        break;
      case 'enjambre':
        if (!target) return;
        for (let i = 0; i < 10; i++) {
          this.launch(s, r, WEAPONS.avispero, 185, m.x, m.y + r.def.height, m.z, target, 0.55, 0, i, true);
        }
        r.protectT = 0;
        break;
      case 'arpon': {
        if (!target) return;
        const dx = target.m.x - m.x, dz = target.m.z - m.z, d = Math.hypot(dx, dz);
        const cy = m.y + r.def.height * 0.6;
        if (d > 60 || !clearLine(this.map, m.x, cy, m.z, target.m.x, target.m.y + target.def.height * 0.6, target.m.z)) return;
        const go = Math.max(0, d - r.def.radius - target.def.radius - 4);
        m.dashT = Math.min(a.duration, go / 60 + DT); m.dashX = (dx / d) * 60; m.dashZ = (dz / d) * 60;
        const up = target.m.y - m.y;
        if (up > 1) { m.vy = Math.sqrt(2 * GRAVITY * (up + 2)); m.grounded = false; m.y += 0.05; }
        target.slowT = 1.8; target.slowMul = 0.6;
        break;
      }
    }
    r.cooldown = a.cooldown;
    this.events.push({ t: 'cast', i: s.idx, ability: a.id, target: target ? target.slot : NO_TARGET });
  }

  /* ---------------- Objetivos ---------------- */
  private stepBeacons() {
    this.beacons.forEach((b, bi) => {
      const power: [number, number] = [0, 0];
      const near: Slot[] = [];
      for (const s of this.slots) {
        const r = s.robot;
        if (!r || Math.hypot(r.m.x - b.x, r.m.z - b.z) > BEACON_RADIUS) continue;
        power[s.team as 0 | 1] += r.def.capture;
        near.push(s);
      }
      const push = clamp(power[1] - power[0], -2.6, 2.6);
      if (!push) return;
      const before = b.progress;
      b.progress = clamp(b.progress + (push * DT) / 7, -1, 1);
      const team = push > 0 ? 1 : 0;
      if (b.owner === 1 - team && Math.sign(before) !== Math.sign(b.progress)) b.owner = -1;
      if (b.owner !== team && b.progress === (team ? 1 : -1)) {
        b.owner = team;
        const by = near.filter((s) => s.team === team);
        for (const s of by) s.captures++;
        this.events.push({ t: 'capture', b: bi, team, by: by.map((s) => s.idx) });
      }
    });
    if (this.tick % TICK_RATE === 0) {
      const own = [0, 0];
      for (const b of this.beacons) if (b.owner >= 0) own[b.owner]++;
      const diff = own[0] - own[1];
      if (diff) {
        const loser = diff > 0 ? 1 : 0;
        this.score[loser] = Math.max(0, this.score[loser] - (0.6 + Math.abs(diff) * 0.6));
      }
    }
  }
  private stepRepairs() {
    this.map.repairs.forEach((p, i) => {
      if (this.repairAt[i] > this.time) return;
      for (const s of this.slots) {
        const r = s.robot;
        if (!r || r.hp > r.def.hp * 0.98 || Math.hypot(r.m.x - p.x, r.m.z - p.z) > REPAIR_RADIUS) continue;
        this.heal(r, r.def.hp * 0.25);
        this.repairAt[i] = this.time + REPAIR_COOLDOWN;
        this.events.push({ t: 'repair', i: s.idx, pad: i });
        return;
      }
    });
  }
  private checkEnd() {
    const end = (winner: number, reason: EndReason) => { this.result = { winner, reason }; };
    if (!this.mode.teams) {
      const top = [...this.slots].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0];
      if (top.kills >= this.mode.goal) end(top.team, 'meta');
      else if (this.time >= this.mode.time) end(top.team, 'tiempo');
      return;
    }
    const alive = [0, 1].map((t) => this.slots.some((s) => s.team === t && !s.out));
    if (!alive[0] || !alive[1]) return end(alive[0] ? 0 : alive[1] ? 1 : -1, 'robots');
    if (this.mode.beacons) {
      if (this.score[0] <= 0) return end(1, 'reserva');
      if (this.score[1] <= 0) return end(0, 'reserva');
    }
    if (this.time >= this.mode.time) {
      const pts = this.mode.beacons ? this.score
        : [0, 1].map((t) => this.slots.reduce((n, s) => n + (s.team === t ? this.robotsLeft(s) : 0), 0));
      end(pts[0] === pts[1] ? -1 : pts[0] > pts[1] ? 0 : 1, 'tiempo');
    }
  }

  /* ---------------- Salida ---------------- */
  state(): MatchState {
    const r1 = (n: number) => Math.round(n * 100) / 100;
    return {
      time: r1(Math.max(0, this.mode.time - this.time)),
      score: [Math.ceil(this.score[0]), Math.ceil(this.score[1])],
      beacons: this.beacons.map((b) => ({ o: b.owner, p: r1(b.progress) })),
      repairs: this.repairAt.map((t) => t <= this.time),
      rows: this.slots.map((s) => ({
        i: s.idx, k: s.kills, d: s.deaths, a: s.assists, dmg: Math.round(s.damage), cap: s.captures, left: this.robotsLeft(s),
      })),
    };
  }
  snapshotFor(idx: number): Snapshot {
    const me = this.slots[idx];
    const robots: P.RobotSnap[] = [];
    for (const s of this.slots) {
      const r = s.robot;
      // Un robot en niebla directamente no se manda: no hay nada que espiar.
      if (!r || !this.visibleTo(r, me.team)) continue;
      const flags = P.F_ALIVE
        | (r.shield > 0 ? P.F_SHIELD : 0) | (r.stealthT > 0 ? P.F_STEALTH : 0) | (r.corazaT > 0 ? P.F_CORAZA : 0)
        | (r.overT > 0 ? P.F_OVER : 0) | (r.markedT > 0 ? P.F_MARKED : 0) | (r.jamT > 0 ? P.F_JAMMED : 0)
        | (r.healingT > 0 ? P.F_HEALING : 0) | (r.m.grounded ? 0 : P.F_AIR) | (r.protectT > 0 ? P.F_PROTECTED : 0);
      robots.push({ i: s.idx, flags, x: r.m.x, y: r.m.y, z: r.m.z, yaw: r.torso, hp: r.hp, shield: r.shield, target: s.input.target });
    }
    const r = me.robot;
    const wait = (g: Group) => (g.reload > 0 ? g.reload : Math.max(0, g.next));
    return {
      tick: this.tick, robots, shots: this.shots, hits: this.hits, dmg: this.dmg,
      self: r && {
        ack: me.input.seq, x: r.m.x, y: r.m.y, z: r.m.z, vx: r.m.vx, vy: r.m.vy, vz: r.m.vz,
        dashT: r.m.dashT, dashX: r.m.dashX, dashZ: r.m.dashZ, speedMul: r.m.speedMul,
        ammo: r.groups.map((g) => (g.max ? g.ammo : -1)) as [number, number],
        reload: r.groups.map(wait) as [number, number],
        cooldown: r.jamT > 0 ? Math.max(r.cooldown, r.jamT) : r.cooldown,
      },
    };
  }
  private stat(r: Robot) {
    let s = this.stats.get(r.def.id);
    if (!s) this.stats.set(r.def.id, (s = { dmg: 0, kills: 0, deaths: 0, alive: 0 }));
    return s;
  }
}

function steer(p: Projectile, tx: number, ty: number, tz: number, max: number, speed: number) {
  const l = Math.hypot(p.vx, p.vy, p.vz) || 1;
  const ax = p.vx / l, ay = p.vy / l, az = p.vz / l;
  let bx = tx - p.x, by = ty - p.y, bz = tz - p.z;
  const bl = Math.hypot(bx, by, bz) || 1;
  bx /= bl; by /= bl; bz /= bl;
  const ang = Math.acos(clamp(ax * bx + ay * by + az * bz, -1, 1));
  const k = ang < 1e-3 ? 1 : Math.min(1, max / ang);
  const nx = ax + (bx - ax) * k, ny = ay + (by - ay) * k, nz = az + (bz - az) * k;
  const nl = Math.hypot(nx, ny, nz) || 1;
  p.vx = (nx / nl) * speed; p.vy = (ny / nl) * speed; p.vz = (nz / nl) * speed;
}
