import { GRAVITY, STEP_HEIGHT, clamp } from './constants.ts';
import type { MapDef, Box, Ramp } from './maps.ts';
import { ABILITIES } from './robots.ts';
import type { AbilityId } from './robots.ts';

/** Estado de movimiento. El cliente lo predice y el servidor lo confirma. */
export interface Mover {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  grounded: boolean;
  /** Envión activo (ráfaga, arpón): tiempo restante y velocidad. */
  dashT: number; dashX: number; dashZ: number;
  speedMul: number;
}
export interface MoveStats { speed: number; accel: number; radius: number }

export const newMover = (x: number, y: number, z: number): Mover => ({
  x, y, z, vx: 0, vy: 0, vz: 0, grounded: true, dashT: 0, dashX: 0, dashZ: 0, speedMul: 1,
});

/** Altura de una rampa en un punto. `dir`: 0 sube hacia +x, 1 hacia -x, 2 hacia +z, 3 hacia -z. */
export function rampHeight(r: Ramp, x: number, z: number): number {
  const u = clamp((x - (r.x - r.w / 2)) / r.w, 0, 1);
  const v = clamp((z - (r.z - r.d / 2)) / r.d, 0, 1);
  return r.h * (r.dir === 0 ? u : r.dir === 1 ? 1 - u : r.dir === 2 ? v : 1 - v);
}
const inside = (b: { x: number; z: number; w: number; d: number }, x: number, z: number) =>
  Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2;

/** Suelo más alto que se puede pisar estando a la altura `y`. */
export function groundAt(map: MapDef, x: number, z: number, y: number): number {
  let g = 0;
  const lim = y + STEP_HEIGHT;
  for (const b of map.boxes) if (b.h > g && b.h <= lim && inside(b, x, z)) g = b.h;
  for (const r of map.ramps) {
    if (!inside(r, x, z)) continue;
    const h = rampHeight(r, x, z);
    if (h > g && h <= lim) g = h;
  }
  return g;
}

export function stepMover(m: Mover, s: MoveStats, ix: number, iz: number, map: MapDef, dt: number): void {
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }
  if (m.dashT > 0) {
    m.dashT = Math.max(0, m.dashT - dt);
    m.vx = m.dashX; m.vz = m.dashZ;
    if (m.dashT === 0) { m.vx *= 0.35; m.vz *= 0.35; }
  } else {
    const max = s.speed * m.speedMul;
    const acc = s.accel * (m.grounded ? 1 : 0.35) * dt;
    const dx = ix * max - m.vx, dz = iz * max - m.vz;
    const dl = Math.hypot(dx, dz);
    if (dl <= acc) { m.vx = ix * max; m.vz = iz * max; }
    else { m.vx += (dx / dl) * acc; m.vz += (dz / dl) * acc; }
  }
  m.x += m.vx * dt;
  m.z += m.vz * dt;
  collide(m, s.radius, map);

  m.vy -= GRAVITY * dt;
  const ny = m.y + m.vy * dt;
  const g = groundAt(map, m.x, m.z, m.y);
  // Pegado al suelo al bajar rampas, para que no vaya a los saltitos.
  if (ny <= g || (m.grounded && m.vy <= 0 && m.y - g < STEP_HEIGHT * 0.6)) {
    m.y = g; m.vy = 0; m.grounded = true;
  } else {
    m.y = ny; m.grounded = false;
  }
}

function collide(m: Mover, radius: number, map: MapDef): void {
  const lim = m.y + STEP_HEIGHT;
  for (let pass = 0; pass < 2; pass++) {
    for (const b of map.boxes) if (b.h > lim) pushOut(m, radius, b);
    for (const r of map.ramps) {
      const px = clamp(m.x, r.x - r.w / 2, r.x + r.w / 2);
      const pz = clamp(m.z, r.z - r.d / 2, r.z + r.d / 2);
      if (rampHeight(r, px, pz) > lim) pushOut(m, radius, r);
    }
  }
  const lx = map.halfX - radius, lz = map.halfZ - radius;
  if (Math.abs(m.x) > lx) { m.x = clamp(m.x, -lx, lx); m.vx = 0; }
  if (Math.abs(m.z) > lz) { m.z = clamp(m.z, -lz, lz); m.vz = 0; }
}

function pushOut(m: Mover, r: number, b: { x: number; z: number; w: number; d: number }): void {
  const hx = b.w / 2, hz = b.d / 2;
  const dx = m.x - b.x, dz = m.z - b.z;
  if (Math.abs(dx) >= hx + r || Math.abs(dz) >= hz + r) return;
  const cx = clamp(dx, -hx, hx), cz = clamp(dz, -hz, hz);
  let nx = dx - cx, nz = dz - cz;
  const d = Math.hypot(nx, nz);
  if (d > 1e-6) {
    if (d >= r) return;
    nx /= d; nz /= d;
    m.x += nx * (r - d); m.z += nz * (r - d);
  } else {
    // El centro quedó adentro: sale por la cara más cercana.
    const ox = hx - Math.abs(dx), oz = hz - Math.abs(dz);
    if (ox < oz) { nx = Math.sign(dx) || 1; nz = 0; m.x = b.x + nx * (hx + r); }
    else { nx = 0; nz = Math.sign(dz) || 1; m.z = b.z + nz * (hz + r); }
  }
  const vn = m.vx * nx + m.vz * nz;
  if (vn < 0) { m.vx -= vn * nx; m.vz -= vn * nz; }
}

