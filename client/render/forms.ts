/**
 * El taller de escultura de los robots. Suma a `Sculpt` las formas que hacen falta para que
 * un robot parezca un personaje: curvas, tubos, telas, hojas y engranajes. Además hornea
 * en los vértices la sombra de los recovecos, que es lo que hace que las piezas se vean apoyadas.
 */
import * as THREE from 'three';
import { Sculpt, chunk } from './paint.ts';
import type { ChunkOpts, PartOpts } from './paint.ts';

export type V3 = [number, number, number];
export type V2 = [number, number];
/** Color comodín: la pieza toma el color del equipo, sin fabricar otra geometría. */
export const EQ = -1;

export const BRASS = 0xd9973f, COPPER = 0xc8683a, STEEL = 0x5d6379, IRON = 0x2f2e3e, DARK = 0x191822, BONE = 0xf1e4c8;
/** Cuánto brillan como metal los colores que son metal. El resto es esmalte. */
const METAL = new Map<number, number>([[BRASS, 1], [COPPER, 0.8], [STEEL, 0.75], [IRON, 0.45]]);

/** Un punto de la pieza: posición propia, recorrido (u, v) de 0 a 1 y de qué lado de la chapa está. */
export interface Spot { x: number; y: number; z: number; u: number; v: number; side: number }
export interface ForgeOpts extends PartOpts {
  metal?: number;
  /** Color al que llega arriba de todo: degradado pintado. */
  to?: number;
  /** Color por cara, para franjas y estampados. */
  tint?: (p: Spot) => number;
  /** Cuánto la mueve el viento, de 0 (fija) a 1 (suelta). */
  sway?: (p: Spot) => number;
}

const buffer = (pos: number[], nor: number[], edge: number[], uv: number[], side?: number[], cell?: number[]) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  if (cell) g.setAttribute('aCell', new THREE.Float32BufferAttribute(cell, 2));
  if (side) g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  return g;
};

