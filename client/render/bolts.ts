/**
 * Electricidad: haces, arcos quebrados y estrellas de carga. Son cintas que miran a la cámara, con el
 * corazón casi blanco y el borde comido a pinceladas. Todo sale en una sola llamada de dibujo.
 * Lo que se pide con `put` dura un cuadro; lo que se pide con `add` queda y se deshace solo.
 */
import * as THREE from 'three';
import { brushTexture } from './paint.ts';

const MAX = 260, STRIDE = 20, SEG = 18, LIVE = 96;
/** `haz` es recto y se deshebra; `arco` va quebrado y cambia de forma; `estrella` es un destello parado en `a`. */
export const BOLT = { haz: 0, arco: 1, estrella: 2 } as const;
export interface BoltFx {
  /** Medio grosor en metros, y mínimo como fracción de media pantalla: de lejos no se pierde. */
  width: number; min: number;
  core: number; edge: number; bright: number;
}
interface Live { on: boolean; kind: number; ax: number; ay: number; az: number; bx: number; by: number; bz: number; sway: number; t: number; life: number; fx: BoltFx | null; k: number; seed: number }
const c = new THREE.Color();

export class Bolts {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  private data = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * STRIDE), STRIDE);
  private n = 0;
  private time = 0;
  private live: Live[] = Array.from({ length: LIVE }, () => ({ on: false, kind: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, sway: 0, t: 0, life: 1, fx: null, k: 1, seed: 0 }));
  private next = 0;

  constructor() {
    const P: number[] = [], I: number[] = [];
    for (let i = 0; i <= SEG; i++) {
      P.push(i / SEG, -1, 0, i / SEG, 1, 0);
      if (i < SEG) { const o = i * 2; I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    this.geo.setIndex(I);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    this.data.setUsage(THREE.DynamicDrawUsage);
    for (const [i, n] of ['iA', 'iB', 'iCore', 'iEdge', 'iMisc'].entries()) this.geo.setAttribute(n, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4));
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uBrush: { value: brushTexture() } },
      // iA = comienzo y medio grosor; iB = final y grosor mínimo; iCore.w = tipo; iEdge.w = semilla; iMisc = edad de 0 a 1, cuánto se quiebra.
      vertexShader: `attribute vec4 iA, iB, iCore, iEdge, iMisc;
        varying vec2 q; varying float vKind, vU, vS, vLen; varying vec3 vCore, vEdge;
        float h(float n){ return fract(sin(n * 91.345 + iEdge.w * 47.853) * 43758.5453) - 0.5; }
        float vTame = 1.0;
        vec3 at(float t, vec3 X, vec3 Y){
          // Dos quiebres: uno largo que tuerce el recorrido y otro corto que lo astilla. Las puntas quedan fijas.
          float i = floor(t * ${SEG}.0 + 0.5), l = t * 4.0, j = floor(l), f = fract(l), pin = min(1.0, min(t, 1.0 - t) * 5.0);
          vec2 o = mix(vec2(h(j + 30.0), h(j + 50.0)), vec2(h(j + 31.0), h(j + 51.0)), f) * 1.5 + vec2(h(i), h(i + 70.0)) * 0.75;
          return mix(iA.xyz, iB.xyz, t) + (X * o.x + Y * o.y) * iMisc.y * vTame * pin; }
        void main(){ vKind = iCore.w; vU = iMisc.x; vS = iEdge.w; vCore = iCore.rgb; vEdge = iEdge.rgb; q = position.xy; vLen = length(iB.xyz - iA.xyz);
          if (vKind > 1.5) { q.x = q.x * 2.0 - 1.0; vec3 o = (modelViewMatrix * vec4(iA.xyz, 1.0)).xyz; o *= 1.0 - min(0.3, iMisc.y / length(o)); o.xy += q * max(iA.w, -o.z * iB.w / projectionMatrix[1][1]); gl_Position = projectionMatrix * vec4(o, 1.0); return; }
          vec3 D = normalize(iB.xyz - iA.xyz + vec3(1e-5)), X = normalize(abs(D.y) > 0.9 ? cross(D, vec3(1.0, 0.0, 0.0)) : cross(D, vec3(0.0, 1.0, 0.0))), Y = cross(D, X);
          // De punta se quiebra menos: si no, un rayo que se aleja parece un ovillo.
          vec3 dv = normalize((modelViewMatrix * vec4(D, 0.0)).xyz), ev = normalize((modelViewMatrix * vec4(iB.xyz, 1.0)).xyz); vTame = 0.35 + 0.65 * length(cross(dv, ev));
          float e = 1.0 / ${SEG}.0;
          vec3 p = (modelViewMatrix * vec4(at(q.x, X, Y), 1.0)).xyz;
          vec3 a = (modelViewMatrix * vec4(at(max(0.0, q.x - e), X, Y), 1.0)).xyz, b = (modelViewMatrix * vec4(at(min(1.0, q.x + e), X, Y), 1.0)).xyz;
          vec3 s = cross(b - a, p); float l = length(s); s = l > 1e-5 ? s / l : vec3(0.0, 1.0, 0.0);
          float w = max(iA.w, -p.z * iB.w / projectionMatrix[1][1]);
          // El arco se afina en las puntas; el haz, sólo en la que llega.
          w *= vKind > 0.5 ? 0.3 + 0.7 * min(1.0, min(q.x, 1.0 - q.x) * 5.0) : 1.0 - smoothstep(0.9, 1.0, q.x) * 0.45;
          p += s * q.y * w; gl_Position = projectionMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform sampler2D uBrush; varying vec2 q; varying float vKind, vU, vS, vLen; varying vec3 vCore, vEdge;
        void main(){
          float r = abs(q.y);
          if (vKind > 1.5) {
            // Estrella de ocho puntas, cuatro largas y cuatro cortas, que gira con la semilla.
            float a = vS * 6.28; vec2 p = mat2(cos(a), sin(a), -sin(a), cos(a)) * q, d = vec2(p.x + p.y, p.x - p.y) * 1.15;
            float s = min(pow(abs(p.x), 0.5) + pow(abs(p.y), 0.5), pow(abs(d.x), 0.5) + pow(abs(d.y), 0.5));
            if (s > 1.0) discard;
            gl_FragColor = vec4(s < 0.74 ? vCore : vEdge, 0.9); return;
          }
          // Las cerdas corren a lo largo: el borde es irregular y el haz se deshebra en vez de transparentarse.
          float x = q.x * vLen, n = texture2D(uBrush, vec2(x * 0.045 + vS, q.y * 0.16 + vS * 3.1)).r - 0.5, m = texture2D(uBrush, vec2(x * 0.19 - vS, vS * 1.7)).r - 0.5;
          if (vKind > 0.5) {
            if (r > 1.0 - vU * 0.5 || m + 0.5 < vU * 0.85 - 0.1) discard;
            gl_FragColor = vec4(r < 0.5 - vU * 0.4 ? vCore : vEdge, 0.88); return;
          }
          float lim = 0.72 + m * 0.75 + n * 0.4 - vU * 0.3;
          if (r > lim || n + 0.5 < vU * 1.05 - 0.12) discard;
          vec3 col = r < 0.5 + n * 0.24 - vU * 0.62 ? vCore : r < lim - 0.16 ? mix(vEdge, vCore, 0.22 * (1.0 - vU)) : vEdge * 0.62;
          gl_FragColor = vec4(col, 0.92); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
  }

  /** Por un cuadro. `k` escala grosor y `u` es cuánto se deshizo. Con la misma semilla, el arco cambia de forma 20 veces por segundo. */
  put(kind: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, f: BoltFx, sway = 0, k = 1, u = 0, seed = 0) {
    if (this.n >= MAX) return;
    const i = this.n++ * STRIDE, d = this.data.array;
    d[i] = ax; d[i + 1] = ay; d[i + 2] = az; d[i + 3] = f.width * k;
    d[i + 4] = bx; d[i + 5] = by; d[i + 6] = bz; d[i + 7] = f.min * Math.min(1, k);
    c.set(f.core).multiplyScalar(f.bright).toArray(d, i + 8); d[i + 11] = kind;
    c.set(f.edge).multiplyScalar(f.bright * 0.62).toArray(d, i + 12);
    d[i + 15] = kind === BOLT.haz ? seed : (seed + Math.floor(this.time * 20 + seed * 7) * 0.377) % 10;
    d[i + 16] = u; d[i + 17] = sway;
  }
  /** Queda `life` segundos y se deshace. */
  add(kind: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, f: BoltFx, life: number, sway = 0, k = 1) {
    const o = this.live[this.next]; this.next = (this.next + 1) % LIVE;
    o.on = true; o.kind = kind; o.ax = ax; o.ay = ay; o.az = az; o.bx = bx; o.by = by; o.bz = bz; o.fx = f; o.life = life; o.sway = sway; o.k = k; o.t = 0; o.seed = Math.random() * 9;
  }
  update(dt: number) {
    this.time = (this.time + dt) % 1000;
    for (const o of this.live) {
      if (!o.on || !o.fx) continue;
      const u = o.t / o.life;
      if (u >= 1) { o.on = false; continue; }
      this.put(o.kind, o.ax, o.ay, o.az, o.bx, o.by, o.bz, o.fx, o.sway * (1 + u * 0.8), o.k * (1 - u * 0.35), u, o.seed);
      o.t += dt;
    }
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n) { this.data.clearUpdateRanges(); this.data.addUpdateRange(0, this.n * STRIDE); this.data.needsUpdate = true; }
    this.n = 0;
  }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
