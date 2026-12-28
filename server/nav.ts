import type { MapDef } from '../shared/maps.ts';
import { groundAt, rampHeight } from '../shared/physics.ts';
import { clamp } from '../shared/constants.ts';

const CELL = 3;
const MARGIN = 3.1;

/** Grilla de navegación con alturas. Se calcula una vez por mapa y la usan todos los bots. */
export class NavGrid {
  readonly map: MapDef;
  readonly w: number;
  readonly h: number;
  readonly height: Float32Array;
  readonly open: Uint8Array;
  private g: Float32Array;
  private from: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private run = 0;

  constructor(map: MapDef) {
    this.map = map;
    // Impar y centrada: así la grilla también es simétrica para los dos equipos.
    this.w = Math.ceil(map.halfX / CELL) * 2 + 1;
    this.h = Math.ceil(map.halfZ / CELL) * 2 + 1;
    const n = this.w * this.h;
    this.height = new Float32Array(n);
    this.open = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.from = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const { x, z } = this.center(i);
      const y = groundAt(map, x, z, 5.5);
      this.height[i] = y;
      let ok = Math.abs(x) < map.halfX - 3 && Math.abs(z) < map.halfZ - 3;
      for (const b of map.boxes) {
        if (b.h <= y + 1.4) continue;
        // Una plataforma se esquiva sólo si estamos abajo y no hay rampa encima nuestro.
        const m = b.kind === 'plataforma' && y > 0.4 ? 0 : MARGIN;
        if (Math.abs(x - b.x) < b.w / 2 + m && Math.abs(z - b.z) < b.d / 2 + m) { ok = false; break; }
      }
      // El costado alto de una rampa también es una pared.
      for (const r of map.ramps) {
        const px = clamp(x, r.x - r.w / 2, r.x + r.w / 2), pz = clamp(z, r.z - r.d / 2, r.z + r.d / 2);
        if (Math.hypot(px - x, pz - z) < MARGIN && rampHeight(r, px, pz) > y + 1.3) ok = false;
      }
      this.open[i] = ok ? 1 : 0;
    }
  }
  center(i: number) {
    return { x: ((i % this.w) - (this.w - 1) / 2) * CELL, z: (Math.floor(i / this.w) - (this.h - 1) / 2) * CELL };
  }
  index(x: number, z: number) {
    const cx = clamp(Math.round(x / CELL) + (this.w - 1) / 2, 0, this.w - 1);
    const cz = clamp(Math.round(z / CELL) + (this.h - 1) / 2, 0, this.h - 1);
    return cz * this.w + cx;
  }
  isOpen(x: number, z: number) { return this.open[this.index(x, z)] === 1; }

  nearestOpen(x: number, z: number): number {
    const i = this.index(x, z);
    if (this.open[i]) return i;
    const cx = i % this.w, cz = Math.floor(i / this.w);
    for (let r = 1; r < 8; r++) {
      let best = -1, bd = Infinity;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.h) continue;
        const j = nz * this.w + nx;
        const d = dx * dx + dz * dz;
        if (this.open[j] && d < bd) { bd = d; best = j; }
      }
      if (best >= 0) return best;
    }
    return i;
  }
  /** Se puede subir hasta 1,25 m por celda (una rampa) y bajar cualquier altura. */
  private canStep(a: number, b: number) { return this.open[b] === 1 && this.height[b] - this.height[a] < 1.25; }

  /**
   * Camino como lista de puntos, o null si no hay forma de llegar. Con `mirror` se
   * calcula en el mapa rotado: los empates se resuelven igual para los dos equipos.
   */
  path(x0: number, z0: number, x1: number, z1: number, mirror = false): { x: number; z: number }[] | null {
    if (mirror) return this.path(-x0, -z0, -x1, -z1)?.map((p) => ({ x: -p.x, z: -p.z })) ?? null;
    const start = this.nearestOpen(x0, z0), goal = this.nearestOpen(x1, z1);
    const run = ++this.run;
    const { w, h } = this;
    const gx = goal % w, gz = Math.floor(goal / w);
    const heur = (i: number) => {
      const dx = Math.abs((i % w) - gx), dz = Math.abs(Math.floor(i / w) - gz);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    const heap: [number, number][] = [[heur(start), start]];
    this.g[start] = 0; this.stamp[start] = run; this.from[start] = -1;
    while (heap.length) {
      const cur = popMin(heap)[1];
      if (cur === goal) break;
      if (this.closed[cur] === run) continue;
      this.closed[cur] = run;
      const cx = cur % w, cz = Math.floor(cur / w);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const j = nz * w + nx;
        if (!this.canStep(cur, j)) continue;
        if (dx && dz && (!this.canStep(cur, cz * w + nx) || !this.canStep(cur, nz * w + cx))) continue;
        const ng = this.g[cur] + (dx && dz ? 1.414 : 1);
        if (this.stamp[j] === run && ng >= this.g[j]) continue;
        this.stamp[j] = run; this.g[j] = ng; this.from[j] = cur;
        pushMin(heap, [ng + heur(j), j]);
      }
    }
    if (this.stamp[goal] !== run) return null;
    const cells: number[] = [];
    for (let i = goal; i !== -1; i = this.from[i]) cells.push(i);
    cells.reverse();
    // Se sacan los puntos intermedios que se pueden caminar en línea recta.
    const out: { x: number; z: number }[] = [];
    let a = 0;
    while (a < cells.length - 1) {
      let b = Math.min(cells.length - 1, a + 14);
      while (b > a + 1 && !this.straight(cells[a], cells[b])) b--;
      out.push(this.center(cells[b]));
      a = b;
    }
    return out;
  }
  private straight(a: number, b: number) {
    const p = this.center(a), q = this.center(b);
    const n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / (CELL * 0.5));
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const sx = (-(q.z - p.z) / len) * 1.5, sz = ((q.x - p.x) / len) * 1.5;
    let prev = a;
    for (let k = 1; k <= n; k++) {
      const i = this.index(p.x + ((q.x - p.x) * k) / n, p.z + ((q.z - p.z) * k) / n);
      if (!this.canStep(prev, i)) return false;
      // El robot es ancho: los dos costados también tienen que estar libres.
      const cx = p.x + ((q.x - p.x) * k) / n, cz = p.z + ((q.z - p.z) * k) / n;
      if (!this.canStep(i, this.index(cx + sx, cz + sz)) || !this.canStep(i, this.index(cx - sx, cz - sz))) return false;
      prev = i;
    }
    return true;
  }
}

function pushMin(h: [number, number][], v: [number, number]) {
  let i = h.length;
  h.push(v);
  while (i) {
    const p = (i - 1) >> 1;
    if (h[p][0] <= v[0]) break;
    h[i] = h[p]; i = p;
  }
  h[i] = v;
}
function popMin(h: [number, number][]): [number, number] {
  const top = h[0], last = h.pop()!;
  if (h.length) {
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= h.length) break;
      if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++;
      if (h[c][0] >= last[0]) break;
      h[i] = h[c]; i = c;
    }
    h[i] = last;
  }
  return top;
}

const cache = new Map<string, NavGrid>();
export function navFor(map: MapDef): NavGrid {
  let n = cache.get(map.id);
  if (!n) cache.set(map.id, (n = new NavGrid(map)));
  return n;
}