/** Pieza de torno. El perfil va de abajo hacia arriba; las esquinas se biselan solas. */
function latheGeo(prof: V2[], n: number, k: number, arc: number): THREE.BufferGeometry {
  const pts: V2[] = [], bevel: boolean[] = [];
  const push = (p: V2, b = false) => { pts.push(p); bevel.push(b); };
  prof.forEach((p, i) => {
    const a = prof[i - 1], c = prof[i + 1];
    if (!a || !c) return push(p);
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]), lc = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const turn = Math.acos(Math.max(-1, Math.min(1, ((p[0] - a[0]) * (c[0] - p[0]) + (p[1] - a[1]) * (c[1] - p[1])) / (la * lc || 1))));
    if (turn < 0.62) return push(p);
    const q = Math.min(k, la * 0.4, lc * 0.4);
    push([p[0] + ((a[0] - p[0]) / la) * q, p[1] + ((a[1] - p[1]) / la) * q]);
    push([p[0] + ((c[0] - p[0]) / lc) * q, p[1] + ((c[1] - p[1]) / lc) * q], true);
  });
  const nrm = pts.slice(1).map((p, i) => { const dx = p[0] - pts[i][0], dy = p[1] - pts[i][1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
  const soft = (i: number, j: number) => (nrm[j] && nrm[i][0] * nrm[j][0] + nrm[i][1] * nrm[j][1] > 0.8 ? [nrm[i][0] + nrm[j][0], nrm[i][1] + nrm[j][1]] : nrm[i]);
  const pos: number[] = [], nor: number[] = [], edge: number[] = [], uv: number[] = [];
  for (let i = 0; i < nrm.length; i++) {
    const n0 = soft(i, i - 1), n1 = soft(i, i + 1), e = bevel[i + 1] ? 1 : 0;
    for (let j = 0; j < n; j++) {
      const a0 = (j / n) * arc, a1 = ((j + 1) / n) * arc;
      const put = (p: V2, m: number[], a: number) => {
        const l = Math.hypot(m[0], m[1]) || 1;
        pos.push(p[0] * Math.sin(a), p[1], p[0] * Math.cos(a)); nor.push((m[0] / l) * Math.sin(a), m[1] / l, (m[0] / l) * Math.cos(a));
        edge.push(e); uv.push(a / arc, i / nrm.length);
      };
      const p = pts[i], q = pts[i + 1];
      if (p[0] > 1e-5) { put(p, n0, a0); put(p, n0, a1); put(q, n1, a1); }
      if (q[0] > 1e-5) { put(p, n0, a0); put(q, n1, a1); put(q, n1, a0); }
    }
  }
  return buffer(pos, nor, edge, uv);
}

/** Tubo que cambia de grosor a lo largo de una curva: cuernos, mangueras, tentáculos, bigotes. */
function tubeGeo(way: V3[], r: (t: number) => number, seg: number, n: number, up?: V3, sq: V2 = [1, 1]): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(way.map((p) => new THREE.Vector3(...p)));
  const fr = curve.computeFrenetFrames(seg, false);
  const ring = Array.from({ length: seg + 1 }, (_, i) => {
    const t = i / seg, c = curve.getPointAt(t), T = fr.tangents[i];
    let N = fr.normals[i], B = fr.binormals[i];
    if (up) { B = new THREE.Vector3(...up).addScaledVector(T, -T.dot(new THREE.Vector3(...up))).normalize(); N = new THREE.Vector3().crossVectors(B, T); }
    return Array.from({ length: n + 1 }, (_, j) => {
      const a = (j / n) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), R = r(t);
      const d = N.clone().multiplyScalar(x * sq[0]).addScaledVector(B, y * sq[1]);
      return { p: c.clone().addScaledVector(d, R), n: N.clone().multiplyScalar(x / sq[0]).addScaledVector(B, y / sq[1]).normalize(), u: j / n, v: t };
    });
  });
  const pos: number[] = [], nor: number[] = [], edge: number[] = [], uv: number[] = [], cell: number[] = [];
  type R = (typeof ring)[0][0];
  const put = (q: R, m = q.n, e = 0) => { pos.push(q.p.x, q.p.y, q.p.z); nor.push(m.x, m.y, m.z); edge.push(e); uv.push(q.u, q.v); };
  for (let i = 0; i < seg; i++) for (let j = 0; j < n; j++) {
    const a = ring[i][j], b = ring[i][j + 1], c = ring[i + 1][j + 1], d = ring[i + 1][j];
    put(a); put(b); put(c); put(a); put(c); put(d);
    for (let k = 0; k < 6; k++) cell.push((j + 0.5) / n, (i + 0.5) / seg);
  }
  for (const [i, s] of [[0, -1], [seg, 1]]) {
    if (r(i / seg) < 0.02) continue;
    const m = fr.tangents[i].clone().multiplyScalar(s), o = { ...ring[i][0], p: curve.getPointAt(i / seg) };
    for (let j = 0; j < n; j++) { put(o, m, 0.4); put(ring[i][s > 0 ? j : j + 1], m, 0.8); put(ring[i][s > 0 ? j + 1 : j], m, 0.8); cell.push(0, i / seg, 0, i / seg, 0, i / seg); }
  }
  return buffer(pos, nor, edge, uv, undefined, cell);
}

