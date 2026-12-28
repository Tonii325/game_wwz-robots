/** Todo lo que se ve del escenario: ciudad, suelo, cielo, balizas y puestos de reparación. */
import * as THREE from 'three';
import { MAPS } from '../../shared/maps.ts';
import type { Box, MapDef, MapId } from '../../shared/maps.ts';
import { groundAt } from '../../shared/physics.ts';
import { BEACON_RADIUS } from '../../shared/constants.ts';
import { Sculpt, ambience, paintMaterial } from './paint.ts';
import type { Stage } from './stage.ts';

export interface Mood {
  sun: number; sunPower: number; sunDir: [number, number, number];
  skyLight: number; groundLight: number; hemi: number;
  top: number; mid: number; low: number; disc: number; cloud: number;
  fog: number; fogNear: number; fogFar: number;
  rim: number; shade: number; lift: number; gain: number; exposure: number;
  walls: number[]; trims: number[]; roofs: number[]; windows: number[]; floor: number[]; grout: number; accents: number[];
}
export const MOODS: Record<MapId, Mood> = {
  cenit: {
    sun: 0xffd09a, sunPower: 3.3, sunDir: [-0.55, 0.62, 0.5], skyLight: 0xa9b8e6, groundLight: 0x7a4a5c, hemi: 1.45,
    top: 0x2f5f86, mid: 0xe7a77c, low: 0xf6d3a0, disc: 0xfff0c8, cloud: 0xf3b89a,
    fog: 0xd9a58c, fogNear: 95, fogFar: 430,
    rim: 0xffd9a8, shade: 0x3d2f66, lift: 0x0b0418, gain: 0xfff6ea, exposure: 0.98,
    walls: [0xd8c4a0, 0xc9a98a, 0xb9bfae, 0xcf9f84, 0xe0d2b8], trims: [0xb3834a, 0x8f6a44], roofs: [0x3f7d78, 0x2f5f6e, 0x7a3e4a],
    windows: [0xf0964a, 0xf4b272, 0x3b4a6a, 0x35405e, 0x2b3350, 0x46587a, 0x35405e], floor: [0xb39a86, 0xa88f80, 0xbda690, 0x9d8a82], grout: 0x5d4a52,
    accents: [0x9c2f45, 0x2f7f86, 0xd99a3a],
  },
  fosa: {
    sun: 0xbfe6b4, sunPower: 2.3, sunDir: [0.4, 0.8, 0.35], skyLight: 0x6fb3a8, groundLight: 0x6a2f66, hemi: 1.7,
    top: 0x0f2733, mid: 0x2f6b62, low: 0x7fae7c, disc: 0xd5f5b8, cloud: 0x3f7f6e,
    fog: 0x3f7468, fogNear: 45, fogFar: 260,
    rim: 0xff7ac8, shade: 0x1c2a52, lift: 0x04100c, gain: 0xf0fff2, exposure: 1.12,
    walls: [0x5d5a5e, 0x7a4f40, 0x4b6163, 0x6b5a48, 0x55465e], trims: [0x8a5a38, 0x5f6a66], roofs: [0x3a3f4c, 0x6a3a30, 0x2f4a4c],
    windows: [0xff5fb0, 0x6affc8, 0xffb04d, 0x20262f, 0x20262f, 0x20262f], floor: [0x5b6a66, 0x4f5f60, 0x66706a, 0x5a5560], grout: 0x232a33,
    accents: [0xa83a78, 0x3a9c80, 0xb8713a],
  },
};

const rndFrom = (seed: number) => () => {
  seed = (seed * 16807 + 11) % 2147483647;
  return seed / 2147483647;
};
const pick = <T>(a: T[], r: () => number) => a[Math.floor(r() * a.length) % a.length];

