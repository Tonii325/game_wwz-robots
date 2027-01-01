/** Proyectiles con cuerpo: el cohete, la bala de cañón y la bomba del mortero. Una llamada por tipo que esté en el aire. */
import * as THREE from 'three';
import { BRASS, COPPER, DARK, Forge, IRON, STEEL } from './forms.ts';
import { paintMaterial } from './paint.ts';
import type { PaintMaterial } from './paint.ts';

export type BodyId = 'cohete' | 'bala' | 'bomba';
/** Metros del centro a la cola, para pegarle el chorro. La bomba da vueltas: el suyo sale del centro. */
export const TAIL: Record<BodyId, number> = { cohete: 0.8, bala: 0.5, bomba: 0.3 };
const MAX = 64, FWD: [number, number, number] = [Math.PI / 2, 0, 0];
const SHAPES: Record<BodyId, (s: Forge) => void> = {
  // Ojiva roja, cintura de bronce y cuatro aletas barridas hacia atrás.
  cohete(s) {
    s.lathe([[0, -0.72], [0.15, -0.72], [0.2, -0.6], [0.2, 0.3], [0, 0.3]], STEEL, { rot: FWD, n: 8, k: 0.02 });
    s.lathe([[0.1, 0], [0.24, 0], [0.24, 0.14], [0.1, 0.14]], BRASS, { at: [0, 0, 0.22], rot: FWD, n: 8, k: 0.02 });
    s.lathe([[0, 0], [0.22, 0], [0.19, 0.24], [0.1, 0.46], [0, 0.56]], 0xe0482a, { at: [0, 0, 0.34], rot: FWD, n: 8, k: 0.02 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      s.box(0.05, 0.36, 0.42, 0xe0482a, { at: [Math.sin(a) * 0.3, Math.cos(a) * 0.3, -0.52], rot: [0, 0, -a], k: 0.02, tz: 0.55 });
    }
    s.cyl(0.13, 0.17, 0.16, DARK, { at: [0, 0, -0.78], rot: FWD, n: 8 }).cyl(0.11, 0.11, 0.04, 0xffe2a0, { at: [0, 0, -0.86], rot: FWD, n: 8, glow: 2 });
  },
  // Bala maciza de bronce; la cola sale al rojo.
  bala(s) {
    s.lathe([[0, -0.55], [0.26, -0.55], [0.3, -0.4], [0.3, 0.1], [0.22, 0.42], [0.09, 0.66], [0, 0.7]], COPPER, { rot: FWD, n: 9, k: 0.03 });
    s.lathe([[0.2, 0], [0.34, 0], [0.34, 0.12], [0.2, 0.12]], BRASS, { at: [0, 0, -0.1], rot: FWD, n: 9, k: 0.02 });
    s.cyl(0.25, 0.27, 0.12, 0xff8a2c, { at: [0, 0, -0.58], rot: FWD, n: 9, glow: 2 });
  },
  // Bomba de hierro panzona, con mecha y dos flejes.
  bomba(s) {
    s.ball(0.5, IRON, { detail: 1, scale: [1, 1, 1.12] });
    for (const z of [-0.18, 0.18]) s.ring(0.5, 0.05, BRASS, { at: [0, 0, z], n: 12 });
    s.cyl(0.16, 0.2, 0.2, BRASS, { at: [0, 0, -0.58], rot: FWD, n: 8 }).ball(0.13, 0xffc060, { at: [0, 0, -0.74], glow: 2.4, detail: 1 });
  },
};
const m = new THREE.Matrix4(), q = new THREE.Quaternion(), r = new THREE.Quaternion(), d = new THREE.Vector3(), s = new THREE.Vector3(), p = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0);

export class Bodies {
  readonly group = new THREE.Group();
  private mat: PaintMaterial = paintMaterial({ scale: 0.7, rim: 0.9, strokes: 0.5, robot: true });
  private kinds = new Map<BodyId, THREE.InstancedMesh>();
  constructor() {
    for (const k of Object.keys(SHAPES) as BodyId[]) {
      const f = new Forge();
      SHAPES[k](f);
      const mesh = new THREE.InstancedMesh(f.geometry(), this.mat, MAX);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
      this.kinds.set(k, mesh); this.group.add(mesh);
    }
  }
  begin() { for (const k of this.kinds.values()) k.count = 0; }
  /** `spin`: radianes de giro. El cohete y la bala giran sobre su eje; la bomba da vueltas de punta a punta. */
  put(k: BodyId, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, spin: number) {
    const b = this.kinds.get(k)!;
    if (b.count >= MAX) return;
    q.setFromUnitVectors(Z, d.set(vx, vy, vz).normalize()).multiply(r.setFromAxisAngle(k === 'bomba' ? X : Z, spin));
    b.setMatrixAt(b.count++, m.compose(p.set(x, y, z), q, s.setScalar(size)));
  }
  end() {
    for (const b of this.kinds.values()) {
      b.visible = b.count > 0;
      if (b.visible) { b.instanceMatrix.clearUpdateRanges(); b.instanceMatrix.addUpdateRange(0, b.count * 16); b.instanceMatrix.needsUpdate = true; }
    }
  }
  dispose() { for (const b of this.kinds.values()) { b.geometry.dispose(); b.dispose(); } this.mat.dispose(); }
}
