import type { Difficulty, InputFrame } from '../shared/protocol.ts';
import { BTN_ABILITY, BTN_PRIMARY, BTN_SECONDARY } from '../shared/protocol.ts';
import { NO_TARGET, clamp } from '../shared/constants.ts';
import { ROBOTS } from '../shared/robots.ts';
import type { DeckEntry } from '../shared/robots.ts';
import { clearLine } from '../shared/physics.ts';
import type { Robot, Slot, World } from './world.ts';
import { navFor } from './nav.ts';
import type { NavGrid } from './nav.ts';

const SKILL: Record<Difficulty, { react: number; duty: number; dodge: number; cast: number }> = {
  facil: { react: 1.1, duty: 0.4, dodge: 0.3, cast: 0.25 },
  normal: { react: 0.55, duty: 0.7, dodge: 0.7, cast: 0.6 },
  dificil: { react: 0.2, duty: 1, dodge: 1, cast: 1 },
};

const NAMES = [
  'Tuerca', 'Remache', 'Hollín', 'Bisagra', 'Doña Válvula', 'El Zurdo', 'Pistón', 'Chispa', 'Óxido', 'Mecha',
  'Clavija', 'Tornillo', 'Humo', 'Bronca', 'Cobre Viejo', 'Manivela', 'Sopapa', 'Rulemán', 'Estaño', 'Bujía',
];
export function botName(taken: Set<string>): string {
  const free = NAMES.filter((n) => !taken.has(n));
  const n = free.length ? free[Math.floor(Math.random() * free.length)] : `Bot ${taken.size}`;
  taken.add(n);
  return n;
}
/** Mazo variado: uno de cada rol y el resto al azar. */
export function botDeck(rng: () => number = Math.random): DeckEntry[] {
  const pool = [...ROBOTS].sort(() => rng() - 0.5);
  const pick = (['tanque', 'explorador', 'asalto', 'equilibrado'] as const).map((role) => pool.find((r) => r.role === role)!);
  pick.push(pool.find((r) => !pick.includes(r))!);
  return pick.sort(() => rng() - 0.5).map((r) => ({ robot: r.id, loadout: rng() < 0.5 ? 0 : 1 }));
}

/** Un bot juega con las mismas entradas que una persona: no tiene ninguna ventaja escondida. */
export class Bot {
  private readonly skill;
  private readonly nav: NavGrid;
  private path: { x: number; z: number }[] = [];
  private goal: { x: number; z: number } | null = null;
  private target = NO_TARGET;
  private seenFor = 0;
  private think: number;
  private repath = 0;
  private strafe = 1;
  private strafeT = 0;
  private firing = true;
  private stuck = 0;
  private deployIn: number;
  private mx = 0;
  private mz = 0;

  constructor(world: World, difficulty: Difficulty) {
    this.skill = SKILL[difficulty];
    this.nav = navFor(world.map);
    this.think = world.random() * 0.3;
    this.deployIn = 0.3 + world.random() * 2;
  }

  update(w: World, s: Slot, dt: number): void {
    const r = s.robot;
    if (!r) {
      if (!w.canDeploy(s)) return;
      this.deployIn -= dt;
      if (this.deployIn > 0) return;
      this.deployIn = 0.5 + w.random() * 2;
      this.path = []; this.goal = null; this.target = NO_TARGET;
      this.pickRobot(w, s);
      return;
    }
    this.think -= dt; this.repath -= dt; this.strafeT -= dt;
    if (this.think <= 0) {
      this.think = 0.2 + w.random() * 0.12;
      this.chooseTarget(w, r);
      this.chooseMove(w, s, r);
      this.firing = w.random() < this.skill.duty;
    }
    const t = this.target === NO_TARGET ? null : w.slots[this.target]?.robot ?? null;
    const sees = t !== null && this.sees(w, r, t);
    this.seenFor = sees ? this.seenFor + dt : 0;

    let buttons = 0;
    if (t && this.seenFor > this.skill.react) {
      const d = dist(r, t);
      if (this.firing && d < r.groups[0].w.range) buttons |= BTN_PRIMARY;
      if (this.firing && d < r.groups[1].w.range) buttons |= BTN_SECONDARY;
    } else if (t && r.groups.some((g) => g.w.kind === 'arc') && dist(r, t) < 105) {
      // El mortero sirve igual aunque haya una pared en el medio.
      buttons |= r.groups[0].w.kind === 'arc' ? BTN_PRIMARY : BTN_SECONDARY;
    }
    if (r.cooldown <= 0 && w.random() < this.skill.cast * dt * 4 && this.wantsAbility(r, t, sees)) buttons |= BTN_ABILITY;

    this.follow(r, dt, w);
    const yaw = t ? Math.atan2(t.m.x - r.m.x, t.m.z - r.m.z) : Math.hypot(r.m.vx, r.m.vz) > 1 ? Math.atan2(r.m.vx, r.m.vz) : r.torso;
    const input: InputFrame = { seq: 0, mx: this.mx, mz: this.mz, yaw, pitch: 0, buttons, target: this.target };
    w.setInput(s.idx, input);
  }

