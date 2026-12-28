/**
 * Protocolo de red.
 *  - Lo que pasa pocas veces (salas, apariciones, marcador) viaja en JSON.
 *  - Lo que pasa 30 veces por segundo (posiciones, tiros, impactos) va en binario.
 */
import type { DeckEntry } from './robots.ts';
import type { ModeId } from './modes.ts';
import type { MapId } from './maps.ts';

export type Difficulty = 'facil' | 'normal' | 'dificil';
export const DIFFICULTIES: Difficulty[] = ['facil', 'normal', 'dificil'];

/* ---------- JSON: cliente -> servidor ---------- */
export type ClientMsg =
  | { t: 'hello'; name: string; deck: DeckEntry[]; token?: string }
  | { t: 'quick'; mode: ModeId }
  | { t: 'create'; mode: ModeId; map: MapId; difficulty: Difficulty }
  | { t: 'join'; code: string }
  | { t: 'config'; mode?: ModeId; map?: MapId; difficulty?: Difficulty; bots?: boolean }
  | { t: 'team'; team: 0 | 1 }
  | { t: 'start' }
  | { t: 'leave' }
  | { t: 'deploy'; slot: number; at: number }
  | { t: 'eject' }
  | { t: 'ping'; at: number };

/* ---------- JSON: servidor -> cliente ---------- */
export interface SlotInfo { idx: number; name: string; team: number; bot: boolean }
export interface ScoreRow { i: number; k: number; d: number; a: number; dmg: number; cap: number; left: number }
export interface BeaconState { o: number; p: number }
export interface MatchState {
  time: number;
  score: [number, number];
  beacons: BeaconState[];
  repairs: boolean[];
  rows: ScoreRow[];
}
export interface DeckState { ready: boolean; wait: number }
export type ServerMsg =
  | { t: 'welcome'; token: string; online: number }
  | { t: 'online'; n: number }
  | { t: 'error'; msg: string }
  | {
      t: 'lobby'; code: string | null; host: boolean; mode: ModeId; map: MapId; difficulty: Difficulty; bots: boolean;
      players: { name: string; team: number; you: boolean; host: boolean }[]; startsIn: number | null; slots: number;
    }
  | { t: 'match'; mode: ModeId; map: MapId; you: number; slots: SlotInfo[]; state: MatchState; robots: SpawnInfo[]; warmup: number }
  | { t: 'slots'; slots: SlotInfo[] }
  | ({ t: 'spawn' } & SpawnInfo)
  | { t: 'kill'; v: number; k: number; how: string }
  | { t: 'cast'; i: number; ability: string; target: number }
  | { t: 'capture'; b: number; team: number; by: number[] }
  | { t: 'repair'; i: number; pad: number }
  | { t: 'state'; s: MatchState }
  | { t: 'deck'; deck: DeckEntry[]; state: DeckState[]; canDeploy: boolean; wait: number; out: boolean }
  | { t: 'end'; winner: number; reason: EndReason; state: MatchState; next: number | null }
  | { t: 'left' }
  | { t: 'pong'; at: number };
export interface SpawnInfo { i: number; robot: string; loadout: 0 | 1; x: number; y: number; z: number; yaw: number }

/** Por qué terminó. El texto lo arma cada cliente, porque se cuenta distinto si ganaste o perdiste. */
export type EndReason = 'reserva' | 'robots' | 'tiempo' | 'meta';

/* ---------- Binario ---------- */
export const BIN_INPUT = 1;
export const BIN_SNAPSHOT = 2;

export const BTN_PRIMARY = 1;
export const BTN_SECONDARY = 2;
export const BTN_ABILITY = 4;

export const F_ALIVE = 1;
export const F_SHIELD = 2;
export const F_STEALTH = 4;
export const F_CORAZA = 8;
export const F_OVER = 16;
export const F_MARKED = 32;
export const F_JAMMED = 64;
export const F_HEALING = 128;
export const F_AIR = 256;
export const F_PROTECTED = 512;

