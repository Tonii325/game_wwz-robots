/**
 * Marcas de impacto. Van pegadas a la pieza que recibió el tiro y se mueven con ella.
 * Todas salen en una llamada: la matriz de cada una se arma con la pieza ya ubicada en el cuadro.
 */
import * as THREE from 'three';
import { brushTexture } from './paint.ts';
import type { Contact } from './surface.ts';

const MAX = 240;
export const MARK = { chapa: 0, piedra: 1, quemado: 2, fundido: 3, rayo: 4 } as const;
/** De quién es la pieza: si el robot ya no está, su marca tampoco. */
export interface Owner { root: THREE.Object3D; gone: boolean; faded: boolean }
interface Mark { on: boolean; owner: Owner | null; piece: THREE.Object3D | null; local: THREE.Matrix4; t: number; life: number; kind: number; seed: number }
const m = new THREE.Matrix4(), z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), r = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();

export class Marks {
  readonly mesh: THREE.InstancedMesh;
  limit = MAX;
  private list: Mark[] = Array.from({ length: MAX }, () => ({ on: false, owner: null, piece: null, local: new THREE.Matrix4(), t: 0, life: 1, kind: 0, seed: 0 }));
  private info: THREE.InstancedBufferAttribute;
  private next = 0;

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iInfo', this.info);
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uBrush: { value: brushTexture() } },
      // iInfo = tipo, semilla, segundos de vida y cuánto le falta para borrarse (1 a 0).
      vertexShader: `attribute vec4 iInfo; varying vec2 q; varying vec4 vI; varying float vFar;
        void main(){ q = position.xy * 2.0; vI = iInfo; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vFar = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uBrush; varying vec2 q; varying vec4 vI; varying float vFar;
        float h(float n){ return fract(sin(n * 91.7 + vI.y * 13.1) * 4358.5); }
        void main(){
          float r = length(q), a = atan(q.y, q.x) / 6.28318 + 0.5, n = texture2D(uBrush, q * 0.11 + vI.y).r - 0.5;
          // Contorno facetado: nueve lados desparejos en lugar de un círculo.
          float f = a * 9.0, i = floor(f), k = fract(f), e = mix(h(i), h(mod(i + 1.0, 9.0)), k);
          float hole = 0.15 + e * 0.2, lip = hole + 0.07 + 0.13 * mix(h(i + 20.0), h(mod(i + 1.0, 9.0) + 20.0), k), lit = dot(normalize(q + 1e-4), vec2(-0.5, 0.86));
          vec4 c = vec4(0.0);
          if (vI.x < 0.5) {
            // Chapa: agujero violeta oscuro, labio de metal levantado y raspones.
            float rasp = step(0.8, h(i + 40.0)) * step(abs(k - 0.5), 0.17 * (1.0 - r)) * step(r, 0.95);
            if (r < hole) c = vec4(vec3(0.035, 0.022, 0.06), 0.96);
            else if (r < lip) c = vec4(mix(vec3(0.16, 0.12, 0.2), vec3(1.05, 0.93, 0.76), smoothstep(-0.25, 0.35, lit + n)), 0.95);
            else if (rasp > 0.5) c = vec4(vec3(0.85, 0.78, 0.68), 0.75);
            else if (r < lip + 0.2 + n * 0.5) c = vec4(vec3(0.07, 0.05, 0.1), 0.42);
            // Recién hecho, el fondo está al rojo; el labio apenas se tiñe.
            float hot = exp(-vI.z * 2.6);
            if (r < hole) c.rgb = mix(c.rgb, mix(vec3(0.7, 0.06, 0.02), vec3(2.2, 0.75, 0.15), smoothstep(0.45, 1.0, hot + n * 0.4)), smoothstep(0.06, 0.4, hot));
            else if (r < lip) c.rgb += vec3(0.55, 0.12, 0.02) * hot;
          } else if (vI.x > 3.5) {
            // Descarga: ramas quebradas que salen del centro. Nacen encendidas y quedan de hollín.
            float s = a * 7.0 + (texture2D(uBrush, vec2(r * 0.42 + vI.y, vI.y)).r - 0.5) * 1.5, j = mod(floor(s), 7.0), len = 0.45 + h(j + 9.0) * 0.55;
            float t = a * 17.0 + (texture2D(uBrush, vec2(r * 0.6 - vI.y, vI.y * 2.0)).r - 0.5) * 2.4;
            float ray = step(abs(fract(s) - 0.5) * r, 0.055 * (1.0 - r / len)), twig = step(abs(fract(t) - 0.5) * r, 0.035 * (1.0 - r)) * step(0.3, r) * step(0.45, h(mod(floor(t), 17.0) + 30.0));
            if (r > 0.13 + n * 0.16 && ray + twig < 0.5) discard;
            float hot = exp(-vI.z * 3.2);
            c = vec4(mix(vec3(0.03, 0.022, 0.055), vec3(0.45, 1.9, 2.7), smoothstep(0.1, 0.7, hot + n * 0.3)), 0.85);
          } else if (vI.x > 2.5) {
            // Metal fundido: un hueco que brilla y chorrea hacia abajo mientras se enfría del borde al centro.
            float R = 0.2 + e * 0.17 + n * 0.1, flow = 1.0 - exp(-vI.z * 1.5), drip = 0.0;
            for (int d = 0; d < 3; d++) {
              float g = float(d), x = (h(g + 50.0) - 0.5) * 0.44 + n * 0.05, L = R * 0.7 + flow * (0.15 + 0.4 * h(g + 60.0)), w = 0.045 + 0.03 * h(g + 70.0);
              w *= 0.7 + 0.6 * smoothstep(0.55, 1.0, -q.y / L);
              if (q.y < 0.0 && -q.y < L && abs(q.x - x) < w) drip = 1.0;
            }
            float T = exp(-vI.z * 0.52) * 1.15 + n * 0.45 - (drip > 0.5 && r > R ? 0.1 + flow * 0.12 : r / R * 0.22);
            vec3 cold = mix(vec3(0.045, 0.03, 0.06), vec3(0.3, 0.25, 0.3), smoothstep(0.0, 0.35, lit * 0.3 + n));
            vec3 glow = T > 0.82 ? vec3(2.9, 2.35, 1.35) : T > 0.52 ? vec3(2.5, 0.95, 0.14) : T > 0.24 ? vec3(1.35, 0.17, 0.03) : T > 0.12 ? vec3(0.4, 0.035, 0.02) : cold;
            if (r < R || drip > 0.5) c = vec4(glow, 0.97);
            // Alrededor, el color que toma el acero recalentado: paja y después violeta.
            else if (r < R + 0.13 + n * 0.3) c = vec4(vec3(0.42, 0.2, 0.07) * (0.5 + T), 0.6);
            else if (r < R + 0.27 + n * 0.5) c = vec4(vec3(0.1, 0.05, 0.2), 0.5);
          } else if (vI.x > 1.5) {
            // Quemadura: hollín espeso al medio y lenguetazos hacia afuera, con brasas que se apagan.
            float s = a * 23.0, j = floor(s), ray = mix(h(j), h(mod(j + 1.0, 23.0)), fract(s));
            float B = 0.36 + ray * 0.5 + n * 0.5;
            if (r > B || r > 1.0) discard;
            float deep = step(r, B * 0.62 + n * 0.25);
            c = vec4(mix(vec3(0.075, 0.05, 0.075), vec3(0.022, 0.014, 0.03), deep), mix(0.55, 0.86, deep));
            float ember = (1.0 - smoothstep(0.2, 1.8, vI.z)) * step(0.17 + vI.z * 0.08, n) * deep;
            c.rgb += mix(vec3(0.9, 0.1, 0.02), vec3(2.2, 0.7, 0.12), smoothstep(0.24, 0.4, n)) * ember;
          } else {
            // Piedra: cráter con el fondo en sombra. Sin blancos: no recibe luz y en la sombra parecería encendido.
            float R = 0.34 + e * 0.5 + n * 0.45;
            if (r < hole * 0.9) c = vec4(vec3(0.05, 0.035, 0.06), 0.9);
            else if (r < R) c = vec4(mix(vec3(0.09, 0.065, 0.1), vec3(0.34, 0.27, 0.23), smoothstep(-0.1, 0.5, -lit + n * 1.6)), 0.72);
          }
          // Se borra por pinceladas, no por transparencia.
          if (c.a == 0.0 || n + 0.5 > 0.2 + vI.w * 1.2) discard;
          c.a *= 1.0 - smoothstep(70.0, 110.0, vFar); gl_FragColor = vec4(c.rgb * c.a, c.a); }`,
    }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.count = 0;
  }
  add(c: Contact, owner: Owner | null, kind: number, size: number, life: number) {
    const o = this.list[this.next];
    this.next = (this.next + 1) % this.limit;
    o.on = true; o.owner = owner; o.piece = c.piece; o.t = 0; o.life = life * (0.85 + Math.random() * 0.3); o.kind = kind; o.seed = Math.random() * 8;
    q.setFromUnitVectors(z, c.ln).multiply(r.setFromAxisAngle(z, c.piece || kind === MARK.fundido ? 0 : Math.random() * 6.28));
    // Las armas llevan escala: se compensa para que la marca mida siempre lo mismo.
    const k = c.piece ? 1 / c.piece.matrixWorld.getMaxScaleOnAxis() : 1;
    o.local.compose(p.copy(c.lp).addScaledVector(c.ln, 0.025 * k), q, s.setScalar(size * k * (0.8 + Math.random() * 0.45)));
  }
  update(dt: number) { for (const o of this.list) if (o.on && ((o.t += dt) > o.life || o.owner?.gone)) { o.on = false; o.owner = o.piece = null; } }
  /** Se llama con las piezas ya ubicadas, justo antes de dibujar. */
  sync() {
    let n = 0;
    for (const o of this.list) {
      if (!o.on || (o.owner && (!o.owner.root.visible || o.owner.faded))) continue;
      this.mesh.setMatrixAt(n, o.piece ? m.multiplyMatrices(o.piece.matrixWorld, o.local) : o.local);
      this.info.setXYZW(n++, o.kind, o.seed, o.t, Math.min(1, (o.life - o.t) / 1.6));
    }
    this.mesh.count = n;
    // Con `visible` en false three no volvería a mirarla en este cuadro, pero una cuenta de cero no dibuja nada.
    if (!n) return;
    for (const a of [this.mesh.instanceMatrix, this.info]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
