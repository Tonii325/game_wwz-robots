/** Una sala: gente esperando, una partida en curso, o las dos cosas una detrás de la otra. */
import type { WebSocket } from 'ws';
import { DT, TICK_RATE } from '../shared/constants.ts';
import type { DeckEntry } from '../shared/robots.ts';
import { MAP_IDS } from '../shared/maps.ts';
import type { MapId } from '../shared/maps.ts';
import { MODES } from '../shared/modes.ts';
import type { ModeId } from '../shared/modes.ts';
import { encodeSnapshot } from '../shared/protocol.ts';
import type { Difficulty, InputFrame, ServerMsg, SlotInfo } from '../shared/protocol.ts';
import { World } from './world.ts';
import type { Slot } from './world.ts';
import { Bot, botDeck, botName } from './bots.ts';

export interface Client {
  ws: WebSocket;
  token: string;
  name: string;
  deck: DeckEntry[];
  room: Room | null;
  /** Lugar que ocupa en la partida, o -1. */
  slot: number;
  team: 0 | 1;
}

const PUBLIC_WAIT = 8;
const BETWEEN_MATCHES = 18;
/** Segundos que se espera a alguien que perdió la conexión, si no hay bots que lo cubran. */
const GRACE = 20;
const MAX_BUFFERED = 256 * 1024;

export const send = (c: Client, m: ServerMsg) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };

export class Room {
  readonly code: string | null;
  mode: ModeId;
  map: MapId;
  difficulty: Difficulty = 'normal';
  bots = true;
  clients: Client[] = [];
  world: World | null = null;
  private brains = new Map<number, Bot>();
  /** Lugares reservados para quien se le cortó la conexión. */
  private reserved = new Map<string, number>();
  /** Lugares sin nadie en una sala sin bots. */
  private vacant = new Set<number>();
  /** Quienes se cayeron en una sala sin bots, con el momento en que pierden el lugar. */
  private absent = new Map<number, number>();
  private countdown: number | null = null;
  private ended = false;

