/**
 * El look "pintado a mano" vive acá:
 *  - geometría biselada con el filo más claro, como la línea de luz que pinta un ilustrador;
 *  - un material toon con pinceladas pegadas al objeto, que además tuercen la normal
 *    para que el borde entre luz y sombra parezca hecho con pincel.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ---------------- Textura de pinceladas (se repite sin costuras) ---------------- */
let brush: THREE.CanvasTexture | null = null;
export function brushTexture(): THREE.CanvasTexture {
  if (brush) return brush;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * S, y = rnd() * S, len = 26 + rnd() * 78, wid = 5 + rnd() * 17;
    const a = -0.5 + (rnd() - 0.5) * 1.5 + (rnd() < 0.2 ? 1.4 : 0);
    const col = [0, 1, 2].map(() => Math.round(128 + (rnd() - 0.5) * 180));
    const bristles = 6;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (x + ox < -90 || x + ox > S + 90 || y + oy < -90 || y + oy > S + 90) continue;
      g.save();
      g.translate(x + ox, y + oy);
      g.rotate(a);
      for (let b = 0; b < bristles; b++) {
        const t = (b + 0.5) / bristles - 0.5;
        const j = Math.sin(i * 12.9 + b * 78.2) * 0.5 + 0.5;
        g.globalAlpha = 0.2 + 0.3 * j;
        g.fillStyle = `rgb(${col.map((v) => Math.max(0, Math.min(255, v + (j - 0.5) * 30))).join(',')})`;
        g.fillRect(-len / 2 + j * 8, t * wid, len * (0.75 + 0.25 * j), (wid / bristles) * 1.25);
      }
      g.restore();
    }
  }
  brush = new THREE.CanvasTexture(c);
  brush.wrapS = brush.wrapT = THREE.RepeatWrapping;
  brush.anisotropy = 4;
  return brush;
}

function rampTexture(): THREE.DataTexture {
  // Tres tonos con transiciones cortas: sombra, medio tono y luz.
  const n = 64, d = new Uint8Array(n * 4);
  const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    const v = 0.02 + 0.5 * ss(0.44, 0.56, x) + 0.48 * ss(0.7, 0.86, x);
    d.fill(Math.round(v * 255), i * 4, i * 4 + 4);
  }
  const t = new THREE.DataTexture(d, n, 1);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
let ramp: THREE.DataTexture | null = null;

export interface PaintUniforms {
  uFlash: { value: number };
  uGhost: { value: number };
  uTint: { value: THREE.Color };
  uGlow: { value: number };
  uTeam: { value: THREE.Color };
  /** Hacia dónde empuja el viento a las telas, en el espacio del torso. */
  uWind: { value: THREE.Vector3 };
  /** Último fogonazo: boca en el mundo y fuerza, y su color. Ilumina el robot sin gastar una luz. */
  uMuzzle: { value: THREE.Vector4 };
  uMuzzleColor: { value: THREE.Color };
  /** Caño al rojo, de 0 a 1. Sólo lo muestran las piezas marcadas con `heatable`. */
  uHeat: { value: number };
  /** Hombro izquierdo y cuánto empuja el retroceso a cada brazo. Sólo en materiales con `arms`. */
  uHand: { value: THREE.Vector3 }; uArmL: { value: THREE.Vector3 }; uArmR: { value: THREE.Vector3 };
}
/** Luz de contorno del ambiente. La cambia cada mapa y la comparten todos los materiales. */
export const ambience = {
  uRim: { value: new THREE.Color(0x9fd8ff) },
  uShade: { value: new THREE.Color(0x3a2a5c) },
  uTime: { value: 0 },
};

/**
 * Marca una pieza como caño que se calienta. Usa el canal de las telas en negativo: así el caño
 * comparte material con el robot y no obliga a la placa a cambiar de estado por cada arma.
 */
export function heatable(g: THREE.BufferGeometry) {
  const a = g.attributes.aFx;
  for (let i = 0; i < a.count; i++) a.setY(i, -1);
  return g;
}

export type PaintMaterial = THREE.MeshToonMaterial & { paint: PaintUniforms };