  private pickRobot(w: World, s: Slot) {
    const ready = s.readyAt.flatMap((t, i) => (t <= w.time ? [i] : []));
    if (!ready.length) return;
    const own = w.beacons.flatMap((b, i) => (b.owner === s.team ? [i] : []));
    const at = own.length && w.random() < 0.55 ? own[Math.floor(w.random() * own.length)] : -1;
    w.deploy(s, ready[Math.floor(w.random() * ready.length)], at);
  }

  private sees(w: World, r: Robot, t: Robot) {
    return clearLine(w.map, r.m.x, r.m.y + r.def.height * 0.62, r.m.z, t.m.x, t.m.y + t.def.height * 0.55, t.m.z);
  }

  private chooseTarget(w: World, r: Robot) {
    const range = Math.max(r.groups[0].w.range, r.groups[1].w.range) * 1.1;
    let best = NO_TARGET, bs = Infinity;
    for (const s of w.slots) {
      const t = s.robot;
      if (!t || t.team === r.team || !w.visibleTo(t, r.team)) continue;
      const d = dist(r, t);
      if (d > range) continue;
      let score = d * (0.55 + 0.45 * (t.hp / t.def.hp));
      if (!this.sees(w, r, t)) score += 60;
      if (s.idx === this.target) score *= 0.75;
      if (t.markedT > 0) score *= 0.7;
      if (t.shield > 0 || t.protectT > 0) score *= 1.6;
      if (score < bs) { bs = score; best = s.idx; }
    }
    this.target = best;
  }

  private chooseMove(w: World, s: Slot, r: Robot) {
    const t = this.target === NO_TARGET ? null : w.slots[this.target]?.robot ?? null;
    const seen = t !== null && this.sees(w, r, t);
    const hp = r.hp / r.def.hp;
    if (hp < 0.4) {
      const pad = w.map.repairs
        .map((p, i) => ({ p, d: w.repairAt[i] <= w.time + 3 ? Math.hypot(p.x - r.m.x, p.z - r.m.z) : 999 }))
        .sort((a, b) => a.d - b.d)[0];
      if (pad && pad.d < 65) return this.go(r, pad.p);
    }
    if (w.mode.beacons) {
      const b = this.pickBeacon(w, s, r);
      if (b) {
        const d = Math.hypot(b.x - r.m.x, b.z - r.m.z);
        if (d > 7) return this.go(r, b);
        if (seen && t) return this.dance(w, r, t, b);
        this.path = [];
        this.mx = this.mz = 0;
        return;
      }
    }
    if (t && seen) return this.dance(w, r, t, null);
    // Sin nadie a la vista: hacia el enemigo más cercano.
    let near: Robot | null = null, nd = Infinity;
    for (const o of w.slots) {
      if (!o.robot || o.robot.team === r.team || !w.visibleTo(o.robot, r.team)) continue;
      const d = dist(r, o.robot);
      if (d < nd) { nd = d; near = o.robot; }
    }
    this.go(r, near ? near.m : { x: 0, z: 0 });
  }

  private pickBeacon(w: World, s: Slot, r: Robot) {
    let best = null, bs = Infinity;
    for (const b of w.beacons) {
      const d = Math.hypot(b.x - r.m.x, b.z - r.m.z);
      let score = d;
      if (b.owner === s.team) {
        const threat = w.slots.some((o) => o.robot && o.team !== s.team && Math.hypot(o.robot.m.x - b.x, o.robot.m.z - b.z) < 28);
        score += threat ? 10 : 110;
      }
      for (const o of w.slots) {
        if (o === s || !o.robot || o.team !== s.team) continue;
        if (Math.hypot(o.robot.m.x - b.x, o.robot.m.z - b.z) < Math.min(d, 24)) score += 30;
      }
      if (this.goal && Math.hypot(this.goal.x - b.x, this.goal.z - b.z) < 1) score *= 0.8;
      if (score < bs) { bs = score; best = b; }
    }
    return bs > 130 ? null : best;
  }

