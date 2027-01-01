/** Efectos: partículas pintadas, proyectiles, ondas y rayos. Todo en muy pocas llamadas de dibujo. */
import * as THREE from 'three';
import type { WeaponDef } from '../../shared/weapons.ts';
import { WEAPON_FX } from '../weaponFx.ts';
import type { BlastFx, BodyFx, ChargeFx, EnergyFx, MeltFx, WeaponFx } from '../weaponFx.ts';
import { Billows } from './billows.ts';
import { Bodies, TAIL } from './bodies.ts';
import { BOLT, Bolts } from './bolts.ts';
import { Flashes } from './flashes.ts';
import type { FlashFx } from './flashes.ts';
import { MARK, Marks } from './marks.ts';
import type { Owner } from './marks.ts';
import { brushTexture } from './paint.ts';
import { CELL, Particles } from './particles.ts';
import { Shells } from './shells.ts';
import { newContact } from './surface.ts';
import type { Contact } from './surface.ts';
import { Tracers } from './tracers.ts';

const cA = new THREE.Color();
const v = new THREE.Vector3(), q = new THREE.Quaternion(), mtx = new THREE.Matrix4(), scl = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
const R = (a: number) => (Math.random() - 0.5) * 2 * a;

export class Fx {
  readonly group = new THREE.Group();
  private parts = new Particles();
  readonly tracers = new Tracers();
  readonly flashes = new Flashes();
  readonly shells = new Shells();
  readonly marks = new Marks();
  readonly billows = new Billows();
  readonly bodies = new Bodies();
  readonly bolts = new Bolts();
  /** Chapas que humean un rato después de un cohete, o que gotean metal después de un rayo. */
  private wounds: { piece: THREE.Object3D; at: THREE.Vector3; owner: Owner; t: number; drip: boolean }[] = [];
  /** Cuántas explosiones hubo hace poco: si llueven, cada una gasta menos. */
  private busy = 0;
  private streaks: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private nStreaks = 0;
  private waves: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; t: number; life: number; r: number }[] = [];
  private beams: { a: THREE.Vector3; b: THREE.Vector3; color: number; t: number; life: number; w: number }[] = [];
  private lights: THREE.PointLight[] = [];
  /** Qué tan rápido se apaga cada luz. */
  private fade = [11, 11];
  /** 0..1: cuántas partículas se generan. Sale de la calidad y de lo que aguante la compu. */
  density = 1;
  /** Posición de la cámara, para medir qué tan encima estalla algo. */
  readonly eye = new THREE.Vector3();

  constructor() {
    this.streaks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ fog: false }), 700);
    this.streaks.frustumCulled = false;
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streaks.setColorAt(0, new THREE.Color());
    this.group.add(this.parts.mesh, this.streaks, this.tracers.mesh, this.flashes.mesh, this.shells.mesh, this.marks.mesh, this.billows.mesh, this.bodies.group, this.bolts.mesh);
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { col: { value: new THREE.Color() }, u: { value: 0 }, dry: { value: 0 }, uBrush: { value: brushTexture() } },
        vertexShader: 'varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec2 p; uniform vec3 col; uniform float u, dry; uniform sampler2D uBrush;
          float h(float n){ return fract(sin(floor(n) * 91.7) * 4358.5); }
          void main(){ float r = length(p), a = atan(p.x, p.y) * 9.0;
            if (dry > 0.5) {
              // Onda de un estallido: un trazo fino y seco, cortado a pinceladas.
              float n = texture2D(uBrush, vec2(a * 0.035, r * 1.6 - u * 1.1)).r - 0.5, e = u * 0.94 + n * 0.09, t = mix(0.17, 0.05, u);
              if (r > e || r < e - t || n + 0.5 < 0.18 + u * 0.5) discard;
              gl_FragColor = vec4(col * mix(1.7, 0.5, u), 1.0); return;
            }
            float w = mix(0.4, 0.06, u);
            float e = u * 0.92 + (h(a) - 0.5) * 0.06; float k = smoothstep(e - w, e, r) * step(r, e + 0.02);
            gl_FragColor = vec4(col * k * (1.0 - u) * 2.2, 1.0); }`,
      }));
      mesh.visible = false; mesh.renderOrder = 3;
      this.group.add(mesh);
      this.waves.push({ mesh, t: 0, life: 1, r: 1 });
    }
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffa050, 0, 34, 1.6); this.lights.push(l); this.group.add(l); }
  }
  /** Topes de todo lo que se acumula, según la carga permitida (0..1). */
  load(k: number) {
    if (k === this.density) return;
    this.density = k;
    this.parts.limit = Math.round(300 + 1300 * k * k); this.shells.limit = Math.round(20 + 120 * k); this.marks.limit = Math.round(40 + 200 * k); this.billows.limit = Math.round(50 + 210 * k);
  }
  private n(k: number) { return Math.max(1, Math.round(k * this.density)); }

  /** `dry`: trazo seco, para los estallidos. */
  wave(x: number, y: number, z: number, r: number, color: number, life = 0.6, dry = false) {
    const w = this.waves.reduce((a, b) => (b.mesh.visible && !a.mesh.visible ? a : !b.mesh.visible ? b : a.t / a.life > b.t / b.life ? a : b));
    w.t = 0; w.life = life; w.r = r;
    w.mesh.visible = true; w.mesh.position.set(x, y + 0.25, z);
    w.mesh.material.uniforms.col.value.set(color); w.mesh.material.uniforms.dry.value = dry ? 1 : 0;
  }
  beam(a: THREE.Vector3, b: THREE.Vector3, color: number, w = 0.2, life = 0.28) { this.beams.push({ a: a.clone(), b: b.clone(), color, w, life, t: 0 }); }
  private flash(x: number, y: number, z: number, color: number, power: number, fade = 11) {
    const i = this.lights[0].intensity < this.lights[1].intensity ? 0 : 1, l = this.lights[i];
    this.fade[i] = fade;
    l.position.set(x, y, z); l.color.set(color); l.intensity = power;
  }

  muzzle(p: THREE.Vector3, w: WeaponDef, dir: THREE.Vector3, own = false) {
    const f = WEAPON_FX[w.id];
    if (f) { this.muzzleFlash(p, f.muzzle, dir, own, f.category !== 'energia'); if (f.breath) this.breath(p, dir, f.breath, f.muzzle); return; }
    if (w.kind === 'flame') return;
    const big = w.kind === 'shell' || w.kind === 'arc' || w.kind === 'rail' || w.kind === 'pellet';
    this.parts.add(p.x, p.y, p.z, { cell: CELL.burst + (Math.random() < 0.5 ? 0 : 1), life: big ? 0.12 : 0.06, size: big ? 2.6 : 1.3, color: w.color, bright: 2, add: 0.8 });
    if (big) for (let i = 0; i < this.n(3); i++) {
      this.parts.add(p.x, p.y, p.z, { cell: CELL.puff + (i % 4), life: 0.5, size: 0.7, grow: 1.3, vx: dir.x * 5 + R(2), vy: 1 + R(1), vz: dir.z * 5 + R(2), drag: 3, color: 0xcfc4bb, end: 0x6d6478, step: true, alpha: 0.8 });
    }
  }
  /** Fogonazo anguloso, un toque de luz real si está cerca y humo que se va con el tiro. */
  private muzzleFlash(p: THREE.Vector3, m: WeaponFx['muzzle'], d: THREE.Vector3, own: boolean, smoke: boolean) {
    this.flashes.add(p, d, m);
    const far = this.eye.distanceTo(p);
    if (own || far < 30) this.flash(p.x + d.x, p.y + 0.4, p.z + d.z, m.mid, m.light * (0.7 + Math.random() * 0.5) * this.flashes.power, 26);
    if (smoke && far < 50 && Math.random() < 0.55 * this.density) {
      this.parts.add(p.x + d.x, p.y + d.y, p.z + d.z, { cell: CELL.strand + Math.floor(Math.random() * 3), life: 0.34, size: 0.7, grow: 0.9, vx: d.x * 7 + R(1), vy: d.y * 7 + 1.2, vz: d.z * 7 + R(1), drag: 4, color: 0xd9cbbb, end: 0x6a6078, stretch: 0.5, alpha: 0.7, melt: true });
    }
  }
  /** Humo que sube del caño caliente cuando se suelta el gatillo. */
  barrelSmoke(x: number, y: number, z: number, heat: number) {
    this.parts.add(x, y, z, { cell: CELL.strand + Math.floor(Math.random() * 3), life: 0.7 + heat * 0.6, size: 0.34, grow: 0.75, vx: R(0.35), vy: 1.7 + Math.random(), vz: R(0.35), drag: 0.5, color: 0xe3d8cc, end: 0x8a8296, stretch: 0.9, alpha: 0.3 + heat * 0.4, melt: true });
  }
  /** Una vaina que salta. `near`: la escucha quien juega. */
  casing(p: THREE.Vector3, vx: number, vy: number, vz: number, near: boolean) { if (this.eye.distanceToSquared(p) < 45 * 45) this.shells.add(p, vx, vy, vz, near); }
  /**
   * Una bala contra chapa o piedra. Las chispas salen hacia donde rebotaría el tiro:
   * de refilón, un abanico largo pegado a la superficie; de frente, una estrella abierta.
   */
  bulletHit(c: Contact, dir: THREE.Vector3, m: NonNullable<WeaponFx['impact']>, owner: Owner | null) {
    const { p, n } = c, face = -dir.dot(n), graze = 1 - Math.min(1, Math.abs(face)), far = this.eye.distanceTo(p), k = far > 60 ? 0.4 : 1;
    v.copy(dir).addScaledVector(n, 2 * Math.max(0, face)).normalize();
    const metal = owner !== null, s = m.speed;
    this.flashes.add(scl.copy(p).addScaledVector(n, 0.06), v, metal ? m.burst : m.chip, 1);
    this.marks.add(c, owner, metal ? MARK.chapa : MARK.piedra, metal ? m.mark : m.mark * 1.7, metal ? 9 : 12);
    const spread = 0.62 - graze * 0.38;
    for (let i = this.n(m.sparks * k * (metal ? 1 : 0.35)); i > 0; i--) {
      const q = s * (0.35 + Math.random() * 0.75), long = Math.random();
      this.parts.add(p.x, p.y, p.z, {
        cell: CELL.needle, life: 0.16 + long * 0.3, size: 0.24 + long * 0.16, stretch: 3 + graze * 2.5, gravity: 30, drag: 1.2,
        vx: (v.x + n.x * 0.3 + R(spread)) * q, vy: (v.y + n.y * 0.3 + R(spread) + 0.15) * q, vz: (v.z + n.z * 0.3 + R(spread)) * q,
        color: 0xfff0c0, end: 0xff4a12, bright: 2.6, add: 0.5,
      });
    }
    if (metal) {
      if (Math.random() < 0.45 * k) this.shard(p, n, v, 9, 0.24, 0xb9b2c4);
      return;
    }
    // Piedra: polvo en pinceladas que sale de la pared, y cascotes que caen.
    for (let i = this.n(2 * k); i > 0; i--) {
      const q = 2.5 + Math.random() * 3.5;
      this.parts.add(p.x + n.x * 0.3, p.y + n.y * 0.3, p.z + n.z * 0.3, { cell: CELL.dab + (i % 2), life: 0.5 + Math.random() * 0.35, size: 0.7, grow: 1.1, vx: (n.x + R(0.35)) * q, vy: (n.y + R(0.3) + 0.25) * q, vz: (n.z + R(0.35)) * q, drag: 3.5, stretch: 0.35, color: m.dust, end: 0x8d7f8c, alpha: 0.85, melt: true });
    }
    for (let i = this.n(3 * k); i > 0; i--) this.shard(p, n, v, 7, 0.2, m.dust);
  }
  private shard(p: THREE.Vector3, n: THREE.Vector3, out: THREE.Vector3, s: number, size: number, color: number) {
    this.parts.add(p.x, p.y, p.z, { cell: CELL.shard + (Math.random() < 0.5 ? 0 : 1), life: 0.5 + Math.random() * 0.4, size: size * (0.7 + Math.random() * 0.8), vx: (n.x * 0.6 + out.x * 0.4 + R(0.5)) * s, vy: 2.5 + Math.random() * s * 0.6, vz: (n.z * 0.6 + out.z * 0.4 + R(0.5)) * s, gravity: 30, spin: R(16), color, end: 0x4a4152 });
  }
  /** Soplido al disparar: cada arma respira para un lado distinto. Fuego corto y humo pintado. */
  private breath(p: THREE.Vector3, d: THREE.Vector3, b: NonNullable<WeaponFx['breath']>, m: FlashFx) {
    if (this.eye.distanceTo(p) > 70) return;
    const back = b.to === 'atras', o = back ? 2.4 : 0;
    // La llamarada de atrás es la mitad que la de la boca.
    if (back) this.flashes.add(v.copy(p).addScaledVector(d, -o), scl.copy(d).negate(), m, 0.62);
    for (let i = this.n(b.n); i > 0; i--) {
      const q = Math.random(), k = i % 2 ? 1 : -1, w = 5 + q * 9;
      const [vx, vy, vz] = back ? [-d.x * w + R(2), R(1.2), -d.z * w + R(2)] : b.to === 'costados' ? [d.z * k * w + d.x * 5, R(1.5), -d.x * k * w + d.z * 5] : [d.x * 4 + R(2.4), 5 + q * 9, d.z * 4 + R(2.4)];
      this.parts.add(p.x - d.x * o, p.y - d.y * o, p.z - d.z * o, { cell: CELL.puff + (i % 4), life: 0.4 + q * 0.4, size: b.size * (0.8 + q * 0.7), grow: b.size * 2.2, vx, vy, vz, drag: 5, stretch: 0.5, color: 0xffc78e, end: 0x6a5d7c, alpha: 0.9, melt: true });
    }
  }
  /** Un proyectil con cuerpo en vuelo. Devuelve los metros que quedan hasta la próxima pincelada de humo. */
  missile(b: BodyFx, x: number, y: number, z: number, vx: number, vy: number, vz: number, age: number, owed: number): number {
    const s = Math.hypot(vx, vy, vz) || 1, dx = vx / s, dy = vy / s, dz = vz / s, back = b.size * TAIL[b.id], len = b.jet.length * (0.65 + Math.random() * 0.6) * Math.min(1, age * 12);
    this.bodies.put(b.id, x, y, z, vx, vy, vz, b.size, age * b.spin * 6.28);
    const ex = x - dx * back, ey = y - dy * back, ez = z - dz * back;
    if (len > 0.1) this.tracers.draw(ex - dx * len, ey - dy * len, ez - dz * len, ex, ey, ez, b.jet, len, false);
    const t = b.trail, far = this.eye.distanceToSquared(v.set(x, y, z)) > 80 * 80 ? 2 : 1, step = (t.every * far) / Math.max(0.5, this.density);
    for (; owed > step; owed -= step) {
      const o = back + b.jet.length * 0.4 + owed - step;
      this.parts.add(x - dx * o, y - dy * o, z - dz * o, { cell: CELL.ribbon + (Math.random() < 0.5 ? 0 : 1), life: t.life * (0.7 + Math.random() * 0.6), size: t.size * far * (0.85 + Math.random() * 0.3), grow: t.grow, vx: dx * 2 + R(0.07), vy: dy * 2 + R(0.07), vz: dz * 2 + R(0.07), drag: 1.5, stretch: t.stretch, color: t.color, end: t.end, alpha: 0.9, melt: true });
    }
    return owed;
  }
  /**
   * Estallido por etapas: destello anguloso, fuego con volumen, onda al ras, chispas y cascotes,
   * y humo que sube y se deshace. `floor`: altura del piso debajo. `owner`: el robot que lo recibió.
   */
  blast(c: Contact, dir: THREE.Vector3, b: BlastFx, owner: Owner | null, floor: number) {
    const { n } = c, far = this.eye.distanceTo(c.p), near = Math.min(1, Math.max(0.5, far / 26)), k = (far > 75 ? 0.45 : 1) / (1 + this.busy * 0.12);
    this.busy++;
    const hit = owner !== null, x = c.p.x + n.x * 0.5, y = c.p.y + n.y * 0.5, z = c.p.z + n.z * 0.5, r = b.radius * near * (hit ? 0.78 : 1), F = b.fire;
    this.flash(x, y + 1, z, F.mid, 42 * b.radius * near * this.flashes.power, 9);
    this.flashes.add(v.set(x, y, z), scl.set(n.x, n.y + 0.35, n.z).normalize(), b.flash, near);
    // Sobre un robot el fuego dura menos: no puede taparlo.
    const last = hit ? 0.7 : 1;
    const puff = (ox: number, oy: number, oz: number, vx: number, vy: number, vz: number, size: number, life: number, fire: number, colors = F) =>
      this.billows.add({ x: x + ox, y: y + oy, z: z + oz, vx, vy, vz, size, grow: size * 0.55, life: life * last, fire, drag: 4.5, rise: 5, colors });
    for (let i = this.n(b.lumps * 1.5 * k), all = i; i > 0; i--) {
      const q = Math.random(), a = (i / all) * 6.28 + R(0.4), cs = Math.cos(a), sn = Math.sin(a);
      if (b.shape === 'erizo') {
        // Un tercio se queda en el centro y le da cuerpo; el resto son las púas.
        if (i <= all * 0.34) { puff(cs * r * 0.14, q * r * 0.2, sn * r * 0.14, cs * 3 + n.x * 4, 2 + q * 4, sn * 3 + n.z * 4, r * (0.3 + q * 0.1), 0.34 + q * 0.2, 0.72); continue; }
        const up = R(1), s = r * (3 + q * 5);
        puff(cs * r * 0.25, up * r * 0.25, sn * r * 0.25, (cs + n.x) * s, (up + n.y + 0.2) * s, (sn + n.z) * s, r * (0.17 + q * 0.17), 0.36 + q * 0.34, 0.6);
      } else if (b.shape === 'onda') {
        if (i <= all * 0.35) puff(cs * r * 0.2, q * r * 0.3, sn * r * 0.2, cs * 4 + n.x * 5, 4 + q * 9, sn * 4 + n.z * 5, r * (0.26 + q * 0.14), 0.45 + q * 0.3, 0.6);
        else { const s = r * (5 + q * 3); puff(cs * r * 0.3, 0, sn * r * 0.3, cs * s + n.x * 4, 1 + q * 3, sn * s + n.z * 4, r * (0.13 + q * 0.12), 0.38 + q * 0.34, 0.55); }
      } else {
        const h = i / all;
        if (i % 3) puff(cs * r * 0.18, h * r * 0.4, sn * r * 0.18, cs * 3, r * (1.5 + h * 7.5), sn * 3, r * (0.3 - h * 0.12 + q * 0.08), 0.6 + q * 0.5, 0.5);
        else { const s = r * (4 + q * 2.5); puff(cs * r * 0.3, 0, sn * r * 0.3, cs * s, 1 + q * 2, sn * s, r * (0.15 + q * 0.1), 0.5 + q * 0.4, 0.3); }
      }
    }
    for (let i = this.n(b.sparks * k); i > 0; i--) {
      const s = 12 + Math.random() * 20, long = Math.random();
      this.parts.add(x, y, z, { cell: CELL.needle, life: 0.25 + long * 0.4, size: 0.3 + long * 0.2, stretch: 4, gravity: 26, drag: 1, vx: (n.x * 0.5 + R(1)) * s, vy: (n.y * 0.5 + Math.random() * 0.9) * s, vz: (n.z * 0.5 + R(1)) * s, color: 0xfff0c0, end: 0xff4212, bright: 2.6, add: 0.5 });
    }
    // Contra un robot saltan pedazos de chapa; contra el piso, cascotes.
    for (let i = this.n((hit ? b.debris * 0.6 + 4 : b.debris) * k); i > 0; i--) this.shard(v.set(x, y, z), n, scl.set(n.x - dir.x * 0.4, 0, n.z - dir.z * 0.4), hit ? 12 : 10 + b.radius, hit ? 0.42 : 0.34, hit ? [0xb9b2c4, 0x6d7288, 0xd9973f][i % 3] : 0xa8978c);
    const low = y - floor < Math.max(3.75, b.radius * 1.5);
    if (low) {
      this.wave(x, floor + 0.02, z, b.radius * (b.shape === 'onda' ? 3.1 : 2.3), F.mid, b.shape === 'columna' ? 0.5 : 0.36, true);
      // Estalló cerca del piso pero contra otra cosa: la quemadura igual queda abajo.
      if (floor < 0.01 && (hit || n.y < 0.5)) { this.burn.p.set(x, 0.08, z); this.burn.lp.copy(this.burn.p); this.marks.add(this.burn, null, MARK.quemado, b.scorch * 0.8, 11); }
    }
    if (c.room > 0.3) this.marks.add(c, owner, MARK.quemado, Math.min(hit ? 1.3 : b.scorch, c.room * 2), hit ? 9 : 14);
    this.wound(c, owner, false);
  }
  private wound(c: Contact, owner: Owner | null, drip: boolean) {
    if (!owner || !c.piece) return;
    if (this.wounds.length > 11) this.wounds.shift();
    this.wounds.push({ piece: c.piece, at: c.lp.clone(), owner, t: 0, drip });
  }
  /** Una gota de metal fundido: pesada, blanca al salir y roja al caer. */
  private drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) {
    this.parts.add(x, y, z, { cell: CELL.spark, life: 0.55 + Math.random() * 0.6, size, stretch: 0.25, gravity: 27, drag: 0.3, vx, vy, vz, color: 0xfff0b0, end: 0xff3206, bright: 2.9, add: 0.25 });
  }
  /**
   * Energía que se junta en un arma antes del tiro. `k` va de 0 a 1 y se queda en 1 cuando está lista;
   * `a` y `b` son la boca (o las dos púas) y `r` la escala del arma. Se llama en cada cuadro.
   */
  charge(f: ChargeFx, e: EnergyFx, a: THREE.Vector3, b: THREE.Vector3, k: number, r: number, seed: number, dt: number) {
    const far = this.eye.distanceToSquared(a), ready = k >= 1;
    if (far > 85 * 85) return;
    if (f.style === 'horquilla') {
      if (far < 45 * 45) this.bolts.put(BOLT.arco, a.x, a.y, a.z, b.x, b.y, b.z, e.arc, f.size * r * (0.5 + k * 0.5), ready ? 0.8 : 0.8 + k * 0.8, 0, seed);
      return;
    }
    // Lista para tirar se calma: queda una estrella chica, no un faro.
    const s = f.size * r * (ready ? 0.3 : 0.2 + k * k * 0.8) * (0.85 + Math.random() * 0.3);
    this.bolts.put(BOLT.estrella, a.x, a.y, a.z, a.x, a.y, a.z, e.main, 1.2, s / e.main.width, 0, seed);
    if (far > 50 * 50) return;
    const R0 = r * (1.7 - k * 0.6);
    // Pocos arcos y gruesos: el que manda es el núcleo que crece.
    for (let i = Math.random() < dt * (ready ? 3 : 14 + k * 16) ? 1 : 0; i > 0; i--) {
      v.set(R(1), R(1), R(1)).normalize().multiplyScalar(R0 * (ready ? 0.6 : 1));
      this.bolts.add(BOLT.arco, a.x + v.x, a.y + v.y, a.z + v.z, a.x, a.y, a.z, e.arc, 0.09, 0.34 * r, 1 + k * 0.9);
    }
    // Esquirlas de luz que caen hacia la punta, cada vez más rápido.
    if (!ready && Math.random() < dt * 46 * this.density) {
      const life = 0.3 - k * 0.14, d = r * 2.1;
      v.set(R(1), R(1), R(1)).normalize();
      this.parts.add(a.x + v.x * d, a.y + v.y * d, a.z + v.z * d, { cell: CELL.needle, life, size: 0.24 * r, stretch: 2.8, vx: -v.x * d / life, vy: -v.y * d / life, vz: -v.z * d / life, color: e.main.edge, end: 0xffffff, bright: 2.2, add: 0.6 });
    }
  }
  /** Un tiro de energía en vuelo: del cañón a la punta si es un haz, o un latigazo corto si es una descarga. */
  energy(e: EnergyFx, sx: number, sy: number, sz: number, x: number, y: number, z: number, seed: number) {
    if (e.beam) { this.bolts.put(BOLT.haz, sx, sy, sz, x, y, z, e.main, 0, 1.3, 0, seed % 9); return; }
    const dx = x - sx, dy = y - sy, dz = z - sz, d = Math.hypot(dx, dy, dz);
    if (d < 0.1) return;
    const k = Math.min(1, e.length / d), q = Math.min(1, (e.length * 0.72) / d);
    this.bolts.put(BOLT.arco, x - dx * k, y - dy * k, z - dz * k, x, y, z, e.main, e.sway, 1, 0, seed % 9);
    this.bolts.put(BOLT.arco, x - dx * q, y - dy * q, z - dz * q, x, y, z, e.arc, e.sway * 1.7, 1, 0, (seed + 4) % 9);
    this.bolts.put(BOLT.estrella, x, y, z, x, y, z, e.main, 0, 3.2, 0, (seed + 2) % 9);
  }
  /** El haz ya llegó: queda un momento en el aire, se deshebra y suelta chispas que lo rodean. */
  beamDone(e: EnergyFx, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
    if (!e.beam) return;
    const d = Math.hypot(x - sx, y - sy, z - sz) || 1, n = this.n(4);
    this.bolts.add(BOLT.haz, sx, sy, sz, x, y, z, e.main, e.beam.life, 0, 1);
    for (let i = 0; i < n; i++) {
      // Cada arco abraza un tramo distinto, así el recorrido entero chisporrotea.
      const a = (i + Math.random() * 0.4) / n, b = Math.min(1, a + Math.min(0.5, 9 / d) + Math.random() * 0.1);
      this.bolts.add(BOLT.arco, sx + (x - sx) * a, sy + (y - sy) * a, sz + (z - sz) * a, sx + (x - sx) * b, sy + (y - sy) * b, sz + (z - sz) * b, e.arc, e.beam.life * (0.35 + Math.random() * 0.4), e.sway, 1);
    }
  }
  /** Golpe de energía. En un robot funde la chapa o le reparte la descarga; en la piedra levanta polvo y la deja vidriada. */
  energyHit(c: Contact, dir: THREE.Vector3, m: MeltFx, e: EnergyFx, owner: Owner | null) {
    const { p, n } = c, metal = owner !== null, hot = m.scar === 'fundido', far = this.eye.distanceTo(p), k = far > 60 ? 0.45 : 1;
    v.copy(dir).addScaledVector(n, 2 * Math.max(0, -dir.dot(n))).normalize();
    const ox = v.x, oy = v.y, oz = v.z;
    this.flashes.add(scl.copy(p).addScaledVector(n, 0.08), v, m.burst, metal ? 1 : 0.8);
    if (hot && far < 60) this.flash(p.x + n.x, p.y + n.y, p.z + n.z, metal ? 0xffb060 : e.main.edge, 55 * this.flashes.power, 9);
    // En el piso no hay para dónde chorrear: queda una quemadura con brasas.
    if (c.room > 0.15) this.marks.add(c, owner, !hot ? MARK.rayo : !metal && n.y > 0.5 ? MARK.quemado : MARK.fundido, Math.min(metal ? m.mark : m.mark * 1.25, c.room * (metal ? 9 : 2)), hot ? (metal ? 8 : 7) : 5);
    // La descarga corre por la superficie, no sale al aire.
    for (let i = this.n((metal ? m.crawl : m.crawl * 0.5) * k); i > 0; i--) {
      v.set(R(1), R(1), R(1)); v.addScaledVector(n, -v.dot(n)).normalize().multiplyScalar(0.7 + Math.random() * 1.1);
      const lift = 0.18;
      this.bolts.add(BOLT.arco, p.x + n.x * lift, p.y + n.y * lift, p.z + n.z * lift, p.x + v.x + n.x * lift, p.y + v.y + n.y * lift, p.z + v.z + n.z * lift, e.arc, 0.13 + Math.random() * 0.16, 0.5, 1.15);
    }
    for (let i = m.drops && this.n(m.drops * k * (metal ? 1 : 0.35)); i > 0; i--) {
      const s = 3 + Math.random() * 6;
      this.drop(p.x + n.x * 0.15, p.y, p.z + n.z * 0.15, (n.x * 0.8 + ox * 0.3 + R(0.6)) * s, 1.5 + Math.random() * 6, (n.z * 0.8 + oz * 0.3 + R(0.6)) * s, 0.3 + Math.random() * 0.26);
    }
    for (let i = this.n(m.sparks * k * (metal ? 1 : 0.5)); i > 0; i--) {
      const s = 10 + Math.random() * 16;
      this.parts.add(p.x, p.y, p.z, { cell: CELL.needle, life: 0.12 + Math.random() * 0.24, size: 0.26, stretch: 4, gravity: 18, drag: 1.5, vx: (ox + n.x * 0.4 + R(0.7)) * s, vy: (oy + n.y * 0.4 + R(0.7)) * s, vz: (oz + n.z * 0.4 + R(0.7)) * s, color: 0xffffff, end: hot ? 0xff5a14 : e.main.edge, bright: 2.5, add: 0.5 });
    }
    if (metal) { if (hot) this.wound(c, owner, true); return; }
    for (let i = this.n((hot ? 3 : 1) * k); i > 0; i--) {
      const s = 2.5 + Math.random() * 4;
      this.parts.add(p.x + n.x * 0.3, p.y + n.y * 0.3, p.z + n.z * 0.3, { cell: CELL.dab + (i % 2), life: 0.5 + Math.random() * 0.4, size: hot ? 0.95 : 0.6, grow: 1.2, vx: (n.x + R(0.35)) * s, vy: (n.y + R(0.3) + 0.3) * s, vz: (n.z + R(0.35)) * s, drag: 3.5, stretch: 0.35, color: m.dust, end: 0x85788c, alpha: 0.85, melt: true });
    }
    for (let i = this.n((hot ? 5 : 2) * k); i > 0; i--) this.shard(p, n, v.set(ox, oy, oz), hot ? 9 : 6, hot ? 0.28 : 0.18, m.dust);
  }
  /** Contacto de sobra para la quemadura del piso. */
  private burn: Contact = newContact();
  flame(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number) {
    this.parts.add(x, y, z, {
      cell: CELL.flame + (Math.random() < 0.5 ? 0 : 1), life, size: 0.7, grow: 3, vx, vy, vz, drag: 0.6, color: 0xffd27a, end: 0xc23a1c, bright: 1.7, add: 0.55, spin: R(5), step: true,
    });
  }
  impact(x: number, y: number, z: number, w: WeaponDef | null, robot: boolean) {
    if (w?.kind === 'flame') {
      if (Math.random() < 0.4) this.parts.add(x, y, z, { cell: CELL.flame, life: 0.35, size: 1, grow: 1.2, vy: 3, color: 0xffb45a, end: 0xa03020, bright: 1.4, add: 0.5, step: true });
      return;
    }
    const col = robot ? 0xffe0a0 : 0xd9c6ae, c = w?.color ?? 0xffd080;
    this.parts.add(x, y, z, { cell: CELL.burst, life: 0.09, size: w?.kind === 'rail' ? 4 : w?.kind === 'plasma' ? 2.4 : 1.2, color: c, bright: 1.8, add: 0.8 });
    for (let i = 0; i < this.n(w?.kind === 'rail' ? 12 : w?.kind === 'plasma' ? 5 : 2); i++) {
      this.parts.add(x, y, z, { cell: CELL.spark, life: 0.22 + Math.random() * 0.2, size: 0.3, stretch: 2.5, vx: R(13), vy: 3 + R(9), vz: R(13), gravity: 26, color: robot ? c : col, bright: robot ? 2 : 1, add: 0.7 });
    }
    if (!robot && Math.random() < 0.5) this.parts.add(x, y, z, { cell: CELL.dust, life: 0.4, size: 0.6, grow: 1, vy: 1, color: 0xcbb9a6, end: 0x86798a, step: true, alpha: 0.7 });
  }
  explosion(x: number, y: number, z: number, r: number, color: number) {
    // Las que estallan pegadas a la cámara se achican: tienen que asustar, no dejarte ciego.
    const near = Math.min(1, Math.max(0.4, Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) / 30));
    this.flash(x, y + 1.5, z, color, 90 * r * near);
    this.parts.add(x, y, z, { cell: CELL.burst, life: 0.17, size: r * 2.6 * near, color: 0xfff0c8, bright: 1 + 1.6 * near, add: 0.7, step: true });
    this.parts.add(x, y, z, { cell: CELL.glow, life: 0.35, size: r * 5 * near, color, bright: 0.8 * near, add: 1 });
    for (let i = 0; i < this.n(7); i++) {
      const a = Math.random() * 6.28, s = r * (1.5 + Math.random() * 2);
      this.parts.add(x + Math.cos(a) * r * 0.3, y + R(r * 0.2), z + Math.sin(a) * r * 0.3, {
        cell: CELL.puff + (i % 4), life: 0.55 + Math.random() * 0.45, size: r * 0.6 * near, grow: r * 0.75 * near, vx: Math.cos(a) * s, vy: r * (0.6 + Math.random()), vz: Math.sin(a) * s,
        drag: 3.2, color: i % 2 ? 0xffa24d : 0xe8d2bc, end: 0x4d425c, bright: i % 2 ? 1.3 : 0.9, step: true, spin: R(1),
      });
    }
    for (let i = 0; i < this.n(8); i++) this.parts.add(x, y, z, { cell: CELL.spark, life: 0.4 + Math.random() * 0.3, size: 0.42, stretch: 3, vx: R(22), vy: 6 + Math.random() * 14, vz: R(22), gravity: 30, color, bright: 2.2, add: 0.8 });
    this.wave(x, Math.max(0, y - 0.6), z, r * 1.9, color, 0.4);
  }
  /** Un coloso que cae: tres explosiones, chapas volando y una columna de humo. */
  death(x: number, y: number, z: number, h: number, colors: number[]) {
    this.explosion(x, y + h * 0.5, z, 5, 0xffa040);
    for (let i = 0; i < this.n(22); i++) {
      this.parts.add(x + R(1.5), y + h * (0.3 + Math.random() * 0.6), z + R(1.5), {
        cell: CELL.flake, life: 1 + Math.random() * 0.9, size: 0.6 + Math.random() * 0.9, vx: R(17), vy: 9 + Math.random() * 14, vz: R(17), gravity: 32, spin: R(14), color: colors[i % colors.length], end: 0x3a3142,
      });
    }
    for (let i = 0; i < this.n(10); i++) {
      this.parts.add(x + R(2), y + 1 + i * 0.6, z + R(2), { cell: CELL.puff + (i % 4), life: 1.3 + Math.random() * 0.8, size: 2.4, grow: 3.6, vx: R(2), vy: 4 + Math.random() * 5, vz: R(2), drag: 1.1, color: 0x8a7a80, end: 0x352c42, step: true });
    }
  }
  step(x: number, y: number, z: number, heavy: number) {
    for (let i = 0; i < this.n(heavy > 1.3 ? 4 : 1); i++) this.parts.add(x + R(0.7), y + 0.3, z + R(0.7), { cell: CELL.dust, life: 0.45, size: 0.5 * heavy, grow: 1.1 * heavy, vx: R(2), vy: 0.9, vz: R(2), drag: 2, color: 0xcdb8a4, end: 0x9a8a98, step: true, alpha: 0.55 });
  }
  chimney(x: number, y: number, z: number) {
    this.parts.add(x, y, z, { cell: CELL.puff + Math.floor(Math.random() * 4), life: 1.2, size: 0.5, grow: 1.7, vx: R(0.5), vy: 3.2, vz: R(0.5), drag: 0.6, color: 0xb9aeb4, end: 0x6a5f78, step: true, alpha: 0.7 });
  }
  heal(x: number, y: number, z: number, r: number) {
    this.parts.add(x + R(r), y + 1 + Math.random() * 3, z + R(r), { cell: CELL.cross, life: 0.8, size: 0.55, vy: 3.4, color: 0x8dffb0, bright: 1.5, add: 0.6 });
  }
  jam(x: number, y: number, z: number, r: number) {
    this.parts.add(x + R(r), y + Math.random() * 5, z + R(r), { cell: CELL.bolt, life: 0.12, size: 1.9, color: 0xa9d8ff, bright: 2, add: 0.9 });
  }
  jet(x: number, y: number, z: number, color: number) {
    this.parts.add(x + R(0.5), y, z + R(0.5), { cell: CELL.flame, life: 0.3, size: 1.1, grow: 0.7, vy: -7, color, end: 0x5a4a78, bright: 1.8, add: 0.6, step: true });
  }
  spawn(x: number, y: number, z: number, color: number) {
    this.wave(x, y, z, 9, color, 0.7);
    for (let i = 0; i < this.n(14); i++) { const a = (i / 14) * 6.28; this.parts.add(x + Math.cos(a) * 2.6, y + 0.3, z + Math.sin(a) * 2.6, { cell: CELL.spark, life: 0.7, size: 0.5, stretch: 4, vy: 10 + Math.random() * 9, color, bright: 2, add: 0.9 }); }
  }

  /** Proyectiles del cuadro actual: se vuelven a cargar todos cada vez. */
  beginStreaks() { this.nStreaks = 0; this.tracers.begin(); this.bodies.begin(); }
  streak(x: number, y: number, z: number, vx: number, vy: number, vz: number, w: WeaponDef) {
    if (this.nStreaks >= 690 || w.kind === 'flame') return;
    const t = SHAPE[w.kind] ?? SHAPE.bullet;
    this.put(v.set(x, y, z), q.setFromUnitVectors(Z, scl.set(vx, vy, vz).normalize()), t[0], t[1], w.color, t[2]);
  }
  private put(p: THREE.Vector3, r: THREE.Quaternion, wid: number, len: number, color: number, bright: number) {
    const i = this.nStreaks++;
    this.streaks.setMatrixAt(i, mtx.compose(p, r, scl.set(wid, wid, len)));
    this.streaks.setColorAt(i, cA.set(color).multiplyScalar(bright));
  }
  update(dt: number) {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t += dt;
      if (b.t > b.life || this.nStreaks > 690) { this.beams.splice(i, 1); continue; }
      const d = b.b.clone().sub(b.a), L = d.length() || 1;
      this.put(v.copy(b.a).addScaledVector(d, 0.5), q.setFromUnitVectors(Z, d.multiplyScalar(1 / L)), b.w * (1 - b.t / b.life), L / 2, b.color, 3);
    }
    this.streaks.count = this.nStreaks;
    this.streaks.instanceMatrix.needsUpdate = true;
    if (this.streaks.instanceColor) this.streaks.instanceColor.needsUpdate = true;
    for (const w of this.waves) {
      if (!w.mesh.visible) continue;
      w.t += dt;
      const u = Math.floor((w.t / w.life) * 14) / 14;
      if (u >= 1) { w.mesh.visible = false; continue; }
      w.mesh.scale.setScalar(w.r); w.mesh.material.uniforms.u.value = u;
    }
    this.tracers.update(dt); this.bodies.end(); this.billows.update(dt); this.bolts.update(dt);
    this.busy *= Math.exp(-dt * 3);
    for (const w of this.wounds) {
      w.t += dt;
      if (w.owner.gone || w.owner.faded || !w.owner.root.visible || Math.random() > dt * (w.drip ? 15 : 9) * (1 - w.t / 1.6) * this.density) continue;
      w.piece.localToWorld(v.copy(w.at));
      if (w.drip && Math.random() < 0.75) this.drop(v.x + R(0.15), v.y - 0.2, v.z + R(0.15), R(0.8), -0.5, R(0.8), 0.26 + Math.random() * 0.14);
      else this.barrelSmoke(v.x, v.y, v.z, 0.9);
    }
    if (this.wounds.length && this.wounds[0].t > 1.6) this.wounds.shift();
    this.flashes.update(dt); this.shells.update(dt); this.marks.update(dt);
    this.lights.forEach((l, i) => { l.intensity *= Math.exp(-dt * this.fade[i]); });
    this.parts.update(dt);
  }
  dispose() { this.streaks.dispose(); this.tracers.dispose(); this.flashes.dispose(); this.shells.dispose(); this.marks.dispose(); this.billows.dispose(); this.bodies.dispose(); this.bolts.dispose(); this.parts.clear(); this.beams.length = 0; }
}
/** Ancho, largo y brillo de cada tipo de proyectil. */
const SHAPE: Record<string, [number, number, number]> = {
  bullet: [0.11, 1.7, 2.6], pellet: [0.09, 1.3, 2.4], plasma: [0.34, 1.15, 2.4], rocket: [0.2, 0.75, 1.6], rail: [0.14, 5, 3.4], shell: [0.36, 0.8, 2.2], arc: [0.48, 0.6, 1.9],
};
/** Paredes del domo. */
export function domeMesh(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  return new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { col: { value: new THREE.Color(0x7fd6ff) }, k: { value: 1 }, t: { value: 0 } },
    vertexShader: 'varying vec3 n, e, o; void main(){ vec4 m = modelViewMatrix * vec4(position,1.0); n = normalize(normalMatrix * normal); e = normalize(-m.xyz); o = position; gl_Position = projectionMatrix * m; }',
    fragmentShader: `varying vec3 n, e, o; uniform vec3 col; uniform float k, t;
      void main(){ float f = 1.0 - abs(dot(n, e)); float b = step(0.86, fract(o.y * 5.0 - t * 0.7 + sin(atan(o.x, o.z) * 6.0) * 0.12));
        gl_FragColor = vec4(col * (smoothstep(0.55, 0.95, f) * 0.9 + 0.07 + b * 0.16) * k, 1.0); }`,
  }));
}