export function paintMaterial(o: { scale?: number; world?: boolean; rim?: number; strokes?: number; robot?: boolean; arms?: boolean; share?: PaintUniforms } = {}): PaintMaterial {
  ramp ??= rampTexture();
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp }) as PaintMaterial;
  m.paint = {
    uFlash: { value: 0 }, uGhost: { value: 0 }, uTint: { value: new THREE.Color(0, 0, 0) }, uGlow: { value: 1 },
    uTeam: { value: new THREE.Color(1, 1, 1) }, uWind: { value: new THREE.Vector3() },
    uMuzzle: { value: new THREE.Vector4() }, uMuzzleColor: { value: new THREE.Color() }, uHeat: { value: 0 },
    uHand: { value: new THREE.Vector3() }, uArmL: { value: new THREE.Vector3() }, uArmR: { value: new THREE.Vector3() },
    // Las piezas con material aparte siguen los mismos estados que el resto del robot.
    ...o.share,
  };
  // Los robots además tienen metal, telas al viento y piezas con el color del equipo.
  if (o.robot) m.defines = { ...m.defines, ROBOT: '', ...(o.arms && { ARMS: '' }) };
  const scale = (o.scale ?? 0.16).toFixed(3), rim = (o.rim ?? 0.5).toFixed(3), strokes = (o.strokes ?? 1).toFixed(3);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, m.paint, ambience, { uBrush: { value: brushTexture() } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aGlow;
        #ifdef ROBOT
        attribute vec3 aFx; varying vec2 vFx; varying float vHeat; uniform vec3 uWind; uniform float uTime, uHeat;
        #endif
        #ifdef ARMS
        uniform vec3 uHand, uArmL, uArmR;
        #endif
        varying float vGlow; varying vec3 vPP; varying vec3 vPN; varying float vWY;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = aGlow; vPP = position; vPN = normal;
        vWY = (modelMatrix * vec4(position, 1.0)).y;
        #ifdef ROBOT
        vFx = aFx.xz; vHeat = aFx.y < -0.5 ? uHeat : 0.0;
        float gust = 0.55 + length(uWind);
        transformed += max(aFx.y, 0.0) * (uWind + gust * vec3(sin(uTime * 1.9 + position.y * 1.4 + position.z) * 0.07, sin(uTime * 2.3 + position.x * 1.3) * 0.04, sin(uTime * 2.7 + position.y * 1.7 + position.x) * 0.11));
        #endif
        #ifdef ARMS
        transformed += uArmL * (1.0 - smoothstep(0.5, 1.9, distance(position, uHand))) + uArmR * (1.0 - smoothstep(0.5, 1.9, distance(position, vec3(-uHand.x, uHand.yz))));
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uBrush; uniform float uFlash; uniform float uGhost; uniform vec3 uTint; uniform float uGlow;
        uniform vec3 uRim; uniform vec3 uShade; uniform float uTime;
        varying float vGlow; varying vec3 vPP; varying vec3 vPN; varying float vWY;
        vec3 gBrush;
        #ifdef ROBOT
        varying vec2 vFx; varying float vHeat; uniform vec3 uTeam; uniform vec4 uMuzzle; uniform vec3 uMuzzleColor;
        #endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        #ifdef ROBOT
        diffuseColor.rgb *= mix(vec3(1.0), uTeam, vFx.y);
        #endif
        vec3 bw = pow(abs(vPN), vec3(4.0)); bw /= bw.x + bw.y + bw.z + 1e-4;
        vec3 bp = vPP * ${scale};
        gBrush = texture2D(uBrush, bp.zy).rgb * bw.x + texture2D(uBrush, bp.xz).rgb * bw.y + texture2D(uBrush, bp.xy).rgb * bw.z;
        float tone = (gBrush.r - 0.5) * ${strokes};
        // Pincelada clara tira a cálido, pincelada oscura tira a violeta.
        diffuseColor.rgb *= 1.0 + tone * 0.75;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(uShade * 2.2, vec3(1.12, 1.03, 0.9), step(0.0, tone)), min(1.0, abs(tone) * 1.3));
        // Oscurecido pintado cerca del piso.
        diffuseColor.rgb *= mix(vec3(0.62, 0.58, 0.72), vec3(1.0), smoothstep(-0.2, 3.2, vWY));
        if (uGhost > 0.01) {
          float dz = fract(sin(dot(floor(gl_FragCoord.xy * 0.5), vec2(12.9898, 78.233))) * 43758.5453);
          if (dz < uGhost) discard;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + (gBrush.gbr - 0.5) * vec3(0.55, 0.55, 0.3) * ${strokes});`)
      .replace('#include <opaque_fragment>', `
        float fr = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        #ifdef ROBOT
        // Metal pintado: cielo claro arriba, una línea oscura en el horizonte y reflejo tibio del piso.
        vec3 vd = normalize(vViewPosition);
        float ry = reflect(-vd, normal).y;
        float lum = dot(outgoingLight, vec3(0.333)) / (dot(diffuseColor.rgb, vec3(0.333)) + 0.03);
        float lit = clamp(lum * 0.75, 0.3, 1.25);
        float env = 0.34 + 1.15 * smoothstep(0.12, 0.3, ry) - 0.55 * smoothstep(0.62, 0.8, ry) + 0.42 * (1.0 - smoothstep(-0.75, -0.3, ry));
        outgoingLight = mix(outgoingLight, diffuseColor.rgb * env * lit * mix(vec3(1.0), uRim * 1.25, 0.35), min(0.85, vFx.x * 0.85));
        // Toque de luz de esmalte, como el blanco que se pone al final.
        float hit = smoothstep(0.955, 0.975, dot(normal, normalize(vec3(-0.35, 0.62, 0.7))));
        outgoingLight += uRim * hit * lit * (0.1 + vFx.x * 0.55) * (1.0 - step(0.35, vGlow));
        if (uMuzzle.w > 0.01) {
          // El fogonazo ilumina por manchas planas, como el resto de la luz.
          vec3 ld = (viewMatrix * vec4(uMuzzle.xyz, 1.0)).xyz + vViewPosition; float dd = length(ld);
          float mk = (1.0 - smoothstep(0.6, 5.5, dd)) * (0.35 + 0.65 * max(0.0, dot(normal, ld / dd)));
          outgoingLight += (diffuseColor.rgb + 0.05) * uMuzzleColor * uMuzzle.w * floor(mk * 4.0 + 0.45 + (gBrush.r - 0.5) * 0.9) * 0.25;
        }
        if (vHeat > 0.01) {
        float heat = clamp(vHeat * smoothstep(-0.25, 0.95, vPP.z) * 1.25 + (gBrush.g - 0.5) * 0.3 * vHeat, 0.0, 1.0);
        vec3 ember = heat < 0.55 ? mix(vec3(0.3, 0.015, 0.01), vec3(0.85, 0.07, 0.02), heat / 0.55) : mix(vec3(0.85, 0.07, 0.02), vec3(1.3, 0.17, 0.03), (heat - 0.55) / 0.45);
        outgoingLight = mix(outgoingLight, ember * (0.45 + lit * 0.6) * (0.75 + gBrush.r * 0.5), smoothstep(0.08, 0.45, heat));
        }
        #endif
        outgoingLight += uRim * smoothstep(0.62, 0.86, fr) * ${rim} * (0.35 + diffuseColor.rgb);
        #ifdef ROBOT
        // Más contenido que en la ciudad: los ojos tienen que conservar su color.
        outgoingLight += diffuseColor.rgb * vGlow * uGlow * 1.15;
        #else
        outgoingLight += diffuseColor.rgb * vGlow * uGlow * 1.9;
        #endif
        outgoingLight += uTint * (0.12 + smoothstep(0.35, 0.9, fr));
        outgoingLight = mix(outgoingLight, vec3(1.5, 1.35, 1.15), uFlash);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `paint${scale}${rim}${strokes}${o.robot ? 'robot' : ''}${o.arms ? 'brazos' : ''}`;
  return m;
}

