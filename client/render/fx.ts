/** Efectos: partículas pintadas, proyectiles, ondas y rayos. Todo en muy pocas llamadas de dibujo. */
import * as THREE from 'three';
import type { WeaponDef } from '../../shared/weapons.ts';
import { WEAPON_FX } from '../weaponFx.ts';
import type { WeaponFx } from '../weaponFx.ts';
import { Tracers } from './tracers.ts';

/* ---------------- Atlas dibujado a mano (4x4) ---------------- */
const CELL = { puff: 0, burst: 4, glow: 6, ring: 7, flame: 8, spark: 10, dust: 11, bolt: 12, cross: 13, flake: 14, disc: 15 } as const;
let atlasTex: THREE.CanvasTexture | null = null;
function atlas(): THREE.CanvasTexture {
  if (atlasTex) return atlasTex;
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S * 4;
  const g = c.getContext('2d')!;
  let seed = 77;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cell = (i: number, fn: () => void) => {
    g.save(); g.beginPath();
    g.rect((i % 4) * S, Math.floor(i / 4) * S, S, S); g.clip();
    g.translate((i % 4) * S + S / 2, Math.floor(i / 4) * S + S / 2);
    fn(); g.restore();
  };
  const blob = (x: number, y: number, r: number, col: string, wob = 0.13) => {
    g.fillStyle = col; g.beginPath();
    const n = 14, ph = rnd() * 9;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, q = r * (1 + Math.sin(a * 3 + ph) * wob * 0.6 + (rnd() - 0.5) * wob);
      if (i) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    g.fill();
  };
  // Humo: tres tonos planos superpuestos, luz arriba a la izquierda.
  for (let i = 0; i < 4; i++) cell(CELL.puff + i, () => {
    // Pinceladas cortas que siguen la forma: oscuras abajo, claras arriba.
    const lumps = Array.from({ length: 5 }, () => [(rnd() - 0.5) * 80, (rnd() - 0.5) * 70, 40 + rnd() * 22]);
    const dabs: [number, number, number, number, number][] = [];
    for (const [x, y, r] of lumps) for (let k = 0; k < 46; k++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r;
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      const light = (-(py - y) * 0.75 - (px - x) * 0.45) / r;
      dabs.push([px, py, a + Math.PI / 2, light + (rnd() - 0.5) * 0.5, 0.6 + rnd() * 0.7]);
    }
    dabs.sort((p, q) => p[3] - q[3]);
    for (const [x, y, a, l, s] of dabs) {
      const t = Math.round(Math.min(252, Math.max(112, 182 + l * 78)));
      g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = `rgb(${t},${t - 3},${t - 1})`;
      g.beginPath(); g.ellipse(0, 0, 21 * s, 9 * s, 0, 0, 7); g.fill(); g.restore();
    }
  });
  for (let i = 0; i < 2; i++) cell(CELL.burst + i, () => {
    for (const [k, col] of [[1, 'rgb(150,150,150)'], [0.7, 'rgb(215,215,215)'], [0.42, 'white']] as const) {
      g.fillStyle = col; g.beginPath();
      const n = 11 + i * 3;
      for (let q = 0; q < n * 2; q++) {
        const a = (q / (n * 2)) * Math.PI * 2, r = (q % 2 ? 42 + rnd() * 14 : 78 + rnd() * 44) * k;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.fill();
    }
  });
  cell(CELL.glow, () => {
    const q = g.createRadialGradient(0, 0, 0, 0, 0, 125);
    q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.25, 'rgba(255,255,255,.55)'); q.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = q; g.fillRect(-128, -128, 256, 256);
  });
  cell(CELL.ring, () => {
    for (let i = 0; i < 60; i++) {
      const a = rnd() * 6.28, l = 0.3 + rnd() * 0.8;
      g.strokeStyle = `rgba(255,255,255,${0.3 + rnd() * 0.6})`; g.lineWidth = 2 + rnd() * 6;
      g.beginPath(); g.arc(0, 0, 100 + (rnd() - 0.5) * 18, a, a + l); g.stroke();
    }
  });
  for (let i = 0; i < 2; i++) cell(CELL.flame + i, () => {
    for (const [k, col] of [[1, 'rgb(135,135,135)'], [0.68, 'rgb(205,205,205)'], [0.38, 'white']] as const) {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, -112 * k);
      g.bezierCurveTo(30 * k + i * 12, -50 * k, 82 * k, -10 * k, 60 * k, 45 * k);
      g.bezierCurveTo(40 * k, 95 * k, -45 * k, 95 * k, -62 * k, 42 * k);
      g.bezierCurveTo(-85 * k, -5 * k, -22 * k - i * 15, -30 * k, 0, -112 * k); g.fill();
    }
  });
  cell(CELL.spark, () => { g.fillStyle = 'white'; g.beginPath(); g.moveTo(0, -120); g.quadraticCurveTo(20, 40, 0, 110); g.quadraticCurveTo(-20, 40, 0, -120); g.fill(); });
  cell(CELL.dust, () => { for (let i = 0; i < 8; i++) blob((rnd() - 0.5) * 120, (rnd() - 0.5) * 60 + 20, 22 + rnd() * 26, `rgb(${190 + rnd() * 60},${185 + rnd() * 60},${180 + rnd() * 60})`); });
  cell(CELL.bolt, () => {
    g.strokeStyle = 'white'; g.lineWidth = 11; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(-10, -115);
    for (let y = -80; y <= 110; y += 32) g.lineTo((rnd() - 0.5) * 80, y);
    g.stroke();
  });
  cell(CELL.cross, () => { g.fillStyle = 'white'; g.fillRect(-26, -80, 52, 160); g.fillRect(-80, -26, 160, 52); });
  cell(CELL.flake, () => { g.fillStyle = 'white'; g.beginPath(); g.moveTo(-60, 10); g.lineTo(-10, -55); g.lineTo(65, -20); g.lineTo(35, 50); g.lineTo(-30, 45); g.fill(); });
  cell(CELL.disc, () => blob(0, 0, 108, 'white', 0.05));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (atlasTex = t);
}