  constructor(code: string | null, mode: ModeId, map: MapId | null) {
    this.code = code;
    this.mode = mode;
    this.map = map ?? this.randomMap();
  }
  private randomMap(): MapId { return MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)]; }
  get host(): Client | undefined { return this.clients[0]; }
  get empty() { return this.clients.length === 0; }
  get playing() { return this.world !== null && !this.ended; }
  get full() { return this.clients.length >= MODES[this.mode].slots; }
  /** ¿Conviene mandar a alguien nuevo acá desde partida rápida? */
  joinable(mode: ModeId): boolean {
    if (this.code !== null || this.mode !== mode || this.full) return false;
    if (!this.playing) return true;
    const w = this.world!;
    // Entrar sobre el final no es divertido.
    return w.time < w.mode.time * 0.5 && w.slots.some((s) => s.bot && !s.out);
  }
  /** ¿Hay dónde sentarse ahora mismo? Con la partida empezada hace falta un bot o un lugar vacío. */
  hasSeat(token: string): boolean {
    if (!this.playing) return !this.full;
    return this.reserved.has(token) || this.bestBotSlot(this.world!) !== undefined;
  }

  /* ---------------- Entradas y salidas ---------------- */
  join(c: Client) {
    c.room = this; c.slot = -1;
    c.team = this.clients.filter((o) => o.team === 0).length <= this.clients.filter((o) => o.team === 1).length ? 0 : 1;
    this.clients.push(c);
    if (this.playing) {
      const old = this.reserved.get(c.token);
      const w = this.world!;
      const s = old !== undefined && w.slots[old].bot ? w.slots[old] : this.bestBotSlot(w);
      if (s) return this.takeSlot(c, s);
    }
    if (this.code === null && this.countdown === null && !this.world) this.countdown = PUBLIC_WAIT;
    this.sendLobby();
  }
  private bestBotSlot(w: World): Slot | undefined {
    const humans = [0, 1].map((t) => w.slots.filter((s) => !s.bot && s.team === t).length);
    return w.slots.filter((s) => (s.bot && !s.out && !this.absent.has(s.idx)) || this.vacant.has(s.idx))
      .sort((a, b) => (w.mode.teams ? humans[a.team] - humans[b.team] : 0) || w.robotsLeft(b) - w.robotsLeft(a))[0];
  }
  private takeSlot(c: Client, s: Slot) {
    const w = this.world!;
    const returning = this.reserved.get(c.token) === s.idx;
    this.reserved.delete(c.token);
    this.brains.delete(s.idx);
    this.absent.delete(s.idx);
    if (this.vacant.delete(s.idx)) s.out = false;
    s.bot = false; s.name = c.name; c.slot = s.idx;
    if (!returning) {
      // Hereda la cantidad de robots que le quedaban al bot, pero con su propio mazo.
      if (s.robot) { this.broadcast({ t: 'kill', v: s.idx, k: -1, how: 'Relevo' }); s.robot = null; }
      s.deck = c.deck;
      s.respawnAt = w.time;
    }
    w.resetInput(s);
    this.sendMatch(c);
    this.broadcast({ t: 'slots', slots: this.slotInfo() });
  }
  leave(c: Client, dropped: boolean) {
    this.clients = this.clients.filter((o) => o !== c);
    const w = this.world;
    if (w && !this.ended && c.slot >= 0) {
      const s = w.slots[c.slot];
      if (dropped) this.reserved.set(c.token, s.idx);
      s.bot = true;
      if (this.bots) this.brains.set(s.idx, new Bot(w, this.difficulty));
      else if (dropped) {
        w.resetInput(s);
        this.absent.set(s.idx, w.time + GRACE);
      } else this.vacate(s);
      this.broadcast({ t: 'slots', slots: this.slotInfo() });
    }
    c.room = null; c.slot = -1;
    this.sendLobby();
  }
  private vacate(s: Slot) {
    if (s.robot) this.broadcast({ t: 'kill', v: s.idx, k: -1, how: 'Relevo' });
    s.robot = null; s.out = true;
    this.absent.delete(s.idx); this.vacant.add(s.idx);
    for (const [token, i] of this.reserved) if (i === s.idx) this.reserved.delete(token);
  }
  canReclaim(token: string) { return this.playing && this.reserved.has(token); }

  /* ---------------- Sala de espera ---------------- */
  configure(c: Client, o: { mode?: ModeId; map?: MapId; difficulty?: Difficulty; bots?: boolean }) {
    if (c !== this.host || this.code === null || this.playing) return;
    if (o.mode && this.clients.length <= MODES[o.mode].slots) this.mode = o.mode;
    if (o.map) this.map = o.map;
    if (o.difficulty) this.difficulty = o.difficulty;
    if (o.bots !== undefined) this.bots = o.bots;
    this.sendLobby();
  }
  setTeam(c: Client, team: 0 | 1) {
    if (this.playing || this.code === null) return;
    if (this.clients.filter((o) => o !== c && o.team === team).length >= MODES[this.mode].slots / 2) return;
    c.team = team;
    this.sendLobby();
  }
  requestStart(c: Client): string | null {
    if (c !== this.host || this.code === null || this.playing) return null;
    if (!this.bots) {
      const n = this.clients.length;
      if (n < 2) return 'Sin bots hacen falta al menos 2 jugadores. Invitá a alguien o activá los bots.';
      if (MODES[this.mode].teams && new Set(this.clients.map((o) => o.team)).size < 2) return 'Tiene que haber alguien en cada equipo.';
    }
    this.begin();
    return null;
  }
  sendLobby() {
    if (this.playing) return;
    for (const c of this.clients) {
      send(c, {
        t: 'lobby', code: this.code, host: c === this.host, mode: this.mode, map: this.map, difficulty: this.difficulty, bots: this.bots,
        slots: MODES[this.mode].slots, startsIn: this.countdown === null ? null : Math.ceil(this.countdown),
        players: this.clients.map((o) => ({ name: o.name, team: o.team, you: o === c, host: this.code !== null && o === this.host })),
      });
    }
  }

  /* ---------------- Partida ---------------- */
  private begin() {
    const w = new World(this.mode, this.map);
    this.world = w; this.ended = false; this.countdown = null;
    this.brains.clear(); this.reserved.clear(); this.vacant.clear(); this.absent.clear();
    const { slots, teams } = w.mode;
    const names = new Set(this.clients.map((c) => c.name));
    const left = [...this.clients];
    for (let i = 0; i < slots; i++) {
      const team = i % 2;
      // Primero cada uno en su equipo; si no hay lugar, donde entre.
      let k = teams ? left.findIndex((c) => c.team === team) : 0;
      if (teams && k < 0 && left.length >= slots - i) k = 0;
      const c = left[k];
      if (c) {
        left.splice(k, 1);
        c.slot = w.addSlot(c.name, team, false, c.deck).idx;
        c.team = team as 0 | 1;
      } else {
        const s = w.addSlot(this.bots ? botName(names) : 'Libre', team, true, botDeck());
        if (this.bots) this.brains.set(s.idx, new Bot(w, this.difficulty));
        else { s.out = true; this.vacant.add(s.idx); }
      }
    }
    for (const c of this.clients) this.sendMatch(c);
  }
  private slotInfo(): SlotInfo[] {
    return this.world!.slots.filter((s) => !this.vacant.has(s.idx)).map((s) => ({ idx: s.idx, name: s.name, team: s.team, bot: s.bot }));
  }
  private sendMatch(c: Client) {
    const w = this.world!;
    send(c, {
      t: 'match', mode: this.mode, map: this.map, you: c.slot, slots: this.slotInfo(), state: w.state(), warmup: w.warmup,
      robots: w.slots.flatMap((s) => (s.robot ? [w.spawnInfo(s.robot)] : [])),
    });
    this.sendDeck(c);
  }
  private sendDeck(c: Client) {
    const w = this.world, s = w?.slots[c.slot];
    if (!w || !s) return;
    send(c, { t: 'deck', deck: s.deck, state: w.deckState(s), canDeploy: w.canDeploy(s), wait: Math.max(0, s.respawnAt - w.time), out: s.out });
  }
  private broadcast(m: ServerMsg) {
    const raw = JSON.stringify(m);
    for (const c of this.clients) if (c.slot >= 0 && c.ws.readyState === 1) c.ws.send(raw);
  }

  input(c: Client, i: InputFrame) { if (this.playing && c.slot >= 0) this.world!.queueInput(c.slot, i); }
  deploy(c: Client, slot: number, at: number) {
    const s = this.world?.slots[c.slot];
    if (s && this.playing) this.world!.deploy(s, slot, at);
  }
  eject(c: Client) {
    const s = this.world?.slots[c.slot];
    if (s && this.playing) this.world!.eject(s);
  }

  tick() {
    if (this.countdown !== null) {
      const before = Math.ceil(this.countdown);
      this.countdown -= DT;
      if (this.countdown <= 0) {
        if (this.ended) this.map = MAP_IDS[(MAP_IDS.indexOf(this.map) + 1) % MAP_IDS.length];
        if (this.empty) { this.countdown = null; return; }
        this.begin();
        return;
      }
      if (Math.ceil(this.countdown) !== before) this.sendLobby();
    }
    const w = this.world;
    if (!w || this.ended) return;
    for (const [i, t] of this.absent) if (w.time > t) { this.vacate(w.slots[i]); this.broadcast({ t: 'slots', slots: this.slotInfo() }); }
    for (const [i, b] of this.brains) b.update(w, w.slots[i], DT);
    // Los despliegues ocurren entre ticks: se rescatan antes de que step() limpie la lista.
    const early = w.events;
    w.step();
    for (const e of early) this.pushEvent(e);
    for (const e of w.events) this.pushEvent(e);
    w.events = [];
    for (const i of w.deckDirty) {
      const c = this.clients.find((o) => o.slot === i);
      if (c) this.sendDeck(c);
    }
    w.deckDirty.clear();
    for (const c of this.clients) {
      if (c.slot < 0 || c.ws.readyState !== 1 || c.ws.bufferedAmount > MAX_BUFFERED) continue;
      c.ws.send(encodeSnapshot(w.snapshotFor(c.slot)));
    }
    if (w.tick % Math.round(TICK_RATE / 4) === 0) this.broadcast({ t: 'state', s: w.state() });
    if (w.result) this.finish(w);
  }
  private pushEvent(e: ServerMsg) { this.broadcast(e); }
  private finish(w: World) {
    this.ended = true;
    this.reserved.clear();
    const auto = this.code === null;
    this.countdown = auto ? BETWEEN_MATCHES : null;
    this.broadcast({ t: 'end', winner: w.result!.winner, reason: w.result!.reason, state: w.state(), next: auto ? BETWEEN_MATCHES : null });
    for (const c of this.clients) c.slot = -1;
    if (!auto) this.world = null;
    this.sendLobby();
  }
}
