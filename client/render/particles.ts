/** Partículas pintadas: un atlas dibujado por código y un solo lote que se reutiliza. */
import * as THREE from 'three';
import { brushTexture } from './paint.ts';

/* ---------------- Atlas dibujado a mano (8x4) ---------------- */
export const CELL = { puff: 0, burst: 4, glow: 6, ring: 7, flame: 8, spark: 10, dust: 11, bolt: 12, cross: 13, flake: 14, disc: 15, strand: 16, shard: 19, needle: 21, dab: 22, ribbon: 24 } as const;
let atlasTex: THREE.CanvasTexture | null = null;
function atlas(): THREE.CanvasTexture {
  if (atlasTex) return atlasTex;
  const S = 256, c = document.createElement('canvas');
  c.width = S * 8; c.height = S * 4;
  const g = c.getContext('2d')!;
  let seed = 77;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cell = (i: number, fn: () => void) => {
    g.save(); g.beginPath();
    g.rect((i % 8) * S, Math.floor(i / 8) * S, S, S); g.clip();
    g.translate((i % 8) * S + S / 2, Math.floor(i / 8) * S + S / 2);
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
  /** Pincelada seca: un trazo anguloso con las cerdas marcadas en la punta. */
  const stroke = (x: number, y: number, a: number, len: number, wid: number, t: number) => {
    g.save(); g.translate(x, y); g.rotate(a);
    const n = 5;
    for (let b = 0; b < n; b++) {
      const k = Math.round(Math.min(255, Math.max(70, t + (rnd() - 0.5) * 34))), y0 = (b / n - 0.5) * wid, e0 = rnd() * len * 0.16, e1 = rnd() * len * 0.3;
      g.fillStyle = `rgb(${k},${k - 2},${k - 1})`;
      g.beginPath(); g.moveTo(-len / 2 + e0, y0); g.lineTo(len / 2 - e1, y0 + wid * 0.05); g.lineTo(len / 2 - e1 - len * 0.1, y0 + wid / n + 1.5); g.lineTo(-len / 2 + e0 + len * 0.06, y0 + wid / n + 1.5); g.fill();
    }
    g.restore();
  };
  // Hilo de humo: trazos encadenados que se retuercen, claros del lado de la luz.
  for (let i = 0; i < 3; i++) cell(CELL.strand + i, () => {
    const ph = rnd() * 6;
    for (const [dx, t, w] of [[13, 105, 50], [0, 165, 42], [-13, 232, 20]]) for (let k = 0; k < 6; k++) {
      const u = k / 5, y = 92 - u * 184, x = Math.sin(u * 4.2 + ph) * 34 * (0.35 + u) + dx;
      stroke(x, y, -Math.PI / 2 + Math.cos(u * 4.2 + ph) * 0.65, 58, w * (1 - Math.abs(u - 0.45) * 1.1), t);
    }
  });
  // Esquirlas de chapa: un plano con luz y otro en sombra.
  for (let i = 0; i < 2; i++) cell(CELL.shard + i, () => {
    const p = i ? [[-95, 20], [-20, -70], [85, -35], [30, 30], [-30, 62]] : [[-70, -60], [20, -88], [60, 10], [8, 92], [-34, 20]];
    g.fillStyle = 'rgb(120,116,128)'; g.beginPath(); for (const [x, y] of p) g.lineTo(x, y); g.fill();
    g.fillStyle = 'white'; g.beginPath(); g.moveTo(p[0][0], p[0][1]); g.lineTo(p[1][0], p[1][1]); g.lineTo(p[2][0], p[2][1]); g.lineTo(5, -8); g.fill();
  });
  // Chispa: aguja facetada, sin una sola curva.
  cell(CELL.needle, () => {
    g.fillStyle = 'rgb(165,165,165)'; g.beginPath(); g.moveTo(0, -124); g.lineTo(17, -52); g.lineTo(0, 122); g.lineTo(-17, -52); g.fill();
    g.fillStyle = 'white'; g.beginPath(); g.moveTo(0, -124); g.lineTo(8, -56); g.lineTo(0, 46); g.lineTo(-8, -56); g.fill();
  });
  // Polvo: abanico de pinceladas que salen del punto de impacto hacia arriba.
  for (let i = 0; i < 2; i++) cell(CELL.dab + i, () => {
    for (let k = 0; k < 13; k++) {
      const a = -Math.PI / 2 + (k / 12 - 0.5) * 2.3 + (rnd() - 0.5) * 0.2, d = 30 + rnd() * 42;
      stroke(Math.cos(a) * d, 66 + Math.sin(a) * d * 1.35, a, 62 + rnd() * 38, 24 + rnd() * 14, 130 + k * 7 + rnd() * 30);
    }
  });
  // Cinta: cerdas a lo largo, con el mismo tono de punta a punta. Así dos tramos encimados no muestran la unión.
  for (let i = 0; i < 2; i++) cell(CELL.ribbon + i, () => {
    for (let k = 0; k < 15; k++) {
      const u = k / 14, x = -60 + u * 120, edge = Math.abs(u - 0.5) * 2, a = 122 - edge * 46 * rnd(), b = 122 - edge * 46 * rnd();
      const q = Math.round(u < 0.3 ? 246 - rnd() * 14 : u < 0.68 ? 196 + rnd() * 20 : 128 + rnd() * 24), w = 6 + rnd() * 3;
      g.fillStyle = `rgb(${q},${q - 3},${q - 1})`;
      g.beginPath(); g.moveTo(x, -a - 4); g.lineTo(x + w, -a + 26); g.lineTo(x + w, b - 30); g.lineTo(x, b + 4); g.lineTo(x - w, b - 20); g.lineTo(x - w, -a + 34); g.fill();
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (atlasTex = t);
}

export interface PartInit {
  cell: number; life: number; size: number; grow?: number; vx?: number; vy?: number; vz?: number;
  drag?: number; gravity?: number; color: number; end?: number; bright?: number; add?: number; spin?: number; stretch?: number; alpha?: number;
  /** Con `melt` no se transparenta: se deshace en pinceladas. */
  melt?: boolean;
  /** Con `step`, la animación avanza a 12 cuadros por segundo. */
  step?: boolean;
}
interface Part extends Required<PartInit> { x: number; y: number; z: number; age: number; rot: number }

const cA = new THREE.Color(), cB = new THREE.Color();

export class Particles {
  readonly mesh: THREE.Mesh;
  private list: Part[] = [];
  /** Partículas apagadas, listas para volver a usarse. */
  private free: Part[] = [];
  /** Posición y tamaño, color, varios y dirección, uno al lado del otro: sube a la placa en un solo envío. */
  private data: THREE.InstancedInterleavedBuffer;
  private geo = new THREE.InstancedBufferGeometry();
  limit = 1600;
  constructor() {
    const N = 1600, q = new THREE.PlaneGeometry(1, 1);
    this.geo.index = q.index;
    this.geo.setAttribute('position', q.attributes.position);
    this.geo.setAttribute('uv', q.attributes.uv);
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(N * 16), 16);
    this.data.setUsage(THREE.DynamicDrawUsage);
    for (const [i, n] of ['iPos', 'iCol', 'iMisc', 'iDir'].entries()) this.geo.setAttribute(n, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { map: { value: atlas() }, uBrush: { value: brushTexture() } },
      vertexShader: `attribute vec4 iPos, iCol, iMisc; attribute vec4 iDir; varying vec2 vUv, vQ; varying vec4 vC; varying float vAdd, vMelt;
        void main(){ float flip = 1.0; vC = iCol; vAdd = iMisc.z; vMelt = iDir.w; vQ = uv * 0.35 + fract(iPos.w * 7.3 + iMisc.x);
          vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
          vec2 p = position.xy * iPos.w; float a = iMisc.x;
          if (iMisc.w > 0.0) { vec3 d = (modelViewMatrix * vec4(iDir.xyz, 0.0)).xyz; flip = d.x < 0.0 ? -1.0 : 1.0; // La luz siempre queda arriba.
            float side = 1.0;
            // El humo que se ve de punta se acorta y se deshace antes: si no, parece un montón de palitos y tapa al enemigo.
            if (iDir.w > 0.0) { vec3 r = normalize(mv.xyz); d -= r * dot(d, r); side = min(1.0, length(d) / max(length(iDir.xyz), 1e-4)); vMelt += (1.0 - side) * 0.55; p.x *= 0.45 + 0.55 * side; }
            a = atan(-d.x, d.y); p.y *= 1.0 + iMisc.w * side; }
          p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p; mv.xy += p; mv.z += iPos.w * 0.25;
          gl_Position = projectionMatrix * mv;
          float f = iMisc.y; vUv = (vec2(mod(f, 8.0), 3.0 - floor(f / 8.0)) + vec2((uv.x - 0.5) * flip + 0.5, uv.y)) / vec2(8.0, 4.0); }`,
      fragmentShader: `uniform sampler2D map, uBrush; varying vec2 vUv, vQ; varying vec4 vC; varying float vAdd, vMelt;
        void main(){ vec4 t = texture2D(map, vUv); float a = t.a * vC.a; if (a < 0.01) discard;
          if (vMelt > 0.0 && texture2D(uBrush, vQ).r < 0.28 + vMelt * 0.5) discard;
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
    p.bright = o.bright ?? 1; p.add = o.add ?? 0; p.spin = o.spin ?? 0; p.stretch = o.stretch ?? 0; p.alpha = o.alpha ?? 1; p.step = o.step ?? false; p.melt = o.melt ?? false;
    this.list.push(p);
  }
  clear() { this.free.push(...this.list); this.list.length = 0; }
  update(dt: number) {
    let n = 0;
    const l = this.list, A = this.data.array;
    for (const p of l) {
      p.age += dt;
      if (p.age >= p.life) { this.free.push(p); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.gravity * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (p.gravity && p.y < 0.1) { p.y = 0.1; p.vy *= -0.3; }
      const age = p.step ? Math.floor(p.age * 12) / 12 : p.age, u = age / p.life;
      const i = n * 16;
      l[n++] = p;
      A[i] = p.x; A[i + 1] = p.y; A[i + 2] = p.z;
      A[i + 3] = p.size + p.grow * (1 - (1 - u) * (1 - u));
      cA.set(p.color).lerp(cB.set(p.end), u).multiplyScalar(p.bright);
      // El humo pintado no se desvanece: se achica y desaparece de golpe al final.
      const al = p.melt ? p.alpha : p.alpha * (p.step ? (u > 0.72 ? 1 - (u - 0.72) / 0.28 : 1) : 1 - u * u);
      A[i + 4] = cA.r; A[i + 5] = cA.g; A[i + 6] = cA.b; A[i + 7] = al;
      A[i + 8] = p.step ? Math.floor(p.rot * 3) / 3 : p.rot; A[i + 9] = p.cell; A[i + 10] = p.add; A[i + 11] = p.stretch;
      A[i + 12] = p.vx; A[i + 13] = p.vy; A[i + 14] = p.vz; A[i + 15] = p.melt ? Math.max(0.001, u * 1.15 - 0.15) : 0;
    }
    l.length = n;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) { this.data.clearUpdateRanges(); this.data.addUpdateRange(0, n * 16); this.data.needsUpdate = true; }
  }
}