/** Chapa o tela con espesor, a partir de una superficie (u, v). Se ve de los dos lados. */
function slabGeo(f: (u: number, v: number) => V3, th: number, nu: number, nv: number, loop: boolean): THREE.BufferGeometry {
  const P = (u: number, v: number) => new THREE.Vector3(...f(u, v)), h = 1e-3;
  const grid = Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, j) => {
    const u = i / nu, v = j / nv, uu = Math.min(1 - h, Math.max(h, u)), vv = Math.min(1 - h, Math.max(h, v));
    const n = new THREE.Vector3().crossVectors(P(uu + h, vv).sub(P(uu - h, vv)), P(uu, vv + h).sub(P(uu, vv - h))).normalize();
    const p = P(u, v), rim = (!loop && (i === 0 || i === nu)) || j === 0 || j === nv ? 0.7 : 0;
    return { a: p.clone().addScaledVector(n, th / 2), b: p.clone().addScaledVector(n, -th / 2), n, u, v, rim };
  }));
  const pos: number[] = [], nor: number[] = [], edge: number[] = [], uv: number[] = [], side: number[] = [], cell: number[] = [];
  type C = (typeof grid)[0][0];
  const put = (c: C, s: 1 | -1, m?: THREE.Vector3) => {
    const p = s > 0 ? c.a : c.b;
    pos.push(p.x, p.y, p.z);
    if (m) nor.push(m.x, m.y, m.z); else nor.push(c.n.x * s, c.n.y * s, c.n.z * s);
    edge.push(m ? 1 : c.rim); uv.push(c.u, c.v); side.push(m ? 1 : s);
  };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
    put(a, 1); put(b, 1); put(c, 1); put(a, 1); put(c, 1); put(d, 1);
    put(a, -1); put(c, -1); put(b, -1); put(a, -1); put(d, -1); put(c, -1);
    for (let k = 0; k < 12; k++) cell.push((i + 0.5) / nu, (j + 0.5) / nv);
  }
  const wall = (p: C, q: C) => {
    if (p.a.distanceToSquared(q.a) < 1e-9) return;
    const m = new THREE.Vector3().crossVectors(p.b.clone().sub(p.a), q.a.clone().sub(p.a)).normalize();
    put(p, 1, m); put(p, -1, m); put(q, -1, m); put(p, 1, m); put(q, -1, m); put(q, 1, m);
    for (let k = 0; k < 6; k++) cell.push((p.u + q.u) / 2, (p.v + q.v) / 2);
  };
  for (let i = 0; i < nu; i++) { wall(grid[i][0], grid[i + 1][0]); wall(grid[i + 1][nv], grid[i][nv]); }
  if (!loop) for (let j = 0; j < nv; j++) { wall(grid[0][j + 1], grid[0][j]); wall(grid[nu][j], grid[nu][j + 1]); }
  return buffer(pos, nor, edge, uv, side, cell);
}

/** Contornos planos de uso frecuente. */
export const shape = {
  /** Portal: recto abajo y medio punto arriba. `w` es el medio ancho. */
  arch: (w: number, h: number, n = 10): V2[] => [[-w, 0], [w, 0], ...Array.from({ length: n + 1 }, (_, i): V2 => { const a = (i / n) * Math.PI; return [Math.cos(a) * w, h - w + Math.sin(a) * w]; })],
  /** Escudo de caballero. */
  shield: (w: number, h: number): V2[] => [[-w, h * 0.5], [0, h * 0.56], [w, h * 0.5], [w * 0.98, 0], [w * 0.7, -h * 0.26], [0, -h * 0.5], [-w * 0.7, -h * 0.26], [-w * 0.98, 0]],
  /** Pluma u hoja: nace en el origen y crece hacia +y. */
  leaf: (w: number, h: number): V2[] => [[-w * 0.32, 0], [w * 0.32, 0], [w * 0.85, h * 0.32], [w, h * 0.62], [w * 0.66, h * 0.86], [0, h], [-w * 0.42, h * 0.8], [-w * 0.62, h * 0.4]],
  star: (n: number, r: number, q: number): V2[] => Array.from({ length: n * 2 }, (_, i): V2 => { const a = (i / n) * Math.PI, k = i % 2 ? q : r; return [Math.sin(a) * k, Math.cos(a) * k]; }),
  disc: (r: number, n = 20): V2[] => Array.from({ length: n }, (_, i): V2 => [Math.sin((-i / n) * Math.PI * 2) * r, Math.cos((-i / n) * Math.PI * 2) * r]),
  gear: (r: number, n: number, d = 0.16): V2[] => Array.from({ length: n * 4 }, (_, i): V2 => {
    const a = ((Math.floor(i / 4) + [0.06, 0.18, 0.5, 0.62][i % 4]) / n) * Math.PI * 2, k = i % 4 === 1 || i % 4 === 2 ? r : r * (1 - d);
    return [Math.sin(a) * k, Math.cos(a) * k];
  }),
  bolt: (k: number): V2[] => ([[0.1, 1], [-0.55, -0.1], [-0.08, -0.1], [-0.3, -1], [0.55, 0.22], [0.08, 0.22], [0.45, 1]] as V2[]).map(([x, y]): V2 => [x * k, y * k]),
};