/**
 * Habilidades que mueven al robot. Las usan el servidor y la predicción del cliente:
 * así el envión arranca en el acto aunque haya latencia. Devuelve false si no puede.
 */
export function moveAbility(m: Mover, id: AbilityId, mx: number, mz: number, yaw: number): boolean {
  if (id === 'rafaga') {
    const l = Math.hypot(mx, mz), still = l < 0.1;
    m.dashT = ABILITIES.rafaga.duration;
    m.dashX = (still ? Math.sin(yaw) : mx / l) * 48;
    m.dashZ = (still ? Math.cos(yaw) : mz / l) * 48;
  } else if (id === 'salto') {
    if (!m.grounded) return false;
    m.vy = 26; m.grounded = false; m.vx *= 1.3; m.vz *= 1.3; m.y += 0.05;
  }
  return true;
}

/** Primer choque del segmento con el escenario, como fracción 0..1. Más de 1 = no choca. */
export function traceMap(map: MapDef, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  let best = 2;
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  if (y1 <= 0 && dy < 0) best = Math.max(0, -y0 / dy);
  for (const b of map.boxes) {
    const t = segBox(b, x0, y0, z0, dx, dy, dz);
    if (t < best) best = t;
  }
  for (const r of map.ramps) {
    // La rampa es un plano: se resuelve exacto dentro de su rectángulo.
    const t = segRamp(r, x0, y0, z0, dx, dy, dz);
    if (t < best) best = t;
  }
  return best;
}
export const clearLine = (map: MapDef, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
  traceMap(map, x0, y0, z0, x1, y1, z1) > 1;

function segRect(b: { x: number; z: number; w: number; d: number }, x0: number, z0: number, dx: number, dz: number): [number, number] | null {
  let t0 = 0, t1 = 1;
  for (let a = 0; a < 2; a++) {
    const o = a ? z0 - b.z : x0 - b.x, d = a ? dz : dx, h = (a ? b.d : b.w) / 2;
    if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) return null; continue; }
    let n = (-h - o) / d, f = (h - o) / d;
    if (n > f) { const s = n; n = f; f = s; }
    if (n > t0) t0 = n;
    if (f < t1) t1 = f;
    if (t0 > t1) return null;
  }
  return [t0, t1];
}
function segBox(b: Box, x0: number, y0: number, z0: number, dx: number, dy: number, dz: number): number {
  const s = segRect(b, x0, z0, dx, dz);
  if (!s) return 2;
  const [t0, t1] = s;
  if (y0 + dy * t0 <= b.h) return t0;
  if (dy < 0) { const t = (b.h - y0) / dy; if (t <= t1) return t; }
  return 2;
}
function segRamp(r: Ramp, x0: number, y0: number, z0: number, dx: number, dy: number, dz: number): number {
  const s = segRect(r, x0, z0, dx, dz);
  if (!s) return 2;
  const [t0, t1] = s;
  const above = (t: number) => y0 + dy * t - rampHeight(r, x0 + dx * t, z0 + dz * t);
  const a0 = above(t0), a1 = above(t1);
  if (a0 <= 0) return t0;
  if (a1 > 0) return 2;
  return t0 + (t1 - t0) * (a0 / (a0 - a1));
}

/** Distancia mínima al cuadrado entre un segmento y el eje vertical de un robot. Devuelve también en qué t. */
export function segVsRobot(
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
  rx: number, ry: number, rz: number, radius: number, height: number,
): number {
  const dx = x1 - x0, dz = z1 - z0;
  const ox = x0 - rx, oz = z0 - rz;
  const a = dx * dx + dz * dz, b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - radius * radius;
  let t0 = 0;
  if (c > 0) {
    if (a < 1e-9) return 2;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return 2;
    t0 = (-b - Math.sqrt(disc)) / (2 * a);
    if (t0 < 0 || t0 > 1) return 2;
  }
  const y = y0 + (y1 - y0) * t0;
  if (y >= ry && y <= ry + height) return t0;
  // Entra por arriba.
  if (y > ry + height && y1 < y0) {
    const t = (ry + height - y0) / (y1 - y0);
    if (t >= t0 && t <= 1) {
      const px = ox + dx * t, pz = oz + dz * t;
      if (px * px + pz * pz <= radius * radius) return t;
    }
  }
  return 2;
}