/* ---------------- Geometría ---------------- */
export interface ChunkOpts {
  /** Tamaño del bisel. */
  k?: number;
  /** Escala de la cara de arriba en x y en z (para afinar). */
  tx?: number; tz?: number;
  /** Corrimiento de la cara de arriba (para inclinar). */
  sx?: number; sz?: number;
}
/** Caja biselada. El atributo `aEdge` marca los filos, que después se pintan más claros. */
export function chunk(w: number, h: number, d: number, o: ChunkOpts = {}): THREE.BufferGeometry {
  const a = w / 2, b = h / 2, c = d / 2;
  const k = Math.min(o.k ?? Math.min(w, h, d) * 0.14, a * 0.9, b * 0.9, c * 0.9);
  const pos: number[] = [], edge: number[] = [];
  const warp = (p: number[]) => {
    const t = (p[1] + b) / h;
    return [p[0] * (1 + ((o.tx ?? 1) - 1) * t) + (o.sx ?? 0) * t, p[1], p[2] * (1 + ((o.tz ?? 1) - 1) * t) + (o.sz ?? 0) * t];
  };
  const poly = (pts: number[][], n: number[], e: number) => {
    // Orientación hacia afuera según la dirección esperada de la cara.
    const [p, q, r] = pts;
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    const l = (dot < 0 ? [...pts].reverse() : pts).map(warp);
    for (let i = 1; i < l.length - 1; i++) { pos.push(...l[0], ...l[i], ...l[i + 1]); edge.push(e, e, e); }
  };
  const S = [-1, 1];
  for (const s of S) {
    poly([[s * a, -b + k, -c + k], [s * a, b - k, -c + k], [s * a, b - k, c - k], [s * a, -b + k, c - k]], [s, 0, 0], 0);
    poly([[-a + k, s * b, -c + k], [a - k, s * b, -c + k], [a - k, s * b, c - k], [-a + k, s * b, c - k]], [0, s, 0], 0);
    poly([[-a + k, -b + k, s * c], [a - k, -b + k, s * c], [a - k, b - k, s * c], [-a + k, b - k, s * c]], [0, 0, s], 0);
  }
  for (const s of S) for (const t of S) {
    const e = t > 0 ? 1 : 0.55;
    poly([[s * a, t * (b - k), -c + k], [s * a, t * (b - k), c - k], [s * (a - k), t * b, c - k], [s * (a - k), t * b, -c + k]], [s, t, 0], e);
    poly([[-a + k, t * (b - k), s * c], [a - k, t * (b - k), s * c], [a - k, t * b, s * (c - k)], [-a + k, t * b, s * (c - k)]], [0, t, s], e);
    poly([[s * a, -b + k, t * (c - k)], [s * a, b - k, t * (c - k)], [s * (a - k), b - k, t * c], [s * (a - k), -b + k, t * c]], [s, 0, t], 0.75);
  }
  for (const x of S) for (const y of S) for (const z of S) {
    poly([[x * a, y * (b - k), z * (c - k)], [x * (a - k), y * b, z * (c - k)], [x * (a - k), y * (b - k), z * c]], [x, y, z], 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  g.computeVertexNormals();
  return g;
}

type V3 = [number, number, number];
export interface PartOpts { at?: V3; rot?: V3; scale?: V3; glow?: number; flat?: boolean; shade?: number }

const tmpC = new THREE.Color(), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();

/** Junta piezas pintadas en una sola malla: una llamada de dibujo por hueso. */
export class Sculpt {
  protected parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: PartOpts = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (o.flat) g.computeVertexNormals();
    g.deleteAttribute('uv');
    const n = g.attributes.position.count;
    const edge = g.attributes.aEdge as THREE.BufferAttribute | undefined;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const col = new Float32Array(n * 3), glow = new Float32Array(n).fill(o.glow ?? 0);
    tmpC.set(color);
    // Pigmento, no plástico: se le baja un poco la saturación a todo lo que no brilla.
    if (!o.glow) { const l = tmpC.r * 0.3 + tmpC.g * 0.59 + tmpC.b * 0.11; tmpC.lerp(new THREE.Color(l, l, l), 0.2); }
    const sh = o.shade ?? 1;
    for (let i = 0; i < n; i++) {
      const t = (g.attributes.position.getY(i) - min.y) / (max.y - min.y || 1);
      const e = o.glow ? 0 : (edge ? edge.getX(i) : 0);
      const k = o.glow ? 1 : (0.8 + 0.26 * t) * sh * (1 + e * 0.55);
      // El filo además se desatura hacia la luz, no es sólo "más brillo".
      col[i * 3] = tmpC.r * k + e * 0.035;
      col[i * 3 + 1] = tmpC.g * k + e * 0.03;
      col[i * 3 + 2] = tmpC.b * k + e * 0.022;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
    if (edge) g.deleteAttribute('aEdge');
    tmpE.set(...(o.rot ?? [0, 0, 0]));
    tmpM.compose(new THREE.Vector3(...(o.at ?? [0, 0, 0])), tmpQ.setFromEuler(tmpE), new THREE.Vector3(...(o.scale ?? [1, 1, 1])));
    g.applyMatrix4(tmpM);
    if (o.scale && o.scale[0] * o.scale[1] * o.scale[2] < 0) flipWinding(g);
    this.parts.push(g);
    return this;
  }
  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, o: PartOpts & ChunkOpts = {}): this {
    // Sin bisel (k: 0) es una caja común: 12 triángulos en vez de 44.
    return this.add(o.k === 0 ? new THREE.BoxGeometry(w, h, d) : chunk(w, h, d, o), color, o);
  }
  /** Cilindro facetado con un bisel arriba y abajo. */
  cyl(r0: number, r1: number, h: number, color: THREE.ColorRepresentation, o: PartOpts & { n?: number; open?: boolean } = {}): this {
    const k = Math.min(r0, r1, h) * 0.14 + 0.01;
    const pts = [[0, -h / 2], [r1 - k, -h / 2], [r1, -h / 2 + k], [r0, h / 2 - k], [r0 - k, h / 2], [0, h / 2]];
    const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(Math.max(0, x), y)), o.n ?? 12).toNonIndexed();
    g.computeVertexNormals();
    // Los anillos del bisel son los tramos 1 y 3 del perfil.
    const e = new Float32Array(g.attributes.position.count);
    for (let i = 0; i < e.length; i += 3) {
      const ys = [0, 1, 2].map((q) => Math.abs(g.attributes.position.getY(i + q)));
      const ny = Math.abs(g.attributes.normal.getY(i));
      if (ny > 0.35 && ny < 0.95 && Math.max(...ys) > h / 2 - 1e-3) e.fill(1, i, i + 3);
    }
    g.setAttribute('aEdge', new THREE.BufferAttribute(e, 1));
    return this.add(g, color, o);
  }
  ball(r: number, color: THREE.ColorRepresentation, o: PartOpts & { detail?: number } = {}): this {
    return this.add(new THREE.IcosahedronGeometry(r, o.detail ?? 2), color, o);
  }
  ring(r: number, t: number, color: THREE.ColorRepresentation, o: PartOpts & { n?: number; arc?: number } = {}): this {
    return this.add(new THREE.TorusGeometry(r, t, 5, o.n ?? 16, o.arc ?? Math.PI * 2), color, { ...o, flat: true });
  }
  cone(r: number, h: number, color: THREE.ColorRepresentation, o: PartOpts & { n?: number } = {}): this {
    return this.add(new THREE.ConeGeometry(r, h, o.n ?? 8), color, { ...o, flat: true });
  }
  /** La misma pieza a los dos lados. */
  pair(fn: (s: Sculpt, side: 1 | -1) => void): this { fn(this, 1); fn(this, -1); return this; }
  get empty() { return this.parts.length === 0; }
  geometry(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    this.parts = [];
    return g;
  }
  mesh(mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
function flipWinding(g: THREE.BufferGeometry) {
  for (const a of Object.values(g.attributes) as THREE.BufferAttribute[]) {
    const s = a.itemSize, arr = a.array;
    for (let i = 0; i < a.count; i += 3) for (let q = 0; q < s; q++) {
      const p = (i + 1) * s + q, r = (i + 2) * s + q, t = arr[p]; arr[p] = arr[r]; arr[r] = t;
    }
  }
}