function building(s: Sculpt, b: { x: number; z: number; w: number; d: number; h: number; seed: number }, m: Mood, detail: boolean) {
  const r = rndFrom(b.seed * 7919 + 13);
  const wall = pick(m.walls, r), trim = pick(m.trims, r), roof = pick(m.roofs, r), acc = pick(m.accents, r);
  const { x, z, w, d, h } = b;
  const base = Math.min(4.2, h * 0.2), fine = detail ? undefined : 0;
  s.box(w, base, d, trim, { at: [x, base / 2, z], k: fine ?? 0.3, shade: 0.8 });
  s.box(w - 0.7, h - base, d - 0.7, wall, { at: [x, base + (h - base) / 2, z], k: 0.35 });
  s.box(w + 0.1, 0.55, d + 0.1, trim, { at: [x, base + 0.1, z], k: 0.15 });
  s.box(w + 0.5, 0.9, d + 0.5, trim, { at: [x, h - 0.2, z], k: 0.25 });
  // Fachadas: pilares, ventanas y algún balcón.
  const floors = Math.max(2, Math.floor((h - base - 2) / (detail ? 4 : 7)));
  const fh = (h - base - 1.6) / floors;
  for (const [nx, nz, len, dep] of [[0, 1, w, d], [0, -1, w, d], [1, 0, d, w], [-1, 0, d, w]] as const) {
    const cols = Math.max(2, Math.round(len / (detail ? 3.9 : 6)));
    const cw = (len - 1.4) / cols, off = dep / 2 - 0.35;
    const yaw = Math.atan2(nx, nz);
    const at = (u: number, y: number, o: number): [number, number, number] => [x + nx * (off + o) + nz * u, y, z + nz * (off + o) - nx * u];
    if (detail) for (let c = 0; c <= cols; c++) s.box(0.55, h - base - 0.8, 0.5, wall, { at: at(-len / 2 + 0.7 + c * cw, base + (h - base) / 2, 0.12), rot: [0, yaw, 0], k: 0.12, shade: 1.08 });
    for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
      const win = pick(m.windows, r), lit = win > 0x500000 || (win & 0xff00) > 0xa000;
      const u = -len / 2 + 0.7 + (c + 0.5) * cw, y = base + 1 + (f + 0.5) * fh;
      s.box(cw * 0.52, fh * 0.6, 0.18, win, { at: at(u, y, 0.02), rot: [0, yaw, 0], k: 0, glow: lit ? 0.22 + r() * 0.3 : 0 });
      if (detail && r() < 0.28) s.box(cw * 0.75, 0.25, 0.8, trim, { at: at(u, y - fh * 0.36, 0.3), rot: [0, yaw, 0], k: 0.08 });
    }
    // Estandartes de tela.
    if (detail && r() < 0.5 && h > 16) {
      const u = (r() - 0.5) * len * 0.5;
      s.box(1.7, 7.5, 0.12, acc, { at: at(u, h - 6.5, 0.55), rot: [0.03, yaw, 0], k: 0.05, tx: 1 });
      s.box(1.1, 1.1, 0.14, trim, { at: at(u, h - 5.6, 0.62), rot: [0, yaw, Math.PI / 4], k: 0.05 });
    }
  }
  // Remate: escalonado, cúpula o chimeneas.
  const t = r(), k = Math.min(w, d);
  if (t < 0.4) {
    s.box(w * 0.7, 2.6, d * 0.7, wall, { at: [x, h + 1.3, z], k: 0.3 });
    s.box(w * 0.75, 0.5, d * 0.75, trim, { at: [x, h + 2.6, z], k: 0.15 });
    s.box(w * 0.42, 2.4, d * 0.42, roof, { at: [x, h + 4, z], tx: 0.4, tz: 0.4, k: 0.3 });
    s.cyl(0.08, 0.2, 4, trim, { at: [x, h + 7, z], n: 6 });
  } else if (t < 0.72) {
    s.cyl(k * 0.36, k * 0.38, 1.8, trim, { at: [x, h + 0.9, z], n: 14 });
    s.ball(k * 0.36, roof, { at: [x, h + 1.7, z], scale: [1, 0.85, 1] });
    s.cyl(0.35, 0.7, 1.6, trim, { at: [x, h + 1.7 + k * 0.32, z], n: 8 });
    s.ball(0.55, 0xffd98a, { at: [x, h + 3 + k * 0.32, z], glow: 0.8, detail: 1 });
  } else {
    s.box(w * 0.86, 1.4, d * 0.86, roof, { at: [x, h + 0.7, z], tx: 0.86, tz: 0.86, k: 0.2 });
    for (let i = 0; i < 3; i++) s.cyl(0.7, 0.85, 3 + r() * 3, trim, { at: [x + (r() - 0.5) * w * 0.55, h + 2.6, z + (r() - 0.5) * d * 0.55], n: 8 });
  }
}