const c0 = new THREE.Color(), c1 = new THREE.Color(), white = new THREE.Color(0xf4f4f4);

export class Forge extends Sculpt {
  override add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: ForgeOpts = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (o.flat) g.computeVertexNormals();
    const pos = g.attributes.position, n = pos.count, edge = g.attributes.aEdge, uv = g.attributes.aUv, sd = g.attributes.aSide, cell = g.attributes.aCell;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!, high = max.y - min.y || 1;
    const team = color === EQ, metal = o.metal ?? METAL.get(color as number) ?? 0.1;
    const col = new Float32Array(n * 3), glow = new Float32Array(n), fx = new Float32Array(n * 3);
    const spot = (i: number): Spot => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i), u: uv?.getX(i) ?? 0, v: uv?.getY(i) ?? 0, side: sd?.getX(i) ?? 1 });
    if (!team) c0.set(color); else c0.copy(white);
    if (o.to !== undefined) c1.set(o.to);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      let mine = team;
      if (o.tint) {
        if (i % 3 === 0) {
          const a = spot(i), b = spot(i + 1), d = spot(i + 2), m = (k: keyof Spot) => (a[k] + b[k] + d[k]) / 3;
          const v = o.tint({ x: m('x'), y: m('y'), z: m('z'), u: cell?.getX(i) ?? m('u'), v: cell?.getY(i) ?? m('v'), side: a.side });
          if (v === EQ) c0.set(-1, -1, -1); else c0.set(v);
        }
        mine = c0.r < 0;
      }
      const t = (pos.getY(i) - min.y) / high, e = o.glow ? 0 : (edge?.getX(i) ?? 0);
      c.copy(mine ? white : c0);
      if (o.to !== undefined) c.lerp(c1, t);
      const k = o.glow ? 1 : (0.84 + 0.2 * t) * (o.shade ?? 1) * (1 + e * 0.5);
      col[i * 3] = c.r * k + e * 0.04; col[i * 3 + 1] = c.g * k + e * 0.034; col[i * 3 + 2] = c.b * k + e * 0.025;
      glow[i] = o.glow ?? (mine ? 0.3 : 0);
      fx[i * 3] = metal; fx[i * 3 + 1] = o.sway ? o.sway(spot(i)) : 0; fx[i * 3 + 2] = mine ? 1 : 0;
    }
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('aFx', new THREE.BufferAttribute(fx, 3));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...(o.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot ?? [0, 0, 0]))), new THREE.Vector3(...(o.scale ?? [1, 1, 1]))));
    this.parts.push(g);
    return this;
  }
  override box(w: number, h: number, d: number, color: THREE.ColorRepresentation, o: ForgeOpts & ChunkOpts = {}): this { return this.add(chunk(w, h, d, o), color, o); }
  /** `r0` arriba, `r1` abajo. */
  override cyl(r0: number, r1: number, h: number, color: THREE.ColorRepresentation, o: ForgeOpts & { n?: number } = {}): this {
    return this.lathe([[0, -h / 2], [r1, -h / 2], [r0, h / 2], [0, h / 2]], color, { n: 14, k: Math.min(r0, r1, h) * 0.16 + 0.01, ...o });
  }
  override ball(r: number, color: THREE.ColorRepresentation, o: ForgeOpts & { detail?: number } = {}): this { return this.add(new THREE.IcosahedronGeometry(r, o.detail ?? (r > 0.5 ? 4 : 2)), color, o); }
  override ring(r: number, t: number, color: THREE.ColorRepresentation, o: ForgeOpts & { n?: number; arc?: number } = {}): this { return this.add(new THREE.TorusGeometry(r, t, 7, o.n ?? 18, o.arc ?? Math.PI * 2), color, o); }
  override cone(r: number, h: number, color: THREE.ColorRepresentation, o: ForgeOpts & { n?: number } = {}): this { return this.add(new THREE.ConeGeometry(r, h, o.n ?? 8), color, { flat: true, ...o }); }
  lathe(prof: V2[], color: THREE.ColorRepresentation, o: ForgeOpts & { n?: number; k?: number; arc?: number } = {}): this {
    return this.add(latheGeo(prof, o.n ?? 18, o.k ?? 0.05, o.arc ?? Math.PI * 2), color, o);
  }
  tube(way: V3[], r: V2 | ((t: number) => number), color: THREE.ColorRepresentation, o: ForgeOpts & { n?: number; seg?: number; up?: V3; sq?: V2 } = {}): this {
    const R = typeof r === 'function' ? r : (t: number) => r[0] + (r[1] - r[0]) * t;
    return this.add(tubeGeo(way, R, o.seg ?? (way.length - 1) * 5, o.n ?? 8, o.up, o.sq), color, o);
  }
  /** Manguera corrugada. */
  hose(way: V3[], r: number, color: THREE.ColorRepresentation, o: ForgeOpts & { rings?: number } = {}): this {
    const m = o.rings ?? 9;
    return this.tube(way, (t) => r * (1 + 0.16 * Math.cos(t * m * Math.PI * 2)), color, { seg: m * 4, n: 9, ...o });
  }
  slab(f: (u: number, v: number) => V3, color: THREE.ColorRepresentation, o: ForgeOpts & { th?: number; nu?: number; nv?: number; loop?: boolean } = {}): this {
    return this.add(slabGeo(f, o.th ?? 0.12, o.nu ?? 10, o.nv ?? 6, o.loop ?? false), color, o);
  }
  /** Casquete: hombreras, rodilleras, párpados. `cover` es cuánto baja, de 0 a 1 (media esfera = 0,5). */
  cap(r: number, cover: number, color: THREE.ColorRepresentation, o: ForgeOpts & { th?: number; n?: number } = {}): this {
    return this.slab((u, v) => { const a = u * Math.PI * 2, b = (0.02 + v * 0.98) * cover * Math.PI; return [Math.sin(b) * Math.sin(a) * r, Math.cos(b) * r, Math.sin(b) * Math.cos(a) * r]; }, color, { th: 0.14, nu: o.n ?? 18, nv: 6, loop: true, ...o });
  }
  /** Placa recortada con el filo biselado, centrada en z. */
  cut(pts: V2[], depth: number, color: THREE.ColorRepresentation, o: ForgeOpts & { hole?: V2[]; bevel?: number } = {}): this {
    // Con agujero, three calcula mal el bisel hacia adentro: ahí la placa crece un bisel hacia afuera.
    const k = Math.min(o.bevel ?? 0.05, depth * 0.45), s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    if (o.hole) s.holes.push(new THREE.Path(o.hole.map(([x, y]) => new THREE.Vector2(x, y))));
    const g = new THREE.ExtrudeGeometry(s, { depth: depth - k * 2, bevelEnabled: true, bevelThickness: k, bevelSize: k, bevelOffset: o.hole ? 0 : -k, bevelSegments: 1, curveSegments: 1 });
    g.translate(0, 0, -depth / 2 + k);
    const nz = g.attributes.normal, e = new Float32Array(nz.count);
    for (let i = 0; i < e.length; i++) { const q = Math.abs(nz.getZ(i)); e[i] = q > 0.2 && q < 0.95 ? 1 : 0; }
    g.setAttribute('aEdge', new THREE.BufferAttribute(e, 1));
    return this.add(g, color, o);
  }
  rivets(at: V3[], r: number, color: THREE.ColorRepresentation = BRASS): this { for (const p of at) this.ball(r, color, { at: p, detail: 1 }); return this; }
  /** Remaches en círculo alrededor del eje vertical. */
  studs(n: number, r: number, y: number, size: number, color: THREE.ColorRepresentation = BRASS): this {
    return this.rivets(Array.from({ length: n }, (_, i): V3 => [Math.sin((i / n) * Math.PI * 2) * r, y, Math.cos((i / n) * Math.PI * 2) * r]), size, color);
  }
  /** Brazo articulado de hombro a muñeca. */
  arm(a: V3, b: V3, c: V3, r: number, skin: THREE.ColorRepresentation, joint: THREE.ColorRepresentation = IRON): this {
    return this.ball(r * 1.25, joint, { at: a }).tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b], [r * 0.95, r * 0.8], joint, { seg: 3 })
      .ball(r * 1.15, BRASS, { at: b }).tube([b, [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2], c], [r * 0.95, r * 1.25], skin, { seg: 3, n: 9 });
  }
  override pair(fn: (s: Forge, side: 1 | -1) => void): this { fn(this, 1); fn(this, -1); return this; }
  override geometry(): THREE.BufferGeometry { const g = super.geometry(); bakeShade(g); return g; }
}

