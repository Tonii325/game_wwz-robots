/** Renderer, cámara y postproceso: brillo, color y filtro de pintura (Kuwahara). */
import * as THREE from 'three';

export type Quality = 'baja' | 'media' | 'alta';
interface Preset { ratio: number; samples: number; shadow: number; brush: number; bloom: boolean }
const PRESETS: Record<Quality, Preset> = {
  baja: { ratio: 0.75, samples: 0, shadow: 1024, brush: 0, bloom: false },
  media: { ratio: 1, samples: 2, shadow: 1536, brush: 1, bloom: false },
  alta: { ratio: 1.25, samples: 4, shadow: 2560, brush: 3, bloom: true },
};

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (frag: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, unknown> = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
const u = <T>(value: T) => ({ value });

const BRIGHT = `varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
void main(){ vec3 c = vec3(0.0);
  for (int i=0;i<4;i++){ vec2 o = vec2(float(i&1)*2.0-1.0, float(i>>1)*2.0-1.0); c += min(texture2D(tex, vUv+o*px).rgb, vec3(6.0)); }
  c *= 0.25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.95, 1.9, l), 1.0); }`;
const BLUR = `varying vec2 vUv; uniform sampler2D tex; uniform vec2 dir;
void main(){ vec3 c = texture2D(tex, vUv).rgb * 0.227;
  c += (texture2D(tex, vUv+dir*1.385).rgb + texture2D(tex, vUv-dir*1.385).rgb) * 0.316;
  c += (texture2D(tex, vUv+dir*3.231).rgb + texture2D(tex, vUv-dir*3.231).rgb) * 0.0703;
  gl_FragColor = vec4(c, 1.0); }`;
const GRADE = `varying vec2 vUv; uniform sampler2D tex; uniform sampler2D b1; uniform sampler2D b2; uniform float bloom;
uniform vec3 lift; uniform vec3 gain; uniform float hurt; uniform float gray; uniform float exposure;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
void main(){
  vec3 c = texture2D(tex, vUv).rgb;
  c += (texture2D(b1, vUv).rgb * 0.55 + texture2D(b2, vUv).rgb * 0.7) * bloom;
  c = aces(c * exposure);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.04);                                   // un poco más de color
  c = mix(c + lift * (1.0 - l) * (1.0 - l), c * gain, smoothstep(0.05, 0.75, l));
  c = mix(c, vec3(dot(c, vec3(0.333))) * vec3(0.8, 0.85, 1.0), gray);
  vec2 q = vUv - 0.5; float v = dot(q, q);
  c *= 1.0 - v * 0.62;
  c = mix(c, vec3(0.62, 0.07, 0.1), hurt * smoothstep(0.12, 0.5, v));
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-4)), vec3(1.0/2.4)) - 0.055, step(vec3(0.0031308), c));
  gl_FragColor = vec4(c, 1.0); }`;
/** Kuwahara de 4 sectores: cada píxel toma el promedio de la zona más pareja que lo rodea. */
const PAINT = `varying vec2 vUv; uniform sampler2D tex; uniform vec2 px; uniform float seed;
void main(){
#if R > 0
  vec3 best = vec3(0.0); float bv = 1e9;
  for (int s=0;s<4;s++){
    vec2 d = vec2(float(s&1)*2.0-1.0, float(s>>1)*2.0-1.0);
    vec3 m = vec3(0.0), q = vec3(0.0);
    for (int y=0;y<=R;y++) for (int x=0;x<=R;x++){
      vec3 c = textureLod(tex, vUv + vec2(float(x), float(y)) * d * px, 0.0).rgb; m += c; q += c*c; }
    float n = float((R+1)*(R+1)); m /= n; q = abs(q/n - m*m);
    float v = q.r + q.g + q.b;
    if (v < bv) { bv = v; best = m; }
  }
  vec3 col = mix(best, texture2D(tex, vUv).rgb, 0.18);
#else
  vec3 col = texture2D(tex, vUv).rgb;
#endif
  float g = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)) + seed) * 43758.5453);
  gl_FragColor = vec4(col + (g - 0.5) * 0.022, 1.0); }`;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.3, 900);
  scene = new THREE.Scene();
  quality: Quality = 'media';
  private preset = PRESETS.media;
  /** Escala que se ajusta sola si la placa no llega. */
  private dyn = 1;
  private slow = 0;
  /** Escalones de ahorro ya bajados, y segundos seguidos sin problemas. */
  private eased = 0;
  private calm = 0;
  private retries = 2;
  private fixed: [number, number] | null = null;
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private main!: THREE.WebGLRenderTarget;
  private ldr!: THREE.WebGLRenderTarget;
  private b1!: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private b2!: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private mBright = pass(BRIGHT, { tex: u(null), px: u(new THREE.Vector2()) });
  private mBlur = pass(BLUR, { tex: u(null), dir: u(new THREE.Vector2()) });
  readonly grade = pass(GRADE, {
    tex: u(null), b1: u(null), b2: u(null), bloom: u(1), lift: u(new THREE.Color(0, 0, 0)), gain: u(new THREE.Color(1, 1, 1)),
    hurt: u(0), gray: u(0), exposure: u(1),
  });
  private mPaint = pass(PAINT, { tex: u(null), px: u(new THREE.Vector2()), seed: u(0) }, { R: 2 });

  constructor(parent: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    parent.append(this.renderer.domElement);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.setQuality('media');
    addEventListener('resize', () => this.resize());
  }
  get shadowSize() { return this.preset.shadow; }

  setQuality(q: Quality) {
    this.quality = q;
    this.preset = PRESETS[q];
    this.dyn = 1; this.eased = 0; this.slow = 0; this.calm = 0; this.retries = 2;
    this.setBrush(this.preset.brush);
    this.resize();
  }
  /** Tamaño fijo para dibujar retratos. Con 0 vuelve al de la ventana. */
  fixedSize(w: number, h: number) { this.fixed = w ? [w, h] : null; this.resize(); }
  resize() {
    const [w, h] = this.fixed ?? [Math.max(1, innerWidth), Math.max(1, innerHeight)];
    const pr = this.fixed ? 1 : Math.min(devicePixelRatio, this.preset.ratio) * this.dyn;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr));
    for (const t of [this.main, this.ldr, ...(this.b1 ?? []), ...(this.b2 ?? [])]) t?.dispose();
    const half = { type: THREE.HalfFloatType, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: this.preset.samples });
    this.ldr = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
    const mk = (k: number) => new THREE.WebGLRenderTarget(Math.max(1, W >> k), Math.max(1, H >> k), half);
    this.b1 = [mk(2), mk(2)];
    this.b2 = [mk(4), mk(4)];
  }
  private blit(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quadScene, this.quadCam);
  }
  render(time: number) {
    const r = this.renderer;
    r.info.reset();
    r.setRenderTarget(this.main);
    r.render(this.scene, this.camera);
    if (this.preset.bloom) {
      this.mBright.uniforms.tex.value = this.main.texture;
      this.mBright.uniforms.px.value.set(1 / this.main.width, 1 / this.main.height);
      this.blit(this.mBright, this.b1[0]);
      this.blur(this.b1, 1);
      this.mBright.uniforms.tex.value = this.b1[0].texture;
      this.mBlur.uniforms.tex.value = this.b1[0].texture;
      this.mBlur.uniforms.dir.value.set(0, 0);
      this.blit(this.mBlur, this.b2[0]);
      this.blur(this.b2, 2);
    }
    const g = this.grade.uniforms;
    g.tex.value = this.main.texture; g.b1.value = this.b1[0].texture; g.b2.value = this.b2[0].texture;
    g.bloom.value = this.preset.bloom ? 1 : 0;
    this.blit(this.grade, this.ldr);
    this.mPaint.uniforms.tex.value = this.ldr.texture;
    this.mPaint.uniforms.px.value.set(1 / this.ldr.width, 1 / this.ldr.height);
    // El grano cambia 12 veces por segundo, como papel de animación.
    this.mPaint.uniforms.seed.value = Math.floor(time * 12) % 64;
    this.blit(this.mPaint, null);
  }
  private blur(t: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget], times: number) {
    for (let i = 0; i < times; i++) {
      this.mBlur.uniforms.tex.value = t[0].texture;
      this.mBlur.uniforms.dir.value.set(1 / t[0].width, 0);
      this.blit(this.mBlur, t[1]);
      this.mBlur.uniforms.tex.value = t[1].texture;
      this.mBlur.uniforms.dir.value.set(0, 1 / t[0].height);
      this.blit(this.mBlur, t[0]);
    }
  }
  /** Cuántos efectos conviene generar ahora, de 0 a 1. */
  get fxLoad() { return { baja: 0.4, media: 0.8, alta: 1 }[this.quality] * [1, 0.7, 0.45][Math.min(2, this.eased)]; }
  /**
   * Si el juego se arrastra un par de segundos, ahorra de a un escalón: primero efectos,
   * después el filtro de pintura y al final resolución. Los efectos vuelven si sobra aire.
   */
  watch(dt: number) {
    if (document.hidden || dt > 0.25) return;
    this.slow = Math.max(0, this.slow + (dt > 1 / 48 ? dt : -dt * 1.5));
    this.calm = dt > 1 / 48 ? 0 : this.calm + dt;
    if (this.slow > 1.8) {
      this.slow = 0;
      if (this.eased < 3) { this.eased++; if (this.eased === 3) this.setBrush(0); }
      else if (this.dyn > 0.55) { this.dyn -= 0.12; this.resize(); }
    } else if (this.calm > 15 && this.eased > 0 && this.eased < 3 && this.retries > 0) { this.eased--; this.retries--; this.calm = 0; }
  }
  private setBrush(r: number) { this.mPaint.defines.R = r; this.mPaint.needsUpdate = true; }
}