function crate(s: Sculpt, b: Box, m: Mood) {
  const r = rndFrom(b.seed * 331 + 5), c = pick(m.accents, r), t = pick(m.trims, r);
  s.box(b.w - 0.3, b.h - 0.3, b.d - 0.3, c, { at: [b.x, b.h / 2, b.z], k: 0.2, shade: 0.72 });
  for (const y of [0.35, b.h - 0.35]) s.box(b.w, 0.7, b.d, t, { at: [b.x, y, b.z], k: 0.16 });
  for (const i of [-1, 1]) for (const j of [-1, 1]) s.box(0.7, b.h, 0.7, t, { at: [b.x + i * (b.w / 2 - 0.33), b.h / 2, b.z + j * (b.d / 2 - 0.33)], k: 0.14 });
  const n = Math.floor(Math.max(b.w, b.d) / 2.2);
  for (let i = 1; i < n; i++) {
    const u = (i / n - 0.5) * Math.max(b.w, b.d);
    if (b.d >= b.w) s.box(b.w - 0.05, b.h - 1.2, 0.35, c, { at: [b.x, b.h / 2, b.z + u], k: 0.08, shade: 0.85 });
    else s.box(0.35, b.h - 1.2, b.d - 0.05, c, { at: [b.x + u, b.h / 2, b.z], k: 0.08, shade: 0.85 });
  }
}
function lowWall(s: Sculpt, b: Box, m: Mood) {
  const r = rndFrom(b.seed * 97 + 3), c = pick(m.walls, r), t = pick(m.trims, r);
  s.box(b.w, b.h - 0.5, b.d, c, { at: [b.x, (b.h - 0.5) / 2, b.z], k: 0.22, tx: 0.94, tz: 0.94 });
  s.box(b.w + 0.3, 0.6, b.d + 0.3, t, { at: [b.x, b.h - 0.3, b.z], k: 0.15 });
  s.box(b.w + 0.3, 0.9, b.d + 0.3, t, { at: [b.x, 0.45, b.z], k: 0.2, shade: 0.85 });
  const long = b.w > b.d, L = Math.max(b.w, b.d), n = Math.max(1, Math.round(L / 5));
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * L, off = Math.min(b.w, b.d) / 2 + 0.02;
    for (const k of [-1, 1]) {
      s.box(1.5, 1.5, 0.16, i % 2 ? t : pick(m.accents, r), {
        at: long ? [b.x + u, b.h * 0.52, b.z + k * off] : [b.x + k * off, b.h * 0.52, b.z + u], rot: [0, long ? 0 : Math.PI / 2, Math.PI / 4], k: 0.06,
      });
    }
  }
}
function tank(s: Sculpt, b: Box, m: Mood) {
  const r = rndFrom(b.seed * 53 + 1), c = pick(m.roofs, r), t = pick(m.trims, r);
  s.box(b.w, b.h, b.d, c, { at: [b.x, b.h / 2, b.z], k: b.w * 0.2 });
  for (const y of [1, b.h * 0.5, b.h - 1]) s.box(b.w + 0.35, 0.55, b.d + 0.35, t, { at: [b.x, y, b.z], k: b.w * 0.2 });
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    s.box(0.7, b.h * 0.34, 0.14, m.windows[1], { at: [b.x + nx * (b.w / 2 + 0.02), b.h * 0.74, b.z + nz * (b.d / 2 + 0.02)], rot: [0, Math.atan2(nx, nz), 0], glow: 0.7, k: 0.05 });
  }
  s.ball(b.w * 0.36, c, { at: [b.x, b.h, b.z], scale: [1, 0.6, 1] });
  s.cyl(0.25, 0.4, 3, t, { at: [b.x, b.h + b.w * 0.2 + 1.2, b.z], n: 6 });
}