  /** Pelear de costado manteniendo la distancia cómoda del arma principal. */
  private dance(w: World, r: Robot, t: Robot, hold: { x: number; z: number } | null) {
    this.path = [];
    if (this.strafeT <= 0) {
      this.strafeT = 0.7 + w.random() * 1.4;
      this.strafe = w.random() < 0.5 ? 1 : -1;
    }
    const dx = t.m.x - r.m.x, dz = t.m.z - r.m.z, d = Math.hypot(dx, dz) || 1;
    const want = r.groups[0].w.range * (r.def.role === 'asalto' ? 0.75 : 0.55);
    let fwd = clamp((d - want) / 12, -1, 1);
    let side = this.strafe * this.skill.dodge;
    if (hold) {
      const hx = hold.x - r.m.x, hz = hold.z - r.m.z;
      if (Math.hypot(hx, hz) > 5) { this.set(hx, hz); return; }
      fwd *= 0.2; side *= 0.7;
    }
    for (let k = 0; k < 4; k++) {
      const mx = (dx / d) * fwd + (dz / d) * side, mz = (dz / d) * fwd - (dx / d) * side;
      const l = Math.hypot(mx, mz) || 1, look = 5;
      if (this.nav.isOpen(r.m.x + (mx / l) * look, r.m.z + (mz / l) * look)) { this.set(mx, mz, l); return; }
      if (k === 0) { this.strafe = -this.strafe; side = -side; } else if (k === 1) fwd = -fwd || 0.5; else side = 0;
    }
    this.mx = this.mz = 0;
  }
  private set(x: number, z: number, l = Math.hypot(x, z) || 1) {
    const k = Math.min(1, l) / l;
    this.mx = x * k; this.mz = z * k;
  }

  private go(r: Robot, p: { x: number; z: number }) {
    const moved = !this.goal || Math.hypot(this.goal.x - p.x, this.goal.z - p.z) > 8;
    if ((moved && this.repath <= 0) || (!this.path.length && this.repath <= 0)) {
      this.goal = { x: p.x, z: p.z };
      this.path = this.nav.path(r.m.x, r.m.z, p.x, p.z, r.team === 1) ?? [];
      this.repath = 0.8;
    }
  }
  private follow(r: Robot, dt: number, w: World) {
    if (!this.path.length) return;
    let n = this.path[0];
    while (n && Math.hypot(n.x - r.m.x, n.z - r.m.z) < 2.2) { this.path.shift(); n = this.path[0]; }
    if (!n) { this.mx = this.mz = 0; return; }
    this.set(n.x - r.m.x, n.z - r.m.z, 1 + Math.hypot(n.x - r.m.x, n.z - r.m.z));
    // Trabado contra algo: empujón al azar y recalcular.
    this.stuck = Math.hypot(r.m.vx, r.m.vz) < r.def.speed * 0.2 && w.warmup === 0 ? this.stuck + dt : 0;
    if (this.stuck > 0.7) {
      const a = w.random() * Math.PI * 2;
      this.mx = Math.cos(a); this.mz = Math.sin(a);
      if (this.stuck > 1.1) { this.stuck = 0; this.path = []; this.repath = 0; }
    }
  }

  private wantsAbility(r: Robot, t: Robot | null, sees: boolean): boolean {
    const d = t ? dist(r, t) : Infinity;
    const hp = r.hp / r.def.hp;
    switch (r.def.ability) {
      case 'domo': return sees && hp < 0.95;
      case 'coraza': return hp < 0.75 && sees;
      case 'taller': return hp < 0.8;
      case 'pisoton': return d < 18;
      case 'pulso': return d < 24;
      case 'rafaga': return (sees && hp < 0.8) || (!t && this.path.length > 2);
      case 'niebla': return sees;
      case 'salto': return sees && d < 60;
      case 'sobrecarga': return sees && d < r.groups[0].w.range * 0.9;
      case 'marca': case 'enjambre': return sees;
      case 'arpon': return sees && d > 14 && d < 58 && hp > 0.45;
    }
  }
}
const dist = (a: Robot, b: Robot) => Math.hypot(a.m.x - b.m.x, a.m.z - b.m.z);