const POS = 200;
const ANG = 10000;

export interface InputFrame { seq: number; mx: number; mz: number; yaw: number; pitch: number; buttons: number; target: number }

export function encodeInput(i: InputFrame): ArrayBuffer {
  const b = new ArrayBuffer(11);
  const v = new DataView(b);
  v.setUint8(0, BIN_INPUT);
  v.setUint16(1, i.seq & 0xffff);
  v.setInt8(3, Math.round(i.mx * 127));
  v.setInt8(4, Math.round(i.mz * 127));
  v.setInt16(5, Math.round(i.yaw * ANG));
  v.setInt16(7, Math.round(i.pitch * ANG));
  v.setUint8(9, i.buttons);
  v.setUint8(10, i.target);
  return b;
}
export function decodeInput(v: DataView): InputFrame | null {
  if (v.byteLength !== 11 || v.getUint8(0) !== BIN_INPUT) return null;
  return {
    seq: v.getUint16(1), mx: Math.max(-1, v.getInt8(3) / 127), mz: Math.max(-1, v.getInt8(4) / 127),
    yaw: v.getInt16(5) / ANG, pitch: v.getInt16(7) / ANG, buttons: v.getUint8(9), target: v.getUint8(10),
  };
}
/** Lo mismo que va a leer el servidor: la predicción tiene que usar el valor redondeado. */
export const quantizeMove = (v: number) => Math.max(-1, Math.round(v * 127) / 127);

export interface RobotSnap {
  i: number; flags: number; x: number; y: number; z: number; yaw: number; hp: number; shield: number; target: number;
}
export interface SelfSnap {
  ack: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  dashT: number; dashX: number; dashZ: number; speedMul: number;
  /** Tiros que quedan; -1 si el arma no recarga. */
  ammo: [number, number];
  /** Segundos de recarga o de espera que faltan. */
  reload: [number, number];
  cooldown: number;
}
export interface ShotEvt { id: number; owner: number; group: number; mount: number; target: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; special: boolean }
export interface HitEvt { id: number; x: number; y: number; z: number; robot: boolean }
export interface DmgEvt { from: number; to: number; amount: number; shielded: boolean }
export interface Snapshot { tick: number; robots: RobotSnap[]; self: SelfSnap | null; shots: ShotEvt[]; hits: HitEvt[]; dmg: DmgEvt[] }

const buf = new ArrayBuffer(65536);
const out = new DataView(buf);
const MAX_EVENTS = 250;