function buildGround(map: MapDef, m: Mood) {
  const r = rndFrom(4242);
  const pos: number[] = [], col: number[] = [], C = new THREE.Color();
  // Adoquinado irregular: cada losa con su tono, más claro en las calles principales.
  const W = map.halfX + 8, D = map.halfZ + 8;
  for (let z = -D; z < D; ) {
    const dz = 3.4 + r() * 1.8;
    for (let x = -W - r() * 4; x < W; ) {
      const dx = 3.8 + r() * 4;
      const cx = x + dx / 2, cz = z + dz / 2;
      const road = Math.abs(cz) < 11 || Math.abs(Math.abs(cx) - 48) < 7;
      C.set(pick(m.floor, r)).multiplyScalar((road ? 1.12 : 0.9) * (0.88 + r() * 0.24));
      const g = 0.09, y = 0.02 + r() * 0.03, x0 = x + g, x1 = x + dx - g, z0 = z + g, z1 = z + dz - g;
      pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
      for (let i = 0; i < 6; i++) col.push(C.r, C.g, C.b);
      x += dx;
    }
    z += dz;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
  return g;
}

function sky(m: Mood) {
  const c = (h: number) => ({ value: new THREE.Color(h) });
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: c(m.top), mid: c(m.mid), low: c(m.low), disc: c(m.disc), cloud: c(m.cloud), sun: { value: new THREE.Vector3(...m.sunDir).normalize() }, uTime: ambience.uTime },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: `varying vec3 vD; uniform vec3 top, mid, low, disc, cloud, sun; uniform float uTime;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*n(p); p=p*2.03+7.1; a*=0.5; } return s; }
      void main(){
        vec3 d = normalize(vD); float y = clamp(d.y, 0.0, 1.0);
        // El degradé se corta en bandas con borde de pincel.
        vec2 uv = vec2(atan(d.x, d.z) * 3.0, y * 9.0);
        float wob = (fbm(uv * vec2(1.6, 3.0)) - 0.5) * 0.14;
        float b = floor((y + wob) * 9.0) / 9.0 * 0.55 + (y + wob) * 0.45;
        vec3 c = mix(low, mid, smoothstep(0.0, 0.2, b)); c = mix(c, top, smoothstep(0.16, 0.7, b));
        float sd = dot(d, sun);
        c = mix(c, disc, smoothstep(0.75, 1.0, sd) * 0.45);
        c = mix(c, disc * 1.7, smoothstep(0.9955, 0.9968, sd + wob * 0.004));
        float q = fbm(vec2(uv.x * 0.8 + uTime * 0.006, y * 7.0) + fbm(uv * 1.3) * 0.9);
        float k = smoothstep(0.52, 0.57, q) * smoothstep(0.02, 0.12, y) * (1.0 - smoothstep(0.45, 0.8, y));
        float lit = smoothstep(0.5, 0.75, fbm(vec2(uv.x * 0.8, y * 7.0 + 0.35)));
        c = mix(c, mix(cloud * 0.72, mix(cloud, disc, 0.45), lit), k * 0.75);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 20), mat);
  mesh.frustumCulled = false;
  return mesh;
}

/** Colores relativos a quien mira: los tuyos siempre celestes, los otros siempre rojos. */
export const TEAM = { ally: 0x46c3d6, enemy: 0xe5533f, none: 0xe9dcc0 };

class BeaconView {
  readonly group = new THREE.Group();
  readonly y: number;
  private ring: THREE.ShaderMaterial;
  private lamp: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private beam: THREE.ShaderMaterial;
  private color = new THREE.Color(TEAM.none);
  private goal = new THREE.Color(TEAM.none);

  constructor(x: number, z: number, y: number, m: Mood) {
    this.y = y;
    this.group.position.set(x, y, z);
    this.ring = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      uniforms: { col: { value: this.color }, prog: { value: 0 }, pc: { value: new THREE.Color() }, uTime: ambience.uTime },
      vertexShader: 'varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec2 p; uniform vec3 col, pc; uniform float prog, uTime;
        float h(vec2 q){ return fract(sin(dot(floor(q), vec2(127.1,311.7)))*43758.5); }
        void main(){ float r = length(p), a = atan(p.x, p.y) / 6.28318 + 0.5;
          float edge = (h(vec2(a*70.0, 1.0)) - 0.5) * 0.35 + (h(vec2(a*23.0, 4.0)) - 0.5) * 0.3;
          float ring = smoothstep(0.75, 0.55, abs(r - 9.2 + edge * 0.6));
          float inner = smoothstep(0.3, 0.12, abs(r - 7.7 + edge * 0.4)) * step(0.35, fract(a * 24.0));
          float arc = step(a, prog);
          vec3 c = mix(col * 0.55, pc * 1.5, arc);
          float al = max(ring * mix(0.55, 0.95, arc), inner * 0.5) + (1.0 - smoothstep(0.0, 9.0, r)) * 0.12;
          if (r > ${BEACON_RADIUS.toFixed(1)}) al = 0.0;
          gl_FragColor = vec4(c, al); }`,
    });
    const plane = new THREE.PlaneGeometry(22, 22).rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(plane, this.ring);
    ring.position.y = 0.09; ring.renderOrder = 1;
    const s = new Sculpt();
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2, cx = Math.sin(a) * 9.6, cz = Math.cos(a) * 9.6;
      s.box(0.9, 1.5, 0.9, m.trims[0], { at: [cx, 0.75, cz], rot: [0, a, 0], tx: 0.7, tz: 0.7, k: 0.14 });
      s.ball(0.36, 0xfff0cc, { at: [cx, 1.7, cz], glow: 0.8, detail: 1 });
    }
    s.cyl(0.9, 1.5, 0.35, m.trims[0], { at: [0, 0.17, 0], n: 8 });
    this.lamp = new THREE.Mesh(new THREE.OctahedronGeometry(1.25), new THREE.MeshBasicMaterial({ color: TEAM.none, fog: false }));
    this.lamp.scale.y = 1.6;
    this.lamp.position.y = 13;
    this.beam = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { col: { value: this.color } },
      vertexShader: 'varying float v; void main(){ v = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying float v; uniform vec3 col; void main(){ gl_FragColor = vec4(col * (1.0 - v) * (1.0 - v) * 0.32, 1.0); }',
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.5, 60, 8, 1, true).translate(0, 43, 0), this.beam);
    this.group.add(ring, s.mesh(paintMaterial()), this.lamp, beam);
  }
  /** `owner` y `progress` ya relativos: positivo es del equipo que mira. */
  set(owner: number, progress: number) {
    this.goal.set(owner > 0 ? TEAM.ally : owner < 0 ? TEAM.enemy : TEAM.none);
    this.ring.uniforms.prog.value = Math.abs(progress);
    this.ring.uniforms.pc.value.set(progress >= 0 ? TEAM.ally : TEAM.enemy);
  }
  update(dt: number, t: number) {
    this.color.lerp(this.goal, Math.min(1, dt * 5));
    this.lamp.material.color.copy(this.color).multiplyScalar(1.9);
    this.lamp.rotation.y = t * 0.8;
    this.lamp.position.y = 13 + Math.sin(t * 1.4) * 0.4;
  }
}

