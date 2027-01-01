/**
 * Dónde pega de verdad un tiro. El servidor calcula contra un cilindro alrededor del robot; acá se
 * busca la chapa que se ve. Cada malla guarda una muestra de puntos de su superficie, y elegir
 * entre ellos cuesta miles de veces menos que probar triángulo por triángulo.
 */
import * as THREE from 'three';
import type { Box, MapDef } from '../../shared/maps.ts';
import { rampHeight } from '../../shared/physics.ts';

export interface Contact {
  /** Posición y normal en el mundo. */
  p: THREE.Vector3; n: THREE.Vector3;
  /** Pieza golpeada, y el mismo punto en su espacio. */
  piece: THREE.Object3D | null; lp: THREE.Vector3; ln: THREE.Vector3;
  /** Metros hasta el borde de la cara: una marca más grande quedaría colgada en el aire. 0 = no pegó en nada. */
  room: number;
}
export const newContact = (): Contact => ({ p: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0), piece: null, lp: new THREE.Vector3(), ln: new THREE.Vector3(0, 1, 0), room: 0 });

const cache = new WeakMap<THREE.BufferGeometry, Float32Array>();
/** Puntos repartidos por área: x, y, z y la normal. */
function samples(g: THREE.BufferGeometry): Float32Array {
  const old = cache.get(g);
  if (old) return old;
  const P = g.attributes.position.array, N = g.attributes.normal.array, W = g.attributes.aFx?.array, T = P.length / 9, acc = new Float32Array(T);
  let sum = 0;
  for (let i = 0; i < T; i++) {
    const o = i * 9, ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
    // Las telas no cuentan: la bala las atraviesa y pega en la chapa de atrás.
    if (!W || W[o + 1] < 0.12) sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    acc[i] = sum;
  }
  const n = Math.round(Math.min(700, Math.max(20, sum * 9))), out = new Float32Array(n * 6);
  for (let k = 0, i = 0; k < n; k++) {
    const goal = ((k + 0.5) / n) * sum;
    while (i < T - 1 && acc[i] < goal) i++;
    let u = (k * 0.7548776) % 1, v = (k * 0.5698402) % 1;
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, o = i * 9;
    for (let a = 0; a < 3; a++) { out[k * 6 + a] = P[o + a] * w + P[o + 3 + a] * u + P[o + 6 + a] * v; out[k * 6 + 3 + a] = N[o + a] * w + N[o + 3 + a] * u + N[o + 6 + a] * v; }
  }
  cache.set(g, out);
  return out;
}

const inv = new THREE.Matrix4(), o = new THREE.Vector3(), d = new THREE.Vector3();
/** Busca la chapa más cercana al recorrido del tiro. `dir` va normalizada. */
export function hitRobot(pieces: THREE.Mesh[], from: THREE.Vector3, dir: THREE.Vector3, c: Contact): boolean {
  let best = 1e9, at = -1, mesh: THREE.Mesh | null = null;
  for (const m of pieces) {
    o.copy(from).applyMatrix4(inv.copy(m.matrixWorld).invert());
    d.copy(dir).transformDirection(inv);
    const S = samples(m.geometry);
    for (let i = 0; i < S.length; i += 6) {
      const face = -(S[i + 3] * d.x + S[i + 4] * d.y + S[i + 5] * d.z);
      if (face < 0.08) continue;
      const x = S[i] - o.x, y = S[i + 1] - o.y, z = S[i + 2] - o.z, t = x * d.x + y * d.y + z * d.z, off = x * x + y * y + z * z - t * t;
      // Manda la distancia a la línea de tiro; entre las que están en la línea, la de adelante.
      const score = Math.max(0, off - 0.06) * 6 + t * 0.55 - face * 0.25;
      if (score < best) { best = score; at = i; mesh = m; }
    }
  }
  if (!mesh) return false;
  const S = samples(mesh.geometry);
  c.piece = mesh; c.room = 0.55;
  c.lp.set(S[at], S[at + 1], S[at + 2]); c.ln.set(S[at + 3], S[at + 4], S[at + 5]).normalize();
  c.p.copy(c.lp).applyMatrix4(mesh.matrixWorld); c.n.copy(c.ln).transformDirection(mesh.matrixWorld);
  return true;
}

/** Cara del escenario donde pegó un tiro. Las fachadas dibujadas están un poco hacia adentro de la caja que choca. */
export function hitWorld(map: MapDef, x: number, y: number, z: number, dir: THREE.Vector3, c: Contact) {
  c.piece = null;
  c.p.set(x, y, z); c.n.set(0, 1, 0);
  let near = 0.6, face: Box | null = null;
  for (const b of map.boxes) {
    const dx = Math.abs(x - b.x) - b.w / 2, dz = Math.abs(z - b.z) - b.d / 2, dy = y - b.h;
    if (Math.max(dx, dz, dy) > 0.6) continue;
    const ax = Math.abs(dx), az = Math.abs(dz), ay = Math.abs(dy);
    if (ay < near) { near = ay; face = b; c.n.set(0, 1, 0); c.p.set(x, b.h + 0.07, z); }
    const deep = b.kind === 'edificio' && y > Math.min(4.2, b.h * 0.2) ? 0.22 : -0.04;
    if (ax < near && dir.x * Math.sign(x - b.x) < 0) { near = ax; face = b; const s = Math.sign(x - b.x); c.n.set(s, 0, 0); c.p.set(b.x + s * (b.w / 2 - deep), y, z); }
    if (az < near && dir.z * Math.sign(z - b.z) < 0) { near = az; face = b; const s = Math.sign(z - b.z); c.n.set(0, 0, s); c.p.set(x, y, b.z + s * (b.d / 2 - deep)); }
  }
  c.room = 0;
  // Las rampas no son cajas: tienen un plano inclinado arriba y costados que se afinan.
  if (!face) for (const r of map.ramps) {
    const ex = r.w / 2 - Math.abs(x - r.x), ez = r.d / 2 - Math.abs(z - r.z);
    if (Math.min(ex, ez) < -0.3) continue;
    const top = rampHeight(r, x, z);
    if (Math.abs(y - top) < 0.3) {
      const sx = (rampHeight(r, x + 0.1, z) - rampHeight(r, x - 0.1, z)) / 0.2, sz = (rampHeight(r, x, z + 0.1) - rampHeight(r, x, z - 0.1)) / 0.2;
      c.n.set(-sx, 1, -sz).normalize(); c.p.set(x, top + 0.12, z); c.room = Math.max(0, Math.min(ex, ez));
    } else if (y < top) {
      if (ex < ez) { const s = Math.sign(x - r.x); c.n.set(s, 0, 0); c.p.set(r.x + s * (r.w / 2 + 0.04), y, z); }
      else { const s = Math.sign(z - r.z); c.n.set(0, 0, s); c.p.set(x, y, r.z + s * (r.d / 2 + 0.04)); }
      c.room = Math.min(top - y, y, Math.max(ex, ez));
    } else continue;
    c.lp.copy(c.p); c.ln.copy(c.n);
    return null;
  }
  if (!face) { if (y < 0.7) { c.p.y = 0.08; c.room = 99; } }
  else if (c.n.y) c.room = Math.min(face.w / 2 - Math.abs(x - face.x), face.d / 2 - Math.abs(z - face.z));
  else c.room = Math.min(c.n.x ? face.d / 2 - Math.abs(z - face.z) : face.w / 2 - Math.abs(x - face.x), face.h - y, y);
  c.lp.copy(c.p); c.ln.copy(c.n);
  return face;
}