interface PartInit {
  cell: number; life: number; size: number; grow?: number; vx?: number; vy?: number; vz?: number;
  drag?: number; gravity?: number; color: number; end?: number; bright?: number; add?: number; spin?: number; stretch?: number; alpha?: number;
  /** Con `step`, la animación avanza a 12 cuadros por segundo. */
  step?: boolean;
}
interface Part extends Required<PartInit> { x: number; y: number; z: number; age: number; rot: number }

const cA = new THREE.Color(), cB = new THREE.Color();
type TracerDir = { x: number; y: number; z: number };

class Particles {
  readonly mesh: THREE.Mesh;
  private list: Part[] = [];
  /** Partículas apagadas, listas para volver a usarse. */
  private free: Part[] = [];
  private pos: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private misc: THREE.InstancedBufferAttribute;
  private dir: THREE.InstancedBufferAttribute;
  private geo = new THREE.InstancedBufferGeometry();
  limit = 1600;
  constructor() {
    const N = 1600, q = new THREE.PlaneGeometry(1, 1);
    this.geo.index = q.index;
    this.geo.setAttribute('position', q.attributes.position);
    this.geo.setAttribute('uv', q.attributes.uv);
    const mk = (n: string, s: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(N * s), s);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(n, a);
      return a;
    };
    this.pos = mk('iPos', 4); this.col = mk('iCol', 4); this.misc = mk('iMisc', 4); this.dir = mk('iDir', 3);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { map: { value: atlas() } },
      vertexShader: `attribute vec4 iPos, iCol, iMisc; attribute vec3 iDir; varying vec2 vUv; varying vec4 vC; varying float vAdd;
        void main(){ vC = iCol; vAdd = iMisc.z;
          vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
          vec2 p = position.xy * iPos.w; float a = iMisc.x;
          if (iMisc.w > 0.0) { vec3 d = (modelViewMatrix * vec4(iDir, 0.0)).xyz; a = atan(-d.x, d.y); p.y *= 1.0 + iMisc.w; }
          p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p; mv.xy += p; mv.z += iPos.w * 0.25;
          gl_Position = projectionMatrix * mv;
          float f = iMisc.y; vUv = (vec2(mod(f, 4.0), 3.0 - floor(f / 4.0)) + uv) / 4.0; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec4 vC; varying float vAdd;
        void main(){ vec4 t = texture2D(map, vUv); float a = t.a * vC.a; if (a < 0.01) discard;
          gl_FragColor = vec4(t.rgb * vC.rgb * a, a * (1.0 - vAdd)); }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  add(x: number, y: number, z: number, o: PartInit) {
    if (this.list.length >= this.limit) this.free.push(this.list.shift()!);
    const p = this.free.pop() ?? ({} as Part);
    p.x = x; p.y = y; p.z = z; p.age = 0; p.rot = Math.random() * 6.28;
    p.cell = o.cell; p.life = o.life; p.size = o.size; p.color = o.color; p.end = o.end ?? o.color;
    p.grow = o.grow ?? 0; p.vx = o.vx ?? 0; p.vy = o.vy ?? 0; p.vz = o.vz ?? 0; p.drag = o.drag ?? 0; p.gravity = o.gravity ?? 0;
    p.bright = o.bright ?? 1; p.add = o.add ?? 0; p.spin = o.spin ?? 0; p.stretch = o.stretch ?? 0; p.alpha = o.alpha ?? 1; p.step = o.step ?? false;
    this.list.push(p);
  }
  clear() { this.free.push(...this.list); this.list.length = 0; }
  update(dt: number) {
    let n = 0;
    const l = this.list, P = this.pos.array, C = this.col.array, M = this.misc.array, D = this.dir.array;
    for (const p of l) {
      p.age += dt;
      if (p.age >= p.life) { this.free.push(p); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.gravity * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (p.gravity && p.y < 0.1) { p.y = 0.1; p.vy *= -0.3; }
      const age = p.step ? Math.floor(p.age * 12) / 12 : p.age, u = age / p.life;
      const i = n++;
      l[i] = p;
      P[i * 4] = p.x; P[i * 4 + 1] = p.y; P[i * 4 + 2] = p.z;
      P[i * 4 + 3] = p.size + p.grow * (1 - (1 - u) * (1 - u));
      cA.set(p.color).lerp(cB.set(p.end), u).multiplyScalar(p.bright);
      // El humo pintado no se desvanece: se achica y desaparece de golpe al final.
      const al = p.alpha * (p.step ? (u > 0.72 ? 1 - (u - 0.72) / 0.28 : 1) : 1 - u * u);
      C[i * 4] = cA.r; C[i * 4 + 1] = cA.g; C[i * 4 + 2] = cA.b; C[i * 4 + 3] = al;
      M[i * 4] = p.step ? Math.floor(p.rot * 3) / 3 : p.rot; M[i * 4 + 1] = p.cell; M[i * 4 + 2] = p.add; M[i * 4 + 3] = p.stretch;
      D[i * 3] = p.vx; D[i * 3 + 1] = p.vy; D[i * 3 + 2] = p.vz;
    }
    l.length = n;
    this.geo.instanceCount = n;
    for (const a of [this.pos, this.col, this.misc, this.dir]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}

const v = new THREE.Vector3(), q = new THREE.Quaternion(), mtx = new THREE.Matrix4(), scl = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
const R = (a: number) => (Math.random() - 0.5) * 2 * a;

export class Fx {
  readonly group = new THREE.Group();
  private parts = new Particles();
  readonly tracers = new Tracers();
  private streaks: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private nStreaks = 0;
  private waves: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; t: number; life: number; r: number }[] = [];
  private beams: { a: THREE.Vector3; b: THREE.Vector3; color: number; t: number; life: number; w: number }[] = [];
  private lights: THREE.PointLight[] = [];
  /** 0..1: con calidad baja se generan menos partículas. */
  density = 1;
  /** Posición de la cámara, para medir qué tan encima estalla algo. */
  readonly eye = new THREE.Vector3();

  constructor() {
    this.streaks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ fog: false }), 700);
    this.streaks.frustumCulled = false;
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streaks.setColorAt(0, new THREE.Color());
    this.group.add(this.parts.mesh, this.streaks, this.tracers.mesh);
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { col: { value: new THREE.Color() }, u: { value: 0 } },
        vertexShader: 'varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec2 p; uniform vec3 col; uniform float u;
          float h(float n){ return fract(sin(floor(n) * 91.7) * 4358.5); }
          void main(){ float r = length(p), a = atan(p.x, p.y) * 9.0; float w = mix(0.4, 0.06, u);
            float e = u * 0.92 + (h(a) - 0.5) * 0.06; float k = smoothstep(e - w, e, r) * step(r, e + 0.02);
            gl_FragColor = vec4(col * k * (1.0 - u) * 2.2, 1.0); }`,
      }));
      mesh.visible = false; mesh.renderOrder = 3;
      this.group.add(mesh);
      this.waves.push({ mesh, t: 0, life: 1, r: 1 });
    }
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffa050, 0, 34, 1.6); this.lights.push(l); this.group.add(l); }
  }
  private n(k: number) { return Math.max(1, Math.round(k * this.density)); }

  wave(x: number, y: number, z: number, r: number, color: number, life = 0.6) {
    const w = this.waves.reduce((a, b) => (b.mesh.visible && !a.mesh.visible ? a : !b.mesh.visible ? b : a.t / a.life > b.t / b.life ? a : b));
    w.t = 0; w.life = life; w.r = r;
    w.mesh.visible = true; w.mesh.position.set(x, y + 0.25, z);
    w.mesh.material.uniforms.col.value.set(color);
  }
  beam(a: THREE.Vector3, b: THREE.Vector3, color: number, w = 0.2, life = 0.28) { this.beams.push({ a: a.clone(), b: b.clone(), color, w, life, t: 0 }); }
  private flash(x: number, y: number, z: number, color: number, power: number) {
    const l = this.lights[0].intensity < this.lights[1].intensity ? this.lights[0] : this.lights[1];
    l.position.set(x, y, z); l.color.set(color); l.intensity = power;
  }

  muzzle(p: THREE.Vector3, w: WeaponDef, dir: THREE.Vector3) {
    const f = WEAPON_FX[w.id];
    if (f) return this.muzzleFlash(p, f.muzzle);
    if (w.kind === 'flame') return;
    const big = w.kind === 'shell' || w.kind === 'arc' || w.kind === 'rail' || w.kind === 'pellet';
    this.parts.add(p.x, p.y, p.z, { cell: CELL.burst + (Math.random() < 0.5 ? 0 : 1), life: big ? 0.12 : 0.06, size: big ? 2.6 : 1.3, color: w.color, bright: 2, add: 0.8 });
    if (big) for (let i = 0; i < this.n(3); i++) {
      this.parts.add(p.x, p.y, p.z, { cell: CELL.puff + (i % 4), life: 0.5, size: 0.7, grow: 1.3, vx: dir.x * 5 + R(2), vy: 1 + R(1), vz: dir.z * 5 + R(2), drag: 3, color: 0xcfc4bb, end: 0x6d6478, step: true, alpha: 0.8 });
    }
  }
  /** Fogonazo de ametralladora: nunca sale dos veces igual, por eso parece que titila. */
  private muzzleFlash(p: THREE.Vector3, m: WeaponFx['muzzle']) {
    const k = 0.75 + Math.random() * 0.5;
    // Se adelanta hacia la cámara: visto desde atrás asoma alrededor del arma en vez de quedar tapado.
    v.copy(this.eye).sub(p).normalize().multiplyScalar(m.lift).add(p);
    const { x, y, z } = v;
    this.parts.add(x, y, z, { cell: CELL.glow, life: m.life * 1.6, size: m.glow * k, color: m.color, bright: 0.28, add: 1 });
    this.parts.add(x, y, z, { cell: CELL.burst + (Math.random() < 0.5 ? 0 : 1), life: m.life, size: m.size * k, color: m.color, bright: 2.2, add: 0.6 });
  }
  /** Chispas que saltan hacia atrás, por donde vino el tiro, y se abren. */
  private sparkHit(x: number, y: number, z: number, m: WeaponFx['impact'], robot: boolean, dir: TracerDir) {
    this.parts.add(x, y, z, { cell: CELL.burst + (Math.random() < 0.5 ? 0 : 1), life: 0.07, size: m.flash * (robot ? 1 : 0.75), color: m.color, bright: 2.2, add: 0.7 });
    for (let i = 0; i < this.n(robot ? m.sparks : m.sparks * 0.6); i++) {
      const back = m.speed * (0.25 + Math.random() * 0.5), s = m.speed * 0.75;
      this.parts.add(x, y, z, { cell: CELL.spark, life: 0.18 + Math.random() * 0.2, size: 0.42, stretch: 3, vx: R(s) - dir.x * back, vy: 3 + R(s * 0.8) - dir.y * back, vz: R(s) - dir.z * back, gravity: 28, color: m.color, end: 0xff5a1c, bright: 2.4, add: 0.7 });
    }
    if (!robot) this.parts.add(x, y, z, { cell: CELL.dust, life: 0.45, size: 0.7, grow: 1.4, vx: -dir.x * 2, vy: 1.2, vz: -dir.z * 2, color: 0xd8c6b0, end: 0x86798a, step: true, alpha: 0.75 });
  }
  trail(x: number, y: number, z: number, w: WeaponDef) {
    if (w.kind === 'rocket') {
      this.parts.add(x, y, z, { cell: CELL.puff + Math.floor(Math.random() * 4), life: 0.55, size: 0.4, grow: 0.75, vx: R(0.6), vy: 0.6, vz: R(0.6), color: 0xf2d2b4, end: 0x77708a, step: true, alpha: 0.75 });
    } else if (w.kind === 'arc' || w.kind === 'shell') {
      this.parts.add(x, y, z, { cell: CELL.glow, life: 0.28, size: 1.1, grow: -0.8, color: w.color, bright: 1.4, add: 1 });
    }
  }
  flame(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number) {
    this.parts.add(x, y, z, {
      cell: CELL.flame + (Math.random() < 0.5 ? 0 : 1), life, size: 0.7, grow: 3, vx, vy, vz, drag: 0.6, color: 0xffd27a, end: 0xc23a1c, bright: 1.7, add: 0.55, spin: R(5), step: true,
    });
  }
  /** `dir`: hacia dónde viajaba el tiro, normalizado. */
  impact(x: number, y: number, z: number, w: WeaponDef | null, robot: boolean, dir: TracerDir) {
    const f = w && WEAPON_FX[w.id];
    if (f) return this.sparkHit(x, y, z, f.impact, robot, dir);
    if (w?.splash) return this.explosion(x, y, z, w.splash * 0.62, w.color);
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
  beginStreaks() { this.nStreaks = 0; this.tracers.begin(); }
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
    this.tracers.update(dt);
    for (const l of this.lights) l.intensity *= Math.exp(-dt * 11);
    this.parts.update(dt);
  }
  dispose() { this.streaks.dispose(); this.tracers.dispose(); this.parts.clear(); this.beams.length = 0; }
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
