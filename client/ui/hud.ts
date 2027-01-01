/** Todo lo que se ve encima de la batalla. Lo que se mueve con el mundo va en un canvas 2D; el resto, en HTML. */
import * as THREE from 'three';
import { NO_TARGET, clamp } from '../../shared/constants.ts';
import { ABILITIES, ROBOT_BY_ID } from '../../shared/robots.ts';
import type { DeckEntry } from '../../shared/robots.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import { BEACON_NAMES } from '../../shared/maps.ts';
import type { MapDef } from '../../shared/maps.ts';
import type { ServerMsg } from '../../shared/protocol.ts';
import { F_JAMMED, F_MARKED } from '../../shared/protocol.ts';
import { audio } from '../audio.ts';
import type { Battle, Unit } from '../battle.ts';
import { net } from '../net.ts';
import { save, store } from '../store.ts';
import type { Stage } from '../render/stage.ts';
import { clock, fmt, h } from './dom.ts';
import { portraits } from './portraits.ts';

type DeckMsg = Extract<ServerMsg, { t: 'deck' }>;
export type EndMsg = Extract<ServerMsg, { t: 'end' }>;
const ALLY = '#5fd0e0', ENEMY = '#f0674f', BONE = '#f3e7cd', INK = '#141b27', BRASS = '#e0a94f';
const v = new THREE.Vector3();