export function encodeSnapshot(s: Snapshot): Uint8Array {
  let o = 0;
  const v = out;
  const pos = (n: number) => { v.setInt16(o, Math.max(-32767, Math.min(32767, Math.round(n * POS)))); o += 2; };
  const vel = (n: number) => { v.setInt16(o, Math.max(-32767, Math.min(32767, Math.round(n * 60)))); o += 2; };
  v.setUint8(o, BIN_SNAPSHOT); o += 1;
  v.setUint32(o, s.tick); o += 4;
  v.setUint8(o, s.robots.length); o += 1;
  for (const r of s.robots) {
    v.setUint8(o, r.i); o += 1;
    v.setUint16(o, r.flags); o += 2;
    pos(r.x); pos(r.y); pos(r.z);
    v.setInt16(o, Math.round(r.yaw * ANG)); o += 2;
    v.setUint16(o, Math.max(0, Math.ceil(r.hp))); o += 2;
    v.setUint16(o, Math.max(0, Math.ceil(r.shield))); o += 2;
    v.setUint8(o, r.target); o += 1;
  }
  v.setUint8(o, s.self ? 1 : 0); o += 1;
  if (s.self) {
    const f = s.self;
    v.setUint16(o, f.ack); o += 2;
    for (const n of [f.x, f.y, f.z, f.vx, f.vy, f.vz, f.dashT, f.dashX, f.dashZ, f.speedMul, f.ammo[0], f.ammo[1], f.reload[0], f.reload[1], f.cooldown]) {
      v.setFloat32(o, n); o += 4;
    }
  }
  const shots = s.shots.length > MAX_EVENTS ? s.shots.slice(0, MAX_EVENTS) : s.shots;
  v.setUint8(o, shots.length); o += 1;
  for (const e of shots) {
    v.setUint16(o, e.id); o += 2;
    v.setUint8(o, e.owner); o += 1;
    v.setUint8(o, e.group | (e.mount << 1) | (e.special ? 128 : 0)); o += 1;
    v.setUint8(o, e.target); o += 1;
    pos(e.x); pos(e.y); pos(e.z); vel(e.vx); vel(e.vy); vel(e.vz);
  }
  const hits = s.hits.length > MAX_EVENTS ? s.hits.slice(0, MAX_EVENTS) : s.hits;
  v.setUint8(o, hits.length); o += 1;
  for (const e of hits) {
    v.setUint16(o, e.id); o += 2;
    v.setUint8(o, e.robot ? 1 : 0); o += 1;
    pos(e.x); pos(e.y); pos(e.z);
  }
  const dmg = s.dmg.length > MAX_EVENTS ? s.dmg.slice(0, MAX_EVENTS) : s.dmg;
  v.setUint8(o, dmg.length); o += 1;
  for (const e of dmg) {
    v.setUint8(o, e.from); v.setUint8(o + 1, e.to);
    v.setUint16(o + 2, Math.min(65535, Math.round(e.amount)));
    v.setUint8(o + 4, e.shielded ? 1 : 0);
    o += 5;
  }
  return new Uint8Array(buf.slice(0, o));
}

export function decodeSnapshot(ab: ArrayBuffer): Snapshot {
  const v = new DataView(ab);
  let o = 1;
  const pos = () => { const n = v.getInt16(o) / POS; o += 2; return n; };
  const vel = () => { const n = v.getInt16(o) / 60; o += 2; return n; };
  const f32 = () => { const n = v.getFloat32(o); o += 4; return n; };
  const u8 = () => v.getUint8(o++);
  const u16 = () => { const n = v.getUint16(o); o += 2; return n; };
  const tick = v.getUint32(o); o += 4;
  const robots: RobotSnap[] = [];
  for (let n = u8(); n > 0; n--) {
    const i = u8(), flags = u16(), x = pos(), y = pos(), z = pos();
    const yaw = v.getInt16(o) / ANG; o += 2;
    robots.push({ i, flags, x, y, z, yaw, hp: u16(), shield: u16(), target: u8() });
  }
  let self: SelfSnap | null = null;
  if (u8()) {
    const ack = u16();
    self = {
      ack, x: f32(), y: f32(), z: f32(), vx: f32(), vy: f32(), vz: f32(),
      dashT: f32(), dashX: f32(), dashZ: f32(), speedMul: f32(),
      ammo: [f32(), f32()], reload: [f32(), f32()], cooldown: f32(),
    };
  }
  const shots: ShotEvt[] = [];
  for (let n = u8(); n > 0; n--) {
    const id = u16(), owner = u8(), b = u8(), target = u8();
    shots.push({ id, owner, group: b & 1, mount: (b >> 1) & 63, special: b > 127, target, x: pos(), y: pos(), z: pos(), vx: vel(), vy: vel(), vz: vel() });
  }
  const hits: HitEvt[] = [];
  for (let n = u8(); n > 0; n--) hits.push({ id: u16(), robot: u8() === 1, x: pos(), y: pos(), z: pos() });
  const dmg: DmgEvt[] = [];
  for (let n = u8(); n > 0; n--) dmg.push({ from: u8(), to: u8(), amount: u16(), shielded: u8() === 1 });
  return { tick, robots, self, shots, hits, dmg };
}
