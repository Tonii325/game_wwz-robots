/**
 * Estelas de disparo. Cada una es una aguja que mira siempre a la cámara: cola deshilachada,
 * cuerpo fino y punta filosa. Vista de punta no se ve casi nada, así que ahí aparece un destello
 * de cuatro puntas. Nunca baja de un grosor mínimo en pantalla.
 * Todas salen en una sola llamada de dibujo y sobre memoria reservada una única vez.
 */
import * as THREE from 'three';
import type { TracerFx } from '../weaponFx.ts';

const MAX = 700, TAILS = 128;
const c = new THREE.Color();
interface Tail { on: boolean; sx: number; sy: number; sz: number; x: number; y: number; z: number; t: number; fx: TracerFx | null }

export class Tracers {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  /** Cola, cabeza y los dos colores de cada estela, en un solo bloque. */
  private data = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * 14), 14);
  private n = 0;
  private tails: Tail[] = Array.from({ length: TAILS }, () => ({ on: false, sx: 0, sy: 0, sz: 0, x: 0, y: 0, z: 0, t: 0, fx: null }));
  private nextTail = 0;

  constructor() {
    const q = new THREE.PlaneGeometry(2, 2);
    this.geo.index = q.index;
    this.geo.setAttribute('position', q.attributes.position);
    this.data.setUsage(THREE.DynamicDrawUsage);
    for (const [name, size, at] of [['iA', 4, 0], ['iB', 4, 4], ['iCore', 3, 8], ['iEdge', 3, 11]] as const) this.geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.data, size, at));
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      // iA = cola y medio grosor; iB = cabeza y grosor mínimo. Con medio grosor negativo es el destello de la punta.
      vertexShader: `attribute vec4 iA, iB; attribute vec3 iCore, iEdge;
        varying vec2 q; varying float vDisc, vS; varying vec3 vCore, vEdge;
        void main(){ q = position.xy; vS = fract(iA.x * 3.1 + iA.z * 1.7); vCore = iCore; vEdge = iEdge;
          vec3 a = (modelViewMatrix * vec4(iA.xyz, 1.0)).xyz, b = (modelViewMatrix * vec4(iB.xyz, 1.0)).xyz, d = b - a;
          vDisc = step(iA.w, 0.0);
          vec3 p = q.x < 0.0 && vDisc < 0.5 ? a : b;
          float w = max(abs(iA.w), -p.z * iB.w / projectionMatrix[1][1]);
          if (vDisc > 0.5) p.xy += q * w * smoothstep(0.93, 0.995, abs(dot(normalize(d), normalize(b))));
          else { vec3 s = cross(d, p); float l = length(s); s = l > 1e-4 ? s / l : vec3(0.0, 1.0, 0.0); p += s * q.y * w; }
          gl_Position = projectionMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec2 q; varying float vDisc, vS; varying vec3 vCore, vEdge;
        float h(float n){ return fract(sin(floor(n) * 91.7 + vS * 40.0) * 4358.5); }
        void main(){
          if (vDisc > 0.5) { float s = pow(abs(q.x), 0.55) + pow(abs(q.y), 0.55); if (s > 1.0) discard; gl_FragColor = vec4(s < 0.7 ? vCore : vEdge, 0.8); return; }
          float u = q.x * 0.5 + 0.5;
          // Perfil de aguja, con la cola comida por tramos como un trazo seco.
          float w = u < 0.9 ? 0.25 + 0.75 * u / 0.9 : (1.0 - u) / 0.1, r = abs(q.y) / max(w, 0.01);
          float cut = (h(u * 26.0 + sign(q.y) * 7.0) - 0.15) * (1.0 - smoothstep(0.1, 0.7, u));
          if (r > 1.0 - cut) discard;
          float al = smoothstep(0.0, 0.5, u);
          gl_FragColor = vec4((r < 0.5 * u + 0.1 ? vCore : vEdge) * al, al * 0.85); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }

  begin() { this.n = 0; }
  private put(ax: number, ay: number, az: number, bx: number, by: number, bz: number, half: number, f: TracerFx) {
    if (this.n >= MAX) return;
    const i = this.n++ * 14, d = this.data.array;
    d[i] = ax; d[i + 1] = ay; d[i + 2] = az; d[i + 3] = half;
    d[i + 4] = bx; d[i + 5] = by; d[i + 6] = bz; d[i + 7] = f.min * (half < 0 ? 3.2 : 1);
    c.set(f.core).multiplyScalar(f.bright).toArray(d, i + 8);
    c.set(f.edge).multiplyScalar(f.bright * 0.6).toArray(d, i + 11);
  }
  /** Un tiro en vuelo que salió de `s` y ahora está en `x, y, z`. La cola nunca pasa por detrás del cañón. */
  draw(sx: number, sy: number, sz: number, x: number, y: number, z: number, f: TracerFx, length = f.length, head = true) {
    const dx = x - sx, dy = y - sy, dz = z - sz, d = Math.hypot(dx, dy, dz);
    if (d < 0.05) return;
    const k = Math.min(1, length / d);
    this.put(x - dx * k, y - dy * k, z - dz * k, x, y, z, f.width, f);
    if (head) this.put(x - dx * k, y - dy * k, z - dz * k, x, y, z, -f.glint, f);
  }
  /** El tiro llegó: la cola termina de alcanzar el punto de impacto en vez de cortarse de golpe. */
  finish(sx: number, sy: number, sz: number, x: number, y: number, z: number, f: TracerFx) {
    const q = this.tails[this.nextTail];
    this.nextTail = (this.nextTail + 1) % TAILS;
    q.on = true; q.sx = sx; q.sy = sy; q.sz = sz; q.x = x; q.y = y; q.z = z; q.t = 0; q.fx = f;
  }
  update(dt: number) {
    for (const q of this.tails) {
      if (!q.on || !q.fx) continue;
      const left = 1 - q.t / 0.1;
      q.t += dt;
      if (left <= 0) { q.on = false; continue; }
      this.draw(q.sx, q.sy, q.sz, q.x, q.y, q.z, q.fx, q.fx.length * left, false);
    }
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) { this.data.clearUpdateRanges(); this.data.addUpdateRange(0, this.n * 14); this.data.needsUpdate = true; }
  }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
