/**
 * Fogonazos. Cada uno es un puñado de lenguas de fuego angulosas que salen de la boca del arma:
 * una larga hacia adelante y otras abiertas alrededor. La semilla decide largo, ancho y cuántas
 * hay, así que ningún tiro repite la forma. Todo el dibujo está en el shader y sale en una llamada.
 */
import * as THREE from 'three';
import { brushTexture } from './paint.ts';

const MAX = 48, TONGUES = 10;
export interface FlashFx {
  /** Metros de la lengua principal y segundos que dura. */
  size: number; life: number;
  core: number; mid: number; edge: number;
  /** Metros que se dibuja por delante del arma: desde atrás, si no, el arma lo tapa. */
  lift: number;
}
const c = new THREE.Color();

export class Flashes {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  /** Boca, dirección y los tres colores de cada fogonazo, en un solo bloque. */
  private data = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * 20), 20);
  private age = new Float32Array(MAX).fill(9);
  private life = new Float32Array(MAX).fill(1);
  private next = 0;
  private live = false;
  /** Opción "destellos": baja el brillo y el tamaño. */
  power = 1;

  constructor() {
    // Cada lengua es un rombo: raíz, dos costados y punta. La número 10 es el resplandor.
    const corner: number[] = [], idx: number[] = [];
    for (let i = 0; i <= TONGUES; i++) {
      corner.push(i, 0, 0, i, 0.27, 1, i, 1, 0, i, 0.27, -1);
      const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(corner, 3));
    this.data.setUsage(THREE.DynamicDrawUsage);
    for (const [i, n] of ['iAt', 'iDir', 'iCore', 'iMid', 'iEdge'].entries()) this.geo.setAttribute(n, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4));
    this.geo.instanceCount = MAX;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uBrush: { value: brushTexture() } },
      // iAt = boca y tamaño; iDir = dirección y semilla; iCore.w = edad de 0 a 1; iMid.w = cuánto se adelanta; iEdge.w = brillo.
      vertexShader: `attribute vec4 iAt, iDir, iCore, iMid, iEdge;
        varying vec2 q; varying vec3 vCore, vMid, vEdge; varying float vU, vHalo, vPow, vSeed, vGlow;
        float h(float n){ return fract(sin(n * 91.345 + iDir.w * 47.853) * 43758.5453); }
        void main(){ float u = iCore.w, n = position.x; q = position.yz; vCore = iCore.rgb; vMid = iMid.rgb; vEdge = iEdge.rgb; vU = u; vPow = iEdge.w; vSeed = iDir.w + n * 0.17;
          vHalo = step(${TONGUES - 0.5}, n);
          // Los golpes chicos no llevan resplandor: taparían al robot que los recibe.
          vGlow = smoothstep(1.4, 2.1, iAt.w);
          if (u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 D = normalize(iDir.xyz), X = normalize(abs(D.y) > 0.9 ? cross(D, vec3(1.0, 0.0, 0.0)) : cross(D, vec3(0.0, 1.0, 0.0))), Y = cross(D, X);
          // Golpe seco: llega al máximo en el primer cuadro y después se despega de la boca.
          float s = iAt.w * (u < 0.01 ? 0.86 : 1.0), gap = u * u * 0.3 - 0.1, thin = 1.0 - u * 0.45;
          vec3 mv;
          if (vHalo > 0.5) {
            vec3 o = (modelViewMatrix * vec4(iAt.xyz + D * s * 0.25, 1.0)).xyz;
            q = vec2(position.y < 0.1 ? -1.0 : position.y > 0.9 ? 1.0 : 0.0, position.z) * 1.42;
            mv = o + vec3(q * s * 0.95, 0.0);
          } else {
            float cone = n < 0.5 ? 0.0 : n < 4.5 ? 0.28 + h(n) * 0.4 : 0.85 + h(n) * 0.55;
            float a = (n * 2.39996) + h(n + 20.0) * 1.1 + iDir.w * 6.28;
            float len = n < 0.5 ? 1.0 + h(1.0) * 0.45 : n < 4.5 ? 0.5 + h(n + 3.0) * 0.5 : 0.34 + h(n + 3.0) * 0.5;
            len *= step(0.2, h(n + 9.0) + step(n, 0.5)) * s;
            vec3 dir = D * cos(cone) + (X * cos(a) + Y * sin(a)) * sin(cone);
            vec3 base = iAt.xyz + dir * len * gap, tip = iAt.xyz + dir * len * (1.0 + gap * 0.5);
            vec3 A = (modelViewMatrix * vec4(base, 1.0)).xyz, B = (modelViewMatrix * vec4(tip, 1.0)).xyz, side = cross(B - A, A);
            side = length(side) > 1e-4 ? normalize(side) : vec3(1.0, 0.0, 0.0);
            mv = mix(A, B, q.x) + side * q.y * len * (n < 0.5 ? 0.17 : 0.13 + h(n + 5.0) * 0.13) * thin;
          }
          mv *= max(0.35, 1.0 - iMid.w / length(mv));
          gl_Position = projectionMatrix * vec4(mv, 1.0); }`,
      fragmentShader: `uniform sampler2D uBrush; varying vec2 q; varying vec3 vCore, vMid, vEdge; varying float vU, vHalo, vPow, vSeed, vGlow;
        void main(){
          if (vHalo > 0.5) {
            // Resplandor en dos mesetas con borde de pincel, no un degradé redondo.
            float a = atan(q.y, q.x), r = length(q) + (texture2D(uBrush, vec2(a * 0.32 + vSeed, 0.3)).r - 0.5) * 0.55;
            float k = (step(r, 0.95) * 0.06 + step(r, 0.55) * 0.1) * (1.0 - vU) * vPow * vGlow;
            gl_FragColor = vec4(mix(vEdge, vMid, 0.3) * k * 1.3, 0.0); return;
          }
          float c = abs(q.y), t = q.x - 0.27 * c, d = min(t, 1.0 - c - t);
          float n = texture2D(uBrush, vec2(q.x * 0.35 + vSeed, q.y * 0.12 + vSeed * 3.1)).r - 0.5;
          // Se deshace por pinceladas, de la raíz a la punta: no quedan rombos sueltos flotando.
          d += n * 0.2 - vU * (0.1 + max(0.0, n + 0.12) * 1.1 + (1.0 - q.x) * 0.16);
          if (d < 0.015) discard;
          // Tres tintas planas: borde, cuerpo y corazón. El corazón se apaga primero.
          vec3 col = d < 0.09 + vU * 0.1 ? vEdge : d < 0.2 + vU * 0.45 ? vMid : vCore;
          gl_FragColor = vec4(col * vPow, 0.92); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false;
  }

  add(p: THREE.Vector3, d: THREE.Vector3, f: FlashFx, k = 1) {
    const i = this.next; this.next = (i + 1) % MAX;
    this.age[i] = 0; this.life[i] = f.life; this.live = true;
    const a = this.data.array, o = i * 20;
    p.toArray(a, o); a[o + 3] = f.size * k * (0.86 + Math.random() * 0.28) * (0.6 + 0.4 * this.power);
    d.toArray(a, o + 4); a[o + 7] = Math.random() * 10;
    c.set(f.core).multiplyScalar(2.6).toArray(a, o + 8); a[o + 11] = 0;
    c.set(f.mid).multiplyScalar(1.9).toArray(a, o + 12); a[o + 15] = f.lift;
    c.set(f.edge).multiplyScalar(1.15).toArray(a, o + 16); a[o + 19] = this.power;
  }
  update(dt: number) {
    if (!this.live) return;
    this.live = false;
    for (let i = 0; i < MAX; i++) {
      const u = this.age[i] / this.life[i];
      this.data.array[i * 20 + 11] = u >= 1 ? 1 : u;
      if (u < 1) { this.live = true; this.age[i] += dt; }
    }
    this.data.needsUpdate = true;
    this.mesh.visible = this.live;
  }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