/* ---------------- Sombra de recovecos ---------------- */
const CELL = 0.15, REACH = 8;
/** Direcciones repartidas en media esfera, sin las rasantes. */
const DIRS = Array.from({ length: 14 }, (_, i) => { const y = 0.35 + 0.62 * ((i + 0.5) / 14), a = i * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; });
/** Marca en una grilla las celdas ocupadas y, desde cada vértice, mira cuánto cielo queda libre. */
function bakeShade(g: THREE.BufferGeometry) {
  const p = g.attributes.position.array, nr = g.attributes.normal.array, col = g.attributes.color.array, glow = g.attributes.aGlow.array;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const nx = Math.ceil((max.x - min.x) / CELL) + 1, ny = Math.ceil((max.y - min.y) / CELL) + 1, nz = Math.ceil((max.z - min.z) / CELL) + 1;
  const grid = new Uint8Array(nx * ny * nz);
  for (let i = 0; i < p.length; i += 9) {
    const long = Math.max(Math.hypot(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]), Math.hypot(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]), Math.hypot(p[i + 6] - p[i + 3], p[i + 7] - p[i + 4], p[i + 8] - p[i + 5]));
    const m = Math.max(1, Math.ceil(long / CELL));
    for (let a = 0; a <= m; a++) for (let b = 0; a + b <= m; b++) {
      const u = a / m, v = b / m, w = 1 - u - v;
      const X = ((p[i] * w + p[i + 3] * u + p[i + 6] * v - min.x) / CELL) | 0, Y = ((p[i + 1] * w + p[i + 4] * u + p[i + 7] * v - min.y) / CELL) | 0, Z = ((p[i + 2] * w + p[i + 5] * u + p[i + 8] * v - min.z) / CELL) | 0;
      grid[X + nx * (Y + ny * Z)] = 1;
    }
  }
  for (let i = 0; i < p.length; i += 3) {
    if (glow[i / 3] > 0.35) continue;
    const n0 = nr[i], n1 = nr[i + 1], n2 = nr[i + 2];
    // Base ortonormal alrededor de la normal.
    const s = n2 >= 0 ? 1 : -1, q = -1 / (s + n2), r = n0 * n1 * q;
    const tx = 1 + s * n0 * n0 * q, ty = s * r, tz = -s * n0, bx = r, by = s + n1 * n1 * q, bz = -n1;
    let shut = 0;
    for (const [dx, dy, dz] of DIRS) {
      const vx = tx * dx + n0 * dy + bx * dz, vy = ty * dx + n1 * dy + by * dz, vz = tz * dx + n2 * dy + bz * dz;
      for (let k = 2; k <= REACH; k++) {
        const d = k * CELL, X = ((p[i] + vx * d - min.x) / CELL) | 0, Y = ((p[i + 1] + vy * d - min.y) / CELL) | 0, Z = ((p[i + 2] + vz * d - min.z) / CELL) | 0;
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) break;
        if (grid[X + nx * (Y + ny * Z)]) { shut += 1 - (k - 2) / REACH; break; }
      }
    }
    const o = Math.min(1, (shut / DIRS.length) * 1.35);
    // La sombra tira a violeta: nunca es gris.
    col[i] *= 1 - o * 0.68; col[i + 1] *= 1 - o * 0.74; col[i + 2] *= 1 - o * 0.58;
  }
}