export class WorldView {
  readonly scene = new THREE.Scene();
  readonly map: MapDef;
  readonly mood: Mood;
  readonly beacons: BeaconView[] = [];
  readonly pads: THREE.Group[] = [];
  readonly sun: THREE.DirectionalLight;
  private skyMesh: THREE.Mesh;
  private ships: THREE.Object3D[] = [];
  private sunDir: THREE.Vector3;

  constructor(id: MapId, stage: Stage, withBeacons: boolean) {
    const map = (this.map = MAPS[id]), m = (this.mood = MOODS[id]);
    this.sunDir = new THREE.Vector3(...m.sunDir).normalize();
    this.sun = applyMood(this.scene, m, stage, 62);
    this.skyMesh = sky(m);
    this.scene.add(this.skyMesh);

    const solid = paintMaterial({ scale: 0.085, rim: 0.28 });
    // Se separa la ciudad en sectores para que la cámara descarte lo que no ve.
    const parts = new Map<string, Sculpt>();
    const part = (x: number, z: number) => {
      const k = `${Math.floor(x / 70)},${Math.floor(z / 70)}`;
      let s = parts.get(k);
      if (!s) parts.set(k, (s = new Sculpt()));
      return s;
    };
    for (const b of map.boxes) {
      const s = part(b.x, b.z);
      if (b.kind === 'edificio') building(s, b, m, true);
      else if (b.kind === 'contenedor') crate(s, b, m);
      else if (b.kind === 'muro') lowWall(s, b, m);
      else if (b.kind === 'deposito') tank(s, b, m);
      else {
        s.box(b.w, b.h, b.d, m.walls[2], { at: [b.x, b.h / 2, b.z], k: 0.22, shade: 0.9 });
        s.box(b.w + 0.2, 0.45, b.d + 0.2, m.trims[0], { at: [b.x, b.h - 0.24, b.z], k: 0.16 });
        const r = rndFrom(b.seed);
        for (let x = -b.w / 2 + 0.8; x < b.w / 2 - 1; x += 3.4) for (let z = -b.d / 2 + 0.8; z < b.d / 2 - 1; z += 3.4) {
          const w = Math.min(3.2, b.w / 2 - 0.8 - x), d = Math.min(3.2, b.d / 2 - 0.8 - z);
          s.box(w, 0.1, d, pick(m.floor, r), { at: [b.x + x + w / 2, b.h + 0.01, b.z + z + d / 2], k: 0.03, shade: 0.95 + r() * 0.25 });
        }
      }
    }
    for (const r of map.ramps) {
      const alongX = r.dir < 2, len = alongX ? r.w : r.d, wid = alongX ? r.d : r.w;
      const yaw = [Math.PI / 2, -Math.PI / 2, 0, Math.PI][r.dir];
      const wedge = new THREE.BufferGeometry();
      const L = len / 2, W = wid / 2, h = r.h;
      const v = [[-W, 0, -L], [W, 0, -L], [W, 0, L], [-W, 0, L], [-W, h, L], [W, h, L]];
      const tri = [[0, 4, 5], [0, 5, 1], [0, 3, 4], [1, 5, 2], [3, 2, 5], [3, 5, 4]];
      wedge.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap((t) => t.flatMap((i) => v[i])), 3));
      wedge.computeVertexNormals();
      const s = part(r.x, r.z);
      s.add(wedge, m.floor[2], { at: [r.x, 0, r.z], rot: [0, yaw, 0] });
      const slope = Math.atan2(h, len), sl = Math.hypot(h, len), n = Math.round(len / 2);
      const dx = Math.sin(yaw), dz = Math.cos(yaw);
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const p: [number, number, number] = [r.x + dx * (u - 0.5) * len, u * h + 0.04, r.z + dz * (u - 0.5) * len];
        const q = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-slope, 0, 0))));
        s.box(wid - 0.5, 0.12, (sl / n) * 0.8, i % 2 ? m.floor[0] : m.trims[1], { at: p, rot: [q.x, q.y, q.z], k: 0.04 });
      }
    }
    this.perimeter(part, m);
    this.dressing(part, m);
    for (const s of parts.values()) if (!s.empty) {
      const mesh = s.mesh(solid);
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    }

    // Suelo.
    const grout = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: m.grout }));
    grout.position.y = -0.03;
    grout.receiveShadow = true;
    const slabs = new THREE.Mesh(buildGround(map, m), paintMaterial({ scale: 0.07, rim: 0, strokes: 0.9 }));
    slabs.receiveShadow = true;
    this.scene.add(grout, slabs);

    // Ciudad de fondo: barata y sin sombras.
    const far = new Sculpt(), r = rndFrom(99);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2 + r() * 0.06, e = 1 + r() * 0.75;
      const x = Math.sin(a) * (map.halfX + 42) * e, z = Math.cos(a) * (map.halfZ + 46) * e;
      building(far, { x, z, w: 18 + r() * 16, d: 18 + r() * 16, h: 26 + r() * 62 * e, seed: 500 + i }, m, false);
    }
    const farMesh = new THREE.Mesh(far.geometry(), paintMaterial({ scale: 0.04, rim: 0.2 }));
    this.scene.add(farMesh);

    if (withBeacons) for (const b of map.beacons) {
      const v = new BeaconView(b.x, b.z, groundAt(map, b.x, b.z, 8), m);
      this.beacons.push(v); this.scene.add(v.group);
    }
    for (const p of map.repairs) this.pads.push(this.repairPad(p.x, groundAt(map, p.x, p.z, 8), p.z, m));
    if (id === 'cenit') for (let i = 0; i < 2; i++) this.ships.push(this.airship(i, m));
  }

  private perimeter(part: (x: number, z: number) => Sculpt, m: Mood) {
    const { halfX: X, halfZ: Z } = this.map;
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 13), yaw = Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n, x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u, s = part(x, z);
        s.box(1.8, 7.5, L / n - 1.6, m.walls[(i + 1) % m.walls.length], { at: [x, 3.75, z], rot: [0, yaw, 0], k: 0.25, shade: 0.85 });
        s.box(2.2, 0.6, L / n - 1.6, m.trims[0], { at: [x, 7.4, z], rot: [0, yaw, 0], k: 0.15 });
        const v = i / n, px = x0 + (x1 - x0) * v, pz = z0 + (z1 - z0) * v;
        s.box(2.8, 9.5, 2.8, m.trims[1], { at: [px, 4.75, pz], k: 0.3, tx: 0.85, tz: 0.85 });
        s.ball(0.75, m.windows[0], { at: [px, 10.2, pz], glow: 0.9, detail: 1 });
      }
    };
    run(-X - 1.2, -Z - 1.2, X + 1.2, -Z - 1.2); run(X + 1.2, -Z - 1.2, X + 1.2, Z + 1.2);
    run(X + 1.2, Z + 1.2, -X - 1.2, Z + 1.2); run(-X - 1.2, Z + 1.2, -X - 1.2, -Z - 1.2);
  }
  /** Guirnaldas de faroles entre edificios vecinos: dan escala y vida sin estorbar. */
  private dressing(part: (x: number, z: number) => Sculpt, m: Mood) {
    const big = this.map.boxes.filter((b) => b.kind === 'edificio');
    const r = rndFrom(31);
    for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) {
      const a = big[i], b = big[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d > 62) continue;
      const cut = (q: Box) => Math.min(q.w / 2 / Math.max(1e-3, Math.abs(dx / d)), q.d / 2 / Math.max(1e-3, Math.abs(dz / d)));
      const t0 = cut(a) / d, t1 = 1 - cut(b) / d, y = Math.min(a.h, b.h) - 5, n = 9, sag = 2.6;
      if (t1 - t0 < 0.1) continue;
      let prev: THREE.Vector3 | null = null;
      for (let k = 0; k <= n; k++) {
        const u = k / n, p = new THREE.Vector3(a.x + dx * (t0 + (t1 - t0) * u), y - Math.sin(u * Math.PI) * sag, a.z + dz * (t0 + (t1 - t0) * u));
        const s = part(p.x, p.z);
        if (prev) {
          const mid = p.clone().add(prev).multiplyScalar(0.5), dir = p.clone().sub(prev), len = dir.length();
          const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
          s.add(new THREE.CylinderGeometry(0.06, 0.06, len, 4), 0x2a2433, { at: [mid.x, mid.y, mid.z], rot: [e.x, e.y, e.z] });
        }
        if (k && k < n) s.ball(0.42, pick(m.windows.slice(0, 3), r), { at: [p.x, p.y - 0.55, p.z], glow: 0.9, detail: 0 });
        prev = p;
      }
    }
  }
  private repairPad(x: number, y: number, z: number, m: Mood) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const s = new Sculpt();
    s.cyl(4.2, 4.5, 0.22, m.trims[1], { at: [0, 0.1, 0], n: 12 });
    s.ring(3.4, 0.14, 0x8dffb0, { at: [0, 0.25, 0], rot: [Math.PI / 2, 0, 0], n: 24, glow: 0.7 });
    const icon = new Sculpt();
    icon.box(0.75, 2.3, 0.5, 0x8dffb0, { glow: 0.9, k: 0.12 }).box(2.3, 0.75, 0.5, 0x8dffb0, { glow: 0.9, k: 0.12 });
    const im = new THREE.Mesh(icon.geometry(), paintMaterial());
    im.position.y = 3; im.name = 'icono';
    g.add(s.mesh(paintMaterial()), im);
    this.scene.add(g);
    return g;
  }
  private airship(i: number, m: Mood) {
    const s = new Sculpt();
    s.ball(5, m.accents[i], { scale: [1, 0.95, 2.7], detail: 2 });
    for (const z of [-7, 0, 7]) s.ring(z ? 4.2 : 5.05, 0.22, m.trims[0], { at: [0, 0, z], scale: [1, 0.95, 1], n: 18 });
    s.box(2.6, 2, 8, m.trims[1], { at: [0, -5.8, 0.5], k: 0.3 }).box(2.7, 0.7, 6, m.windows[0], { at: [0, -5.5, 0.5], glow: 0.6, k: 0.1 });
    for (const a of [0, 1, 2]) s.box(0.3, 4.5, 3.4, m.accents[2], { at: [Math.sin(a * 2.09) * 3.4, Math.cos(a * 2.09) * 3.4, -11], rot: [0, 0, -a * 2.09], k: 0.1, sz: -1 });
    const o = new THREE.Mesh(s.geometry(), paintMaterial({ scale: 0.06 }));
    o.userData = { a: i * 2.6 + 1, r: 135 + i * 50, h: 62 + i * 20 };
    this.scene.add(o);
    return o;
  }

  update(dt: number, t: number, focus: THREE.Vector3, camera: THREE.Camera) {
    ambience.uTime.value = t;
    this.skyMesh.position.copy(camera.position);
    // La luz sigue al jugador, a saltos del tamaño de un texel para que la sombra no tiemble.
    const step = (this.sun.shadow.camera.right * 2) / this.sun.shadow.mapSize.x * 8;
    const x = Math.round(focus.x / step) * step, z = Math.round(focus.z / step) * step;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 130);
    for (const b of this.beacons) b.update(dt, t);
    for (const p of this.pads) { const i = p.getObjectByName('icono')!; i.rotation.y = t * 1.2; i.position.y = 3 + Math.sin(t * 2) * 0.25; }
    for (const s of this.ships) {
      const u = s.userData as { a: number; r: number; h: number };
      u.a += dt * 0.012;
      s.position.set(Math.sin(u.a) * u.r, u.h, Math.cos(u.a) * u.r);
      s.rotation.y = u.a + Math.PI / 2;
    }
  }
  setPad(i: number, ready: boolean) { this.pads[i].getObjectByName('icono')!.visible = ready; }
  dispose() {
    this.scene.traverse((o) => {
      const q = o as THREE.Mesh;
      if (q.geometry) q.geometry.dispose();
      if (q.material) for (const mt of Array.isArray(q.material) ? q.material : [q.material]) mt.dispose();
    });
    this.sun.shadow.dispose();
  }
}

/** Luces, niebla y color de un ambiente. Lo usan las partidas y el hangar. */
export function applyMood(scene: THREE.Scene, m: Mood, stage: Stage, shadowSpan: number): THREE.DirectionalLight {
  scene.fog = new THREE.Fog(m.fog, m.fogNear, m.fogFar);
  scene.background = new THREE.Color(m.fog);
  scene.add(new THREE.HemisphereLight(m.skyLight, m.groundLight, m.hemi));
  const sun = new THREE.DirectionalLight(m.sun, m.sunPower);
  sun.position.set(...m.sunDir).multiplyScalar(130);
  sun.castShadow = true;
  const c = sun.shadow.camera;
  c.left = c.bottom = -shadowSpan; c.right = c.top = shadowSpan; c.near = 10; c.far = 260;
  sun.shadow.mapSize.setScalar(stage.shadowSize);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.12;
  scene.add(sun, sun.target);
  ambience.uRim.value.set(m.rim); ambience.uShade.value.set(m.shade);
  const g = stage.grade.uniforms;
  g.lift.value.set(m.lift); g.gain.value.set(m.gain); g.exposure.value = m.exposure;
  return sun;
}
