/**
 * Estelas de disparo. Cada una es una cinta que mira siempre a la cámara y nunca baja de un
 * grosor mínimo en pantalla, más una cabeza brillante que crece sólo cuando se la ve de punta.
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
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private core: THREE.InstancedBufferAttribute;
  private edge: THREE.InstancedBufferAttribute;
  private n = 0;
  private tails: Tail[] = Array.from({ length: TAILS }, () => ({ on: false, sx: 0, sy: 0, sz: 0, x: 0, y: 0, z: 0, t: 0, fx: null }));
  private nextTail = 0;

  constructor() {
    const q = new THREE.PlaneGeometry(2, 2);
    this.geo.index = q.index;
    this.geo.setAttribute('position', q.attributes.position);
    const mk = (name: string, size: number) => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * size), size);
      at.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, at);
      return at;
    };
    this.a = mk('iA', 4); this.b = mk('iB', 4); this.core = mk('iCore', 3); this.edge = mk('iEdge', 3);
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      // iA = cola y medio grosor; iB = cabeza y grosor mínimo. Con medio grosor negativo es el brillo de la cabeza.
      vertexShader: `attribute vec4 iA, iB; attribute vec3 iCore, iEdge;
        varying vec2 q; varying float vDisc; varying vec3 vCore, vEdge;
        void main(){ q = position.xy; vCore = iCore; vEdge = iEdge;
          vec3 a = (modelViewMatrix * vec4(iA.xyz, 1.0)).xyz, b = (modelViewMatrix * vec4(iB.xyz, 1.0)).xyz, d = b - a;
          vDisc = step(iA.w, 0.0);
          vec3 p = q.x < 0.0 && vDisc < 0.5 ? a : b;
          float w = max(abs(iA.w), -p.z * iB.w / projectionMatrix[1][1]);
          if (vDisc > 0.5) p.xy += q * w * mix(0.55, 1.5, smoothstep(0.95, 0.998, abs(dot(normalize(d), normalize(b)))));
          else { vec3 s = cross(d, p); float l = length(s); s = l > 1e-4 ? s / l : vec3(0.0, 1.0, 0.0); p += s * q.y * w; }
          gl_Position = projectionMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec2 q; varying float vDisc; varying vec3 vCore, vEdge;
        void main(){ float r = vDisc > 0.5 ? length(q) : abs(q.y), u = q.x * 0.5 + 0.5;
          float k = 1.0 - smoothstep(0.55, 1.0, r), hot = 1.0 - smoothstep(0.2, 0.6, r);
          float along = vDisc > 0.5 ? 1.0 : u * (0.35 + 0.65 * u);
          float al = k * along * (vDisc > 0.5 ? 1.0 : smoothstep(1.0, 0.94, u)); if (al < 0.01) discard;
          gl_FragColor = vec4(mix(vEdge, vCore, hot * along) * al, al * 0.75); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }

  begin() { this.n = 0; }
  private put(ax: number, ay: number, az: number, bx: number, by: number, bz: number, half: number, f: TracerFx) {
    if (this.n >= MAX) return;
    const i = this.n++;
    this.a.setXYZW(i, ax, ay, az, half); this.b.setXYZW(i, bx, by, bz, f.min * (half < 0 ? 1.7 : 1));
    c.set(f.core).multiplyScalar(f.bright); this.core.setXYZ(i, c.r, c.g, c.b);
    c.set(f.edge).multiplyScalar(f.bright * 0.6); this.edge.setXYZ(i, c.r, c.g, c.b);
  }
  /** Un tiro en vuelo que salió de `s` y ahora está en `x, y, z`. La cola nunca pasa por detrás del cañón. */
  draw(sx: number, sy: number, sz: number, x: number, y: number, z: number, f: TracerFx, length = f.length, head = true) {
    const dx = x - sx, dy = y - sy, dz = z - sz, d = Math.hypot(dx, dy, dz);
    if (d < 0.05) return;
    const k = Math.min(1, length / d);
    this.put(x - dx * k, y - dy * k, z - dz * k, x, y, z, f.width, f);
    if (head) this.put(x - dx * k, y - dy * k, z - dz * k, x, y, z, -f.head, f);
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
    for (const at of [this.a, this.b, this.core, this.edge]) { at.clearUpdateRanges(); at.addUpdateRange(0, this.n * at.itemSize); at.needsUpdate = true; }
  }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
