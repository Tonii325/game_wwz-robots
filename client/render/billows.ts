/**
 * Lenguas de fuego y humo. Son volúmenes facetados, no manchas: cada una apunta hacia donde sale, nace casi blanca, se
 * enfría a naranja y a rojo, y termina como humo que se deshace a pinceladas.
 * No usan transparencia, así que taparse unas a otras no le cuesta a la placa. Una sola llamada.
 */
import * as THREE from 'three';
import { brushTexture } from './paint.ts';

const MAX = 300, STRIDE = 24;
/** Los cuatro colores de una explosión, del corazón al humo. */
export interface FireFx { core: number; mid: number; edge: number; smoke: number }
export interface Puff {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  /** Metros al abrirse y metros que sigue creciendo. */
  size: number; grow: number; life: number;
  /** Qué parte de su vida es fuego, de 0 (sólo humo) a 1. */
  fire: number;
  drag: number; rise: number; colors: FireFx;
}
interface Live extends Puff { age: number; seed: number; dx: number; dy: number; dz: number; point: number }
const c = new THREE.Color();

export class Billows {
  readonly mesh: THREE.Mesh;
  limit = MAX;
  private list: Live[] = [];
  private free: Live[] = [];
  private geo = new THREE.InstancedBufferGeometry();
  private data = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * STRIDE), STRIDE);

  constructor() {
    this.geo.setAttribute('position', new THREE.IcosahedronGeometry(1, 2).attributes.position);
    this.data.setUsage(THREE.DynamicDrawUsage);
    for (const [i, n] of ['iAt', 'iCore', 'iMid', 'iEdge', 'iSmoke', 'iDir'].entries()) this.geo.setAttribute(n, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4));
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      uniforms: { uBrush: { value: brushTexture() } },
      // iAt = centro y tamaño; iCore.w = semilla; iMid.w = edad de 0 a 1; iEdge.w = cuánto dura el fuego; iDir = hacia dónde se afina y cuánto.
      vertexShader: `attribute vec4 iAt, iCore, iMid, iEdge, iSmoke, iDir;
        varying vec3 vO, vV, vCore, vMid, vEdge, vSmoke; varying float vU, vFire, vS;
        void main(){ float s = iCore.w; vU = iMid.w; vFire = iEdge.w; vS = s; vCore = iCore.rgb; vMid = iMid.rgb; vEdge = iEdge.rgb; vSmoke = iSmoke.rgb;
          // Se abolla distinto según la semilla, y los bultos se mueven mientras arde.
          vec3 p = position, w = p * 3.4 + s * vec3(19.0, 31.0, 11.0);
          float d = sin(w.x + vU * 2.5) * sin(w.y - vU * 3.0) * sin(w.z) + 0.55 * sin(w.x * 2.1 + w.z) * sin(w.y * 1.9 - vU * 4.0);
          p *= 1.0 + d * 0.5;
          // Hacia adelante se afina en punta, como una llama.
          float t = max(0.0, dot(p, iDir.xyz));
          p = mix(p, iDir.xyz * dot(p, iDir.xyz), min(0.85, t * 0.62 * iDir.w)) + iDir.xyz * t * t * 0.95 * iDir.w;
          vO = p + s * 3.0;
          vec4 mv = modelViewMatrix * vec4(iAt.xyz + p * iAt.w, 1.0); vV = mv.xyz;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uBrush; varying vec3 vO, vV, vCore, vMid, vEdge, vSmoke; varying float vU, vFire, vS;
        void main(){
          vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
          float face = max(0.0, dot(n, -normalize(vV))), b = texture2D(uBrush, vec2(vO.x + vO.z * 0.6, vO.y - vO.z * 0.35) * 0.19).r - 0.5;
          // Se come desde los bordes y a pinceladas.
          float gone = smoothstep(vFire * 0.62, 1.0, vU);
          if (b + 0.5 + face * 0.3 < 0.24 + sqrt(gone) * 0.66) discard;
          vec3 up = normalize((viewMatrix * vec4(-0.45, 0.8, 0.4, 0.0)).xyz);
          float light = dot(n, up) * 0.5 + 0.5 + b * 0.7;
          vec3 col = light > 0.74 ? vSmoke * 1.5 + vec3(0.06, 0.04, 0.02) : light > 0.4 ? vSmoke : vSmoke * 0.58;
          // El calor baja con el tiempo; el centro tarda más que el contorno, y eso le dibuja el borde.
          float heat = vFire > 0.0 ? 1.18 - vU / vFire * 1.25 + b * 0.75 + (face - 0.55) * 0.55 : -1.0;
          col = heat > 0.72 ? vCore : heat > 0.34 ? vMid : heat > 0.04 ? vEdge : col;
          gl_FragColor = vec4(col, 1.0); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  add(p: Puff) {
    if (this.list.length >= this.limit) this.free.push(this.list.shift()!);
    const o = Object.assign(this.free.pop() ?? ({} as Live), p), s = Math.hypot(p.vx, p.vy, p.vz) || 1;
    o.age = 0; o.seed = Math.random(); o.dx = p.vx / s; o.dy = p.vy / s; o.dz = p.vz / s; o.point = Math.min(1, s / 12);
    this.list.push(o);
  }
  update(dt: number) {
    const l = this.list, A = this.data.array;
    let n = 0;
    for (const p of l) {
      const u = p.age / p.life;
      if (u >= 1) { this.free.push(p); continue; }
      const k = Math.exp(-p.drag * dt), i = n * STRIDE;
      l[n++] = p;
      p.vx *= k; p.vy = p.vy * k + p.rise * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.3) p.y = 0.3;
      // Se abre de golpe y después crece despacio.
      A[i] = p.x; A[i + 1] = p.y; A[i + 2] = p.z; A[i + 3] = p.size * (1 - 0.72 * Math.exp(-p.age * 22)) + p.grow * (1 - (1 - u) * (1 - u));
      c.set(p.colors.core).multiplyScalar(2.5).toArray(A, i + 4); A[i + 7] = p.seed;
      c.set(p.colors.mid).multiplyScalar(1.7).toArray(A, i + 8); A[i + 11] = u;
      c.set(p.colors.edge).multiplyScalar(1.05).toArray(A, i + 12); A[i + 15] = p.fire;
      c.set(p.colors.smoke).toArray(A, i + 16);
      A[i + 20] = p.dx; A[i + 21] = p.dy; A[i + 22] = p.dz; A[i + 23] = p.point * (1 - u * 0.6);
      p.age += dt;
    }
    l.length = n;
    this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (n) { this.data.clearUpdateRanges(); this.data.addUpdateRange(0, n * STRIDE); this.data.needsUpdate = true; }
  }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
