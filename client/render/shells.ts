/** Casquillos: latón caliente que salta del arma, rebota en el piso y se queda un momento. */
import * as THREE from 'three';
import { BRASS, Forge } from './forms.ts';
import { paintMaterial } from './paint.ts';

const MAX = 140, LIFE = 3.2;
interface Shell { on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; spin: number; hops: number; near: boolean; axis: THREE.Vector3; q: THREE.Quaternion }
const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), dq = new THREE.Quaternion();

export class Shells {
  readonly mesh: THREE.InstancedMesh;
  limit = MAX;
  /** Altura del piso en un punto, y aviso de cada rebote (para el sonido). */
  floor: (x: number, z: number, y: number) => number = () => 0;
  onBounce: ((x: number, y: number, z: number, first: boolean) => void) | null = null;
  private list: Shell[] = Array.from({ length: MAX }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, spin: 0, hops: 0, near: false, axis: new THREE.Vector3(1, 0, 0), q: new THREE.Quaternion() }));
  private next = 0;

  constructor() {
    const f = new Forge();
    f.lathe([[0, -0.24], [0.085, -0.24], [0.085, -0.2], [0.066, -0.19], [0.08, -0.16], [0.08, 0.12], [0.056, 0.17], [0.056, 0.25], [0, 0.22]], BRASS, { n: 7, k: 0.008 });
    const mat = paintMaterial({ scale: 1.2, rim: 0.9, strokes: 0.4, robot: true });
    // Recién salido brilla solo: así se lee aunque salte en la sombra.
    mat.emissive.set(0x5a2c08);
    this.mesh = new THREE.InstancedMesh(f.geometry(), mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false;
  }
  add(at: THREE.Vector3, vx: number, vy: number, vz: number, near: boolean) {
    const o = this.list[this.next];
    this.next = (this.next + 1) % this.limit;
    o.on = true; o.x = at.x; o.y = at.y; o.z = at.z; o.vx = vx; o.vy = vy; o.vz = vz; o.t = 0; o.hops = 0; o.near = near;
    o.spin = 14 + Math.random() * 16;
    o.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    o.q.setFromAxisAngle(o.axis, Math.random() * 6.28);
  }
  update(dt: number) {
    let n = 0;
    for (const o of this.list) {
      if (!o.on) continue;
      o.t += dt;
      if (o.t > LIFE) { o.on = false; continue; }
      if (o.spin > 0) {
        o.vy -= 30 * dt;
        o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
        const g = this.floor(o.x, o.z, o.y) + 0.12;
        if (o.y < g && o.vy < 0) {
          o.y = g;
          if (o.near && o.hops < 2) this.onBounce?.(o.x, o.y, o.z, o.hops === 0);
          o.hops++;
          o.vy *= -0.42; o.vx *= 0.6; o.vz *= 0.6; o.spin *= 0.62;
          o.axis.set(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5).normalize();
          // Termina acostado, como cae un cilindro.
          if (o.vy < 1.6) { o.spin = 0; o.q.setFromEuler(new THREE.Euler(Math.PI / 2, 0, Math.random() * 6.28)); }
        }
        o.q.premultiply(dq.setFromAxisAngle(o.axis, o.spin * dt));
      }
      const k = Math.min(1, (LIFE - o.t) * 3);
      this.mesh.setMatrixAt(n++, m.compose(p.set(o.x, o.y, o.z), o.q, s.setScalar(k)));
    }
    this.mesh.count = n; this.mesh.visible = n > 0;
    if (n) { this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, n * 16); this.mesh.instanceMatrix.needsUpdate = true; }
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