/** Mapa visto de arriba. El equipo propio siempre arranca a la izquierda. */
class Chart {
  readonly canvas: HTMLCanvasElement;
  private base: HTMLCanvasElement;
  private k: number;
  private sign: number;
  private map: MapDef;
  constructor(map: MapDef, width: number, flip: boolean) {
    this.map = map; this.sign = flip ? -1 : 1;
    const dpr = 2;
    this.k = (width / (map.halfX * 2)) * dpr;
    const mk = () => { const c = document.createElement('canvas'); c.width = width * dpr; c.height = map.halfZ * 2 * this.k; return c; };
    this.canvas = mk(); this.base = mk();
    this.canvas.style.width = `${width}px`;
    const g = this.base.getContext('2d')!;
    g.fillStyle = 'rgba(24,34,48,.82)'; g.fillRect(0, 0, this.base.width, this.base.height);
    const rect = (b: { x: number; z: number; w: number; d: number }, c: string) => {
      const [x, y] = this.at(b.x, b.z);
      g.fillStyle = c; g.fillRect(x - (b.w * this.k) / 2, y - (b.d * this.k) / 2, b.w * this.k, b.d * this.k);
    };
    for (const r of map.ramps) rect(r, '#5d6b78');
    for (const b of map.boxes) rect(b, b.kind === 'plataforma' ? '#6f7d88' : b.kind === 'edificio' ? '#a98f6c' : '#86765f');
  }
  /** +x a la derecha y +z hacia abajo: visto desde arriba, sin espejar. */
  at(x: number, z: number): [number, number] { return [(x * this.sign + this.map.halfX) * this.k, (this.map.halfZ + z * this.sign) * this.k]; }
  draw(b: Battle, big: boolean) {
    const g = this.canvas.getContext('2d')!, s = big ? 2.2 : 1.5;
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.base, 0, 0);
    b.world.map.repairs.forEach((p, i) => {
      const [x, y] = this.at(p.x, p.z);
      g.fillStyle = b.state.repairs[i] ? '#8dffb0' : '#4d6459';
      g.fillRect(x - 1.3 * s, y - 4 * s, 2.6 * s, 8 * s); g.fillRect(x - 4 * s, y - 1.3 * s, 8 * s, 2.6 * s);
    });
    b.state.beacons.forEach((q, i) => {
      const p = b.world.map.beacons[i], [x, y] = this.at(p.x, p.z);
      g.fillStyle = q.o < 0 ? BONE : q.o === b.team ? ALLY : ENEMY;
      g.beginPath(); g.moveTo(x, y - 9 * s); g.lineTo(x + 8 * s, y); g.lineTo(x, y + 9 * s); g.lineTo(x - 8 * s, y); g.fill();
      g.fillStyle = INK; g.font = `800 ${9 * s}px "Alegreya Sans"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(BEACON_NAMES[i], x, y + 0.6 * s);
    });
    for (const u of b.units.values()) {
      if (!u.view.root.visible) continue;
      const [x, y] = this.at(u.x, u.z), yaw = u.own ? b.stageYaw : u.yaw;
      g.save(); g.translate(x, y); g.rotate((this.sign > 0 ? Math.PI : 0) - yaw);
      g.fillStyle = u.own ? BRASS : u.ally ? ALLY : ENEMY; g.strokeStyle = INK; g.lineWidth = s;
      const r = (u.own ? 6.5 : 5) * s;
      g.beginPath(); g.moveTo(0, -r * 1.2); g.lineTo(r * 0.85, r); g.lineTo(0, r * 0.5); g.lineTo(-r * 0.85, r); g.closePath(); g.stroke(); g.fill();
      g.restore();
    }
  }
}

export class Hud {
  readonly el = h('div', { class: 'hud' });
  private b: Battle;
  private stage: Stage;
  private canvas = document.getElementById('mira') as HTMLCanvasElement;
  private g = this.canvas.getContext('2d')!;
  private chart: Chart;
  private bigChart: Chart;
  private top = h('div', { class: 'marcador' });
  private feed = h('ul', { class: 'bajas', 'aria-label': 'Robots destruidos' });
  private big = h('p', { class: 'anuncio' });
  private hint = h('p', { class: 'pista' });
  private status = h('div', { class: 'estado' });
  private table = h('div', { class: 'tabla oculto' });
  private deployEl = h('div', { class: 'despliegue oculto' });
  private netEl = h('span', { class: 'red' });
  private deckMsg: DeckMsg | null = null;
  private deckAt = 0;
  private spawnAt = -1;
  private refs: Record<string, HTMLElement> = {};
  private bigT = 0;
  /** Se muestra al elegir robot: primero de qué trata el modo, después quién te destruyó. */
  private note = '';
  private zoom = 1;
  private W = 0;
  private H = 0;
  private slowT = 0;
  private lastCount = -1;
  private ejectT = 0;
  /** Segundos de ayuda con los controles que quedan. Sólo en las primeras partidas. */
  private tips = 0;
  private last = new Map<HTMLElement, string>();
  private builtFor = '';
  onDeployShown: (open: boolean) => void = () => {};

  constructor(b: Battle, stage: Stage) {
    this.b = b; this.stage = stage;
    this.chart = new Chart(b.world.map, 210, b.team === 1);
    this.bigChart = new Chart(b.world.map, 400, b.team === 1);
    this.buildTop();
    this.el.append(this.top, this.feed, this.big, this.hint, h('div', { class: 'minimapa' }, this.chart.canvas, this.netEl), this.status, this.table, this.deployEl);
    this.note = b.mode.desc;
    this.announce(b.mode.name, 3.5);
    if (store.tips < 2) { this.tips = 16; store.tips++; save(); }
  }
  private set(e: HTMLElement | undefined, t: string) { if (e && this.last.get(e) !== t) { this.last.set(e, t); e.textContent = t; } }
  private style(e: HTMLElement | undefined, k: string, val: string) { if (e && e.style.getPropertyValue(k) !== val) e.style.setProperty(k, val); }

  announce(t: string, secs = 2.2, cls = '') { this.big.textContent = t; this.big.className = `anuncio ver ${cls}`; this.bigT = secs; }

  /* ---------------- Marcador ---------------- */
  private buildTop() {
    const r = this.refs;
    r.time = h('time', {});
    if (this.b.mode.teams) {
      r.ours = h('b', {}); r.theirs = h('b', {});
      r.oursBar = h('i', {}); r.theirsBar = h('i', {});
      const mid = this.b.mode.beacons
        ? h('div', { class: 'balizas' }, this.b.state.beacons.map((_, i) => (r[`b${i}`] = h('span', { class: 'baliza' }, h('em', {}, BEACON_NAMES[i])))))
        : h('span', { class: 'contra' }, 'robots en pie');
      this.top.replaceChildren(h('div', { class: 'bando nuestro' }, r.ours, r.oursBar), h('div', { class: 'medio' }, r.time, mid), h('div', { class: 'bando suyo' }, r.theirs, r.theirsBar));
    } else {
      r.ours = h('b', {}); r.leader = h('span', { class: 'puntero' });
      this.top.replaceChildren(h('div', { class: 'medio solo' }, r.time, h('span', { class: 'puntero' }, r.ours, ` de ${this.b.mode.goal} destruidos`), r.leader));
    }
  }
  private drawTop() {
    const { b, refs: r } = this, s = b.state;
    this.set(r.time, clock(s.time));
    if (b.mode.teams) {
      const t = b.team as 0 | 1, left = (team: number) => s.rows.reduce((n, q) => n + (b.slots.get(q.i)?.team === team ? q.left : 0), 0);
      const val = b.mode.beacons ? (k: 0 | 1) => s.score[k] : (k: 0 | 1) => left(k);
      const total = b.mode.goal, a = val(t), o = val((1 - t) as 0 | 1);
      this.set(r.ours, String(a)); this.set(r.theirs, String(o));
      this.style(r.oursBar, '--v', `${(a / total) * 100}%`); this.style(r.theirsBar, '--v', `${(o / total) * 100}%`);
      const sign = b.team === 1 ? 1 : -1;
      s.beacons.forEach((q, i) => {
        const e = r[`b${i}`], cls = `baliza ${q.o < 0 ? '' : q.o === b.team ? 'mia' : 'suya'}`;
        if (e.className !== cls) e.className = cls;
        this.style(e, '--p', `${Math.abs(q.p) * 100}%`);
        this.style(e, '--c', q.p * sign >= 0 ? ALLY : ENEMY);
      });
    } else {
      const me = s.rows.find((q) => q.i === b.you), top = [...s.rows].sort((x, y) => y.k - x.k)[0];
      this.set(r.ours, String(me?.k ?? 0));
      this.set(r.leader, !top || top.k === 0 ? 'Nadie va ganando todavía' : top.i === b.you ? 'Vas primero' : `Va primero ${b.slots.get(top.i)?.name ?? '?'} con ${top.k}`);
    }
  }

  kill(victim: number, killer: number, how: string) {
    const { b } = this, name = (i: number) => h('span', { class: i === b.you ? 'yo' : b.isAlly(i) ? 'ali' : 'ene' }, b.slots.get(i)?.name ?? '?');
    if (how === 'Relevo') return;
    const li = killer < 0 ? h('li', {}, name(victim), ' abandonó su robot') : h('li', {}, name(killer), h('small', {}, ` ${how} `), name(victim));
    this.feed.prepend(li);
    while (this.feed.children.length > 5) this.feed.lastElementChild!.remove();
    setTimeout(() => li.remove(), 7000);
    if (killer === b.you && victim !== b.you) this.announce(`Destruiste a ${b.slots.get(victim)?.name ?? 'un rival'}`, 1.9, 'menor');
    if (victim === b.you) this.note = killer >= 0 && killer !== b.you ? `Te destruyó ${b.slots.get(killer)?.name ?? 'un rival'} (${how}).` : '';
    if (victim === b.you && killer >= 0) this.announce(`Te destruyó ${b.slots.get(killer)?.name ?? 'un rival'}`, 2.6, 'menor malo');
  }
  capture(i: number, team: number) {
    const ours = team === this.b.team;
    audio.chime(ours ? 'captura' : 'perdida');
    this.announce(ours ? `La baliza ${BEACON_NAMES[i]} es nuestra` : `Perdimos la baliza ${BEACON_NAMES[i]}`, 2.2, ours ? 'menor' : 'menor malo');
  }

  /* ---------------- Estado del robot ---------------- */
  private buildStatus(u: Unit) {
    const lo = u.def.loadouts[u.loadout], a = ABILITIES[u.def.ability], r = this.refs;
    const gun = (g: 0 | 1, m: { weapon: keyof typeof WEAPONS; count: number }) => h('div', { class: 'arma' },
      h('span', { class: 'tecla' }, g ? 'Der' : 'Izq'), h('strong', {}, WEAPONS[m.weapon].name), (r[`a${g}`] = h('b', {})), (r[`r${g}`] = h('i', {})), (r[`s${g}`] = h('em', {})));
    this.status.replaceChildren(
      h('div', { class: 'vida' }, h('span', { class: 'quien' }, u.def.name), (r.hp = h('b', {})), (r.hpBar = h('i', {})), (r.shBar = h('i', { class: 'escudo' }))),
      h('div', { class: 'armas' }, gun(0, lo.primary), gun(1, lo.secondary)),
      h('div', { class: 'poder' }, (r.cdRing = h('i', {})), h('strong', {}, a.name), (r.cd = h('b', {})), h('span', { class: 'tecla' }, 'Espacio')));
  }
  private drawStatus() {
    const { b, refs: r } = this, u = b.me;
    this.status.classList.toggle('oculto', !u);
    if (!u) { this.builtFor = ''; return; }
    const key = `${u.def.id}${u.loadout}`;
    if (this.builtFor !== key) { this.builtFor = key; this.buildStatus(u); }
    const hp = clamp(u.hp / u.def.hp, 0, 1);
    this.set(r.hp, fmt(u.hp));
    this.style(r.hpBar, '--v', `${(hp * 100).toFixed(1)}%`);
    this.style(r.hpBar, '--c', hp > 0.5 ? '#7fc98a' : hp > 0.25 ? BRASS : ENEMY);
    this.style(r.shBar, '--v', `${Math.min(100, (u.shield / 5500) * 100).toFixed(1)}%`);
    const lo = u.def.loadouts[u.loadout];
    ([lo.primary, lo.secondary] as const).forEach((m, g) => {
      const w = WEAPONS[m.weapon], ammo = b.self.ammo[g], rl = b.self.reload[g], max = w.clip * m.count;
      const reloading = ammo === 0 && rl > 0, st = b.weaponStatus(w);
      this.set(r[`a${g}`], ammo < 0 ? '∞' : reloading ? `${rl.toFixed(1).replace('.', ',')} s` : String(Math.floor(ammo)));
      this.style(r[`r${g}`], '--v', `${(ammo < 0 ? clamp(1 - rl / (w.interval / m.count), 0, 1) : reloading ? 1 - rl / w.reload : ammo / max) * 100}%`);
      this.set(r[`s${g}`], reloading ? 'Recargando' : st === 'lejos' ? 'Lejos' : st === 'tapado' ? 'Tapado' : st === 'girando' ? 'Girando' : '');
      r[`s${g}`].parentElement!.classList.toggle('apagada', reloading || st === 'lejos' || st === 'tapado');
    });
    const a = ABILITIES[u.def.ability], cd = b.self.cooldown, jam = (u.flags & F_JAMMED) !== 0;
    this.set(r.cd, jam ? 'Anulada' : cd > 0 ? String(Math.ceil(cd)) : 'Lista');
    this.style(r.cdRing, '--v', `${clamp(1 - cd / a.cooldown, 0, 1) * 100}%`);
    r.cd.parentElement!.classList.toggle('lista', cd <= 0 && !jam);
  }

  /* ---------------- Despliegue ---------------- */
  setDeck(m: DeckMsg) { this.deckMsg = m; this.deckAt = performance.now(); this.renderDeploy(); }
  get deployOpen() { return !this.deployEl.classList.contains('oculto'); }
  private sinceDeck() { return (performance.now() - this.deckAt) / 1000; }

  private renderDeploy() {
    const m = this.deckMsg, { b } = this;
    const open = !!m && !b.me && !b.ended;
    if (this.deployEl.classList.contains('oculto') === open) { this.deployEl.classList.toggle('oculto', !open); this.onDeployShown(open); }
    this.el.classList.toggle('desplegando', open && !m.out);
    this.deployEl.classList.toggle('mirando', open && m.out);
    if (!open) return;
    if (m.out) {
      if (this.deployEl.dataset.out) return;
      this.deployEl.dataset.out = '1';
      b.spectate();
      this.deployEl.replaceChildren(h('h2', {}, 'Te quedaste sin robots'), h('p', {}, 'Tu equipo sigue peleando. Podés mirar cómo termina o buscar otra partida.'),
        h('button', { class: 'chico', onclick: () => net.send({ t: 'leave' }) }, 'Volver al taller'));
      return;
    }
    const own = b.state.beacons.flatMap((q, i) => (q.o === b.team ? [i] : []));
    if (this.spawnAt >= 0 && !own.includes(this.spawnAt)) this.spawnAt = -1;
    const wait = Math.max(0, m.wait - this.sinceDeck());
    const place = (i: number, n: string) => h('button', { class: `opcion${this.spawnAt === i ? ' elegido' : ''}`, 'aria-pressed': String(this.spawnAt === i), onclick: () => { this.spawnAt = i; this.renderDeploy(); } }, n);
    this.deployEl.replaceChildren(
      h('h2', {}, wait > 0.05 ? `Podés volver en ${Math.ceil(wait)}` : 'Elegí un robot para salir'),
      this.note && h('p', { class: 'nota' }, this.note),
      h('div', { class: 'despliegue-cuerpo' },
        h('div', { class: 'lugar' }, this.bigChart.canvas, b.mode.beacons && h('div', { class: 'lugares' }, place(-1, 'Base'), own.map((i) => place(i, `Baliza ${BEACON_NAMES[i]}`)))),
        h('div', { class: 'elegir' }, m.deck.map((d, i) => this.deployCard(m, d, i, wait)))));
  }
  private deployCard(m: DeckMsg, d: DeckEntry, i: number, wait: number) {
    const r = ROBOT_BY_ID[d.robot], st = m.state[i], left = st.wait < 0 ? -1 : Math.max(0, st.wait - this.sinceDeck());
    const lost = left < 0, busy = left > 0.05;
    return h('button', {
      class: `carta rol-${r.role}${lost ? ' perdido' : ''}`, disabled: lost || busy || wait > 0.05,
      onclick: () => net.send({ t: 'deploy', slot: i, at: this.spawnAt }),
    }, h('img', { src: portraits[d.robot], alt: '', draggable: false }), h('span', {}, r.name),
    h('small', {}, lost ? 'Destruido' : busy ? `Se repara en ${Math.ceil(left)} s` : `Tecla ${i + 1}`));
  }
  /** Teclas 1 a 5 para salir rápido. */
  quickDeploy(i: number) { if (this.deployOpen && this.deckMsg && i < this.deckMsg.deck.length) net.send({ t: 'deploy', slot: i, at: this.spawnAt }); }



  /* ---------------- Cuadro a cuadro ---------------- */
  update(dt: number, o: { scoreboard: boolean; eject: boolean }) {
    const { b } = this;
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.big.classList.remove('ver');
    this.drawStatus();
    this.drawOverlay();
    const w = Math.ceil(b.warmup);
    if (w !== this.lastCount) {
      this.lastCount = w;
      if (w > 0 && w <= 5) { this.announce(String(w), 0.9, 'numero'); audio.chime('cuenta'); }
      else if (w === 0 && b.warmup === 0 && b.state.time > b.mode.time - 3) { this.announce('A pelear', 1.6); audio.chime('inicio'); }
    }
    // Abandonar pide mantener la tecla: no se pierde un robot por error.
    this.ejectT = o.eject && b.me && b.warmup === 0 ? this.ejectT + dt : 0;
    if (this.ejectT > 1.4) { this.ejectT = -99; net.send({ t: 'eject' }); }
    const on = b.standingOn(), q = on >= 0 ? b.state.beacons[on] : null;
    if (b.me && this.tips > 0) this.tips -= dt;
    const pads = b.me ? b.world.map.repairs.some((p, i) => b.state.repairs[i] && Math.hypot(p.x - b.me!.x, p.z - b.me!.z) < 14) : false;
    this.set(this.hint, this.ejectT > 0 ? 'Seguí apretando K para abandonar el robot'
      : q && q.o !== b.team ? `Capturando la baliza ${BEACON_NAMES[on]}`
      : pads && b.me!.hp < b.me!.def.hp * 0.9 ? 'Pisá la cruz verde para repararte'
      : b.me && this.tips > 8 ? 'Movete con W A S D. Lo que mires con el mouse queda fijado solo.'
      : b.me && this.tips > 0 ? 'Disparás con los dos botones del mouse. Espacio usa la habilidad.' : '');
    this.slowT -= dt;
    if (this.slowT <= 0) {
      this.slowT = 0.1;
      this.drawTop();
      this.chart.draw(b, false);
      if (this.deployOpen) { this.bigChart.draw(b, true); this.renderDeploy(); }
      this.table.classList.toggle('oculto', !o.scoreboard);
      if (o.scoreboard) this.table.replaceChildren(scoreTable(b));
      this.set(this.netEl, `${net.ping} ms`);
    }
  }

  private project(x: number, y: number, z: number): [number, number, boolean] {
    v.set(x, y, z).project(this.stage.camera);
    return [(v.x * 0.5 + 0.5) * this.W, (-v.y * 0.5 + 0.5) * this.H, v.z < 1];
  }
  private text(t: string, x: number, y: number, size: number, color: string, weight = 700, face = 'Alegreya Sans') {
    const g = this.g;
    g.font = `${weight} ${size}px "${face}"`; g.lineWidth = Math.max(3, size * 0.2); g.strokeStyle = 'rgba(20,27,39,.85)'; g.lineJoin = 'round';
    g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y);
  }
  private drawOverlay() {
    const { g, b, canvas: c } = this, dpr = Math.min(2, devicePixelRatio), cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
    if (c.width !== cw || c.height !== ch || !this.W) {
      c.width = cw; c.height = ch;
      // En monitores grandes la interfaz se agranda (ver #ui en style.css) y esta capa la acompaña.
      this.zoom = Number(getComputedStyle(document.getElementById('ui')!).zoom) || 1;
      this.W = innerWidth / this.zoom; this.H = innerHeight / this.zoom;
    }
    const { W, H } = this, k = dpr * this.zoom;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, W, H);
    if (b.ended) return;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const me = b.me;

    // Balizas: rombo con letra, pegado al borde si queda fuera de cuadro.
    b.state.beacons.forEach((q, i) => {
      const p = b.world.map.beacons[i], y = b.world.beacons[i].y + 16;
      let [x, sy, front] = this.project(p.x, y, p.z);
      const m = 46;
      if (!front) { x = W - x; sy = H - m; }
      const edge = !front || x < m || x > W - m;
      x = clamp(x, m, W - m); sy = clamp(sy, 116, H - 170);
      const s = edge ? 11 : 15, col = q.o < 0 ? BONE : q.o === b.team ? ALLY : ENEMY;
      g.globalAlpha = edge ? 0.6 : 0.95;
      g.beginPath(); g.moveTo(x, sy - s * 1.2); g.lineTo(x + s, sy); g.lineTo(x, sy + s * 1.2); g.lineTo(x - s, sy); g.closePath();
      g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 3; g.stroke(); g.fill();
      g.fillStyle = INK; g.font = `800 ${s * 1.05}px "Alegreya Sans"`; g.fillText(BEACON_NAMES[i], x, sy + 1);
      if (me && !edge) this.text(`${Math.round(Math.hypot(p.x - me.x, p.z - me.z))} m`, x, sy + s * 1.2 + 10, 12, BONE, 500);
      g.globalAlpha = 1;
    });

    // Nombres y vida.
    for (const u of b.units.values()) {
      if (u.own || !u.view.root.visible) continue;
      const [x, y, front] = this.project(u.x, u.y + u.def.height * 1.16, u.z);
      if (!front || x < -80 || x > W + 80 || y < -20 || y > H) continue;
      const d = this.stage.camera.position.distanceTo(v.set(u.x, u.y, u.z)), locked = b.target === u.i;
      if (!u.ally && !locked && !b.sees(u) && !(u.flags & F_MARKED)) continue;
      const w = clamp(1500 / d, 34, 92), col = u.ally ? ALLY : ENEMY;
      g.globalAlpha = u.ally ? 0.8 : 1;
      g.fillStyle = INK; g.fillRect(x - w / 2 - 2, y - 2, w + 4, 8);
      g.fillStyle = col; g.fillRect(x - w / 2, y, (w * u.hp) / u.def.hp, 4);
      if (u.shield > 0) { g.fillStyle = '#d5f2ff'; g.fillRect(x - w / 2, y - 3, w * Math.min(1, u.shield / 5500), 2); }
      if (d < 90 || locked) this.text(`${b.slots.get(u.i)?.name ?? ''}`, x, y - 12, 13, u.ally ? '#c9eef3' : '#ffd9cf', 700);
      if (u.flags & F_MARKED) this.text('Marcado', x, y - 28, 12, '#ff9a80', 800);
      g.globalAlpha = 1;
    }

    // Blanco fijado: cuatro ángulos que se cierran sobre el robot.
    const t = b.target === NO_TARGET ? undefined : b.units.get(b.target);
    if (t && me) {
      const [x, y, front] = this.project(t.x, t.y + t.def.height * 0.5, t.z);
      if (front) {
        const d = Math.max(6, this.stage.camera.position.distanceTo(v.set(t.x, t.y, t.z)));
        const r = clamp((t.def.height * 0.62 * H) / (d * 1.15), 18, 190), lo = me.def.loadouts[me.loadout];
        const ok = b.weaponStatus(WEAPONS[lo.primary.weapon]) === 'lista' || b.weaponStatus(WEAPONS[lo.secondary.weapon]) === 'lista';
        g.strokeStyle = INK; g.lineWidth = 6;
        for (let k = 0; k < 2; k++) {
          g.beginPath();
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const L = r * 0.34;
            g.moveTo(x + sx * r, y + sy * (r - L)); g.lineTo(x + sx * r * 0.96, y + sy * r * 0.96); g.lineTo(x + sx * (r - L), y + sy * r);
          }
          g.stroke();
          g.strokeStyle = ok ? BRASS : '#a9a39a'; g.lineWidth = b.manual ? 3.6 : 2.4;
        }
        this.text(`${Math.round(b.distance(t))} m`, x, y + r + 14, 14, ok ? '#ffe3ab' : '#cfc9bd', 700);
      }
    }
    // Mira.
    if (me) {
      const x = W / 2, y = H / 2;
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 3.6, 0, 7); g.fill();
      g.fillStyle = BONE; g.beginPath(); g.arc(x, y, 2.1, 0, 7); g.fill();
      if (b.hitmark > 0) {
        // Cuatro cuñas que se abren de golpe y se cierran: confirman el acierto sin tapar.
        const o = 6 + b.hitmark * 4, l = 5 + b.hitmark * 6, w = 1.1 + b.hitmark * 1.1;
        g.globalAlpha = Math.min(1, b.hitmark * 1.6); g.fillStyle = '#ffecbe'; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(x + sx * o, y + sy * o); g.lineTo(x + sx * (o + l + w), y + sy * (o + l - w)); g.lineTo(x + sx * (o + l - w), y + sy * (o + l + w)); g.closePath(); }
        g.stroke(); g.fill(); g.globalAlpha = 1;
      }
      // De dónde vienen los golpes.
      for (const q of b.hurts) {
        const a = Math.atan2(q.x - me.x, q.z - me.z) - b.stageYaw;
        g.save(); g.translate(x, y); g.rotate(-a);
        g.fillStyle = `rgba(240,90,70,${0.85 * (1 - q.t / 1.3)})`;
        g.beginPath(); g.moveTo(-34, -118); g.quadraticCurveTo(0, -138, 34, -118); g.quadraticCurveTo(0, -126, -34, -118); g.fill(); g.restore();
      }
    }
    // Números de daño: se acumulan sobre el mismo blanco en vez de llover.
    for (const p of b.popups) {
      const u = b.units.get(p.to);
      if (u) { p.x = u.x; p.y = u.y + u.def.height; p.z = u.z; }
      const [x, y, front] = this.project(p.x, p.y, p.z);
      if (!front) continue;
      g.globalAlpha = clamp((1.1 - p.t) * 2.5, 0, 1);
      const size = clamp(17 + p.amount / 130, 17, 40) * (p.t < 0.12 ? 1.18 : 1);
      this.text(fmt(p.amount), x + 46 + p.dx * 22, y + 12 - p.t * 34, size, p.shielded ? '#bfeaff' : '#ffe3a1', 800, 'Grenze Gotisch Variable');
      g.globalAlpha = 1;
    }
  }
  dispose() { this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.clearRect(0, 0, this.canvas.width, this.canvas.height); this.el.remove(); }
}

export function scoreTable(b: Battle): HTMLElement {
  const rows = (team: number | null) => b.state.rows.filter((r) => b.slots.has(r.i) && (team === null || b.slots.get(r.i)!.team === team)).sort((x, y) => y.k - x.k || y.dmg - x.dmg);
  const one = (title: string | null, cls: string, list: ReturnType<typeof rows>) => h('table', { class: cls }, title && h('caption', {}, title),
    h('thead', {}, h('tr', {}, h('th', {}, 'Jugador'), h('th', {}, 'Destruidos'), h('th', {}, 'Ayudas'), h('th', {}, 'Caídas'), h('th', {}, 'Daño'), b.mode.beacons && h('th', {}, 'Balizas'), b.mode.lives && h('th', {}, 'Robots'))),
    h('tbody', {}, list.map((r) => h('tr', { class: r.i === b.you ? 'yo' : '' }, h('td', {}, b.slots.get(r.i)!.name, b.slots.get(r.i)!.bot && h('small', {}, ' bot')),
      h('td', {}, r.k), h('td', {}, r.a), h('td', {}, r.d), h('td', {}, fmt(r.dmg)), b.mode.beacons && h('td', {}, r.cap), b.mode.lives && h('td', {}, r.left)))));
  return b.mode.teams
    ? h('div', { class: 'tablas' }, one('Tu equipo', 'nuestro', rows(b.team)), one('Rivales', 'suyo', rows(1 - b.team)))
    : h('div', { class: 'tablas' }, one(null, '', rows(null)));
}

/** El motivo del final, contado desde el lado de quien lo lee. */
function why(b: Battle, m: EndMsg): string {
  const won = m.winner === b.team;
  if (!b.mode.teams) {
    const who = b.slots.get(m.winner)?.name ?? 'Un rival';
    if (m.reason === 'meta') return `${won ? 'Llegaste' : `${who} llegó`} primero a ${b.mode.goal} robots destruidos.`;
    return won ? 'Se terminó el tiempo con vos en la punta.' : `Se terminó el tiempo con ${who} en la punta.`;
  }
  if (m.reason === 'reserva') return won ? 'La reserva enemiga llegó a cero.' : 'Nuestra reserva llegó a cero.';
  if (m.reason === 'robots') return m.winner < 0 ? 'Los dos equipos se quedaron sin robots.' : won ? 'El otro equipo se quedó sin robots.' : 'Tu equipo se quedó sin robots.';
  if (m.winner < 0) return 'Se terminó el tiempo y quedaron iguales.';
  const what = b.mode.beacons ? 'más reserva' : 'más robots';
  return `Se terminó el tiempo y ${won ? 'nos' : 'les'} ${b.mode.beacons ? 'quedaba' : 'quedaban'} ${what}.`;
}

export function endView(b: Battle, m: EndMsg, o: { again: () => void; leave: () => void; label: string }): HTMLElement {
  const won = m.winner === b.team, title = m.winner < 0 ? 'Empate' : won ? 'Victoria' : 'Derrota';
  const next = h('p', { class: 'proxima' });
  if (m.next !== null) {
    const end = performance.now() + m.next * 1000;
    const tick = () => { const s = Math.ceil((end - performance.now()) / 1000); next.textContent = s > 0 ? `La próxima partida empieza en ${s}` : 'Preparando la próxima partida'; if (next.isConnected && s > 0) setTimeout(tick, 250); };
    setTimeout(tick);
  }
  return h('div', { class: `final ${m.winner < 0 ? '' : won ? 'gano' : 'perdio'}` }, h('h2', {}, title), h('p', {}, why(b, m)), scoreTable(b), next,
    h('div', { class: 'pie' }, m.next === null && h('button', { class: 'jugar', onclick: o.again }, o.label), h('button', { class: m.next === null ? 'chico' : 'jugar', onclick: o.leave }, 'Volver al taller')));
}
