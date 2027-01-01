/**
 * Sonido. Las armas usan grabaciones (client/sonidos, ver CREDITOS.md) y, mientras cargan o si
 * faltan, una versión sintetizada. Todo lo demás se sintetiza en el momento.
 */
import type { WeaponDef } from '../shared/weapons.ts';
import { WEAPON_FX } from './weaponFx.ts';
import type { SoundFx } from './weaponFx.ts';

/** Direcciones de las grabaciones. Vite las copia a dist/ al compilar; sumar o sacar archivos no requiere tocar código. */
const FILES = import.meta.glob<string>('./sonidos/*.ogg', { query: '?url', import: 'default', eager: true });
type At = { x: number; y?: number; z: number };

type Shape = 'sine' | 'square' | 'sawtooth' | 'triangle';
type Out = { c: BaseAudioContext; t: number; g: AudioNode };
interface Voice { fx: SoundFx; src: AudioBufferSourceNode; gain: GainNode; rank: number; end: number; len: number }
/** Variantes de cada sonido de arma, y disparos e impactos de armas que pueden sonar a la vez entre todas. */
const VARIANTS = 4, MAX_VOICES = 20;

class Audio {
  /** Para el campo de pruebas: deja pasar sólo los disparos o sólo los impactos de las armas. */
  only: 'todo' | 'disparo' | 'impacto' = 'todo';
  private clips = new Map<SoundFx, { bufs: AudioBuffer[]; last: number; own: number; other: number }>();
  private voices: Voice[] = [];
  /** Ráfagas abiertas: al cortarse, cada una deja su eco. */
  private bursts = new Map<number, { t: number; gap: number; n: number; x: number; z: number; own: boolean; fx: SoundFx }>();
  /** Motores y silbidos en el aire, uno por proyectil. `live`: se usó en este cuadro. */
  private flights = new Map<number, { src: AudioBufferSourceNode; low: BiquadFilterNode; gain: GainNode; p: PannerNode; live: boolean }>();
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: GainNode;
  private noise!: AudioBuffer;
  private volume = 0.7;
  private last = new Map<string, number>();
  private ear = { x: 0, y: 0, z: 0, yaw: 0 };

  /** Los navegadores sólo dejan sonar después de un clic. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = this.volume * this.volume;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -20; comp.ratio.value = 7;
    this.bus = c.createGain();
    this.bus.connect(comp).connect(this.master).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 1.5, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    for (const f of Object.values(WEAPON_FX)) for (const s of Object.values(f.sound)) void this.bake(s).then(() => this.load(s));
  }
  /** Los sonidos de armas se generan una vez al empezar: dispararlos después casi no cuesta. */
  private async bake(s: SoundFx) {
    const sr = this.ctx!.sampleRate, len = Math.max(...s.layers.map((l) => l.len + (l.delay ?? 0))) + 0.04;
    const bufs = await Promise.all(Array.from({ length: VARIANTS }, () => {
      const c = new OfflineAudioContext(1, Math.ceil(len * sr), sr), o: Out = { c, t: 0, g: c.destination };
      for (const l of s.layers) {
        const k = 0.95 + Math.random() * 0.1;
        if ('noise' in l) this.hiss(o, l.noise, l.from * k, l.to * k, l.len, l.vol, l.q, l.delay);
        else this.tone(o, l.tone, l.from * k, l.to * k, l.len, l.vol, l.delay);
      }
      return c.startRendering();
    }));
    this.clips.set(s, { bufs, last: 0, own: -9, other: -9 });
  }
  /** Cambia la versión sintetizada por las grabaciones. Si alguna falla, queda lo que había. */
  private async load(s: SoundFx) {
    const urls = s.file ? Object.entries(FILES).filter(([k]) => new RegExp(`/${s.file}-\\d+\\.ogg$`).test(k)).map(([, u]) => u) : [];
    const got = await Promise.all(urls.map((u) => fetch(u).then((r) => r.arrayBuffer()).then((b) => this.ctx!.decodeAudioData(b)).catch(() => null)));
    const bufs = got.filter((b) => b !== null);
    if (bufs.length) { const c = this.clips.get(s)!; c.bufs = bufs; c.last = 0; }
  }
  get playing() { const t = this.ctx?.currentTime ?? 0; return this.flights.size + this.voices.filter((v) => v.end > t).length; }
  /** Reproduce un sonido de arma respetando los límites: si no hay lugar, le gana al más débil o se calla. */
  private play(s: SoundFx, at: At, own: boolean, floor = 0) {
    const c = this.ctx, clip = this.clips.get(s);
    if (!c || c.state !== 'running' || !this.volume || !clip) return;
    const t = c.currentTime, who = own ? 'own' : 'other';
    if (t - clip[who] < s.gap) return;
    const { near, d } = this.place(at);
    const vol = s.vol * Math.max(near, floor) * (1 + (Math.random() * 2 - 1) * s.swing), rank = vol * (own ? 3 : 1);
    if (vol < 0.008) return;
    this.voices = this.voices.filter((v) => v.end > t);
    const same = this.voices.filter((v) => v.fx === s);
    const rivals = same.length >= s.voices ? same : this.voices.length >= MAX_VOICES ? this.voices : null;
    if (rivals) {
      // Lo que ya casi terminó pesa menos: así una ráfaga corta colas y no ataques.
      const worth = (v: Voice) => v.rank * Math.max(0.05, (v.end - t) / v.len);
      const weak = rivals.reduce((a, b) => (worth(a) < worth(b) ? a : b));
      if (worth(weak) >= rank) return;
      weak.gain.gain.setTargetAtTime(0, t, 0.004); weak.src.stop(t + 0.02); weak.end = 0;
      this.voices = this.voices.filter((v) => v !== weak);
    }
    clip[who] = t;
    const many = clip.bufs.length;
    clip.last = (clip.last + 1 + Math.floor(Math.random() * (many - 1))) % many;
    const src = c.createBufferSource(), low = c.createBiquadFilter(), gain = c.createGain(), p = c.createPanner();
    src.buffer = clip.bufs[clip.last]; src.playbackRate.value = 1 + (Math.random() * 2 - 1) * s.pitch;
    // De lejos se pierden los agudos.
    low.type = 'lowpass'; low.frequency.value = 18000 / (1 + (d / 45) ** 2);
    gain.gain.value = vol;
    // El nodo 3D sólo ubica: cuánto baja con la distancia ya está en `vol`. Lo propio suena al centro y un poco adelante.
    p.panningModel = 'equalpower'; p.rolloffFactor = 0;
    const e = this.ear, x = own && d < 25 ? e.x + Math.sin(e.yaw) * 8 + (at.x - e.x) * 0.4 : at.x, z = own && d < 25 ? e.z + Math.cos(e.yaw) * 8 + (at.z - e.z) * 0.4 : at.z;
    p.positionX.value = x; p.positionY.value = at.y ?? e.y; p.positionZ.value = z;
    src.connect(low).connect(gain).connect(p).connect(this.bus);
    src.start(t);
    const len = src.buffer.duration / src.playbackRate.value;
    this.voices.push({ fx: s, src, gain, rank, end: t + len, len });
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.03);
  }
  /** Una vez por cuadro: mueve el oído y cierra las ráfagas que terminaron. */
  listen(x: number, y: number, z: number, yaw: number) {
    this.ear = { x, y, z, yaw };
    const c = this.ctx;
    if (!c) return;
    const l = c.listener, fx = Math.sin(yaw), fz = Math.cos(yaw);
    if (l.positionX) { l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z; l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz; }
    else { l.setPosition(x, y, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
    for (const [id, f] of this.flights) { if (!f.live) this.land(id, c.currentTime); f.live = false; }
    for (const [who, b] of this.bursts) if (c.currentTime - b.t > b.gap) { this.bursts.delete(who); if (b.n > 1) this.play(b.fx, b, b.own); }
  }

  /** Sonido pegado a un proyectil: se llama en cada cuadro mientras vuela. Cuando deja de llamarse, se apaga solo. */
  fly(id: number, w: WeaponDef, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const c = this.ctx, s = WEAPON_FX[w.id]?.sound.fly, clip = s && this.clips.get(s);
    if (!c || c.state !== 'running' || !this.volume || !s || !clip || this.only === 'impacto') return;
    const e = this.ear, dx = x - e.x, dy = y - e.y, dz = z - e.z, d = Math.hypot(dx, dy, dz) || 1, vol = s.vol / (1 + (d / 17) ** 2), t = c.currentTime;
    let f = this.flights.get(id);
    if (!f) {
      if (vol < 0.015 || this.flights.size >= s.voices) return;
      const src = c.createBufferSource(), low = c.createBiquadFilter(), gain = c.createGain(), p = c.createPanner();
      src.buffer = clip.bufs[id % clip.bufs.length]; src.loop = true;
      low.type = 'lowpass'; gain.gain.value = 0; p.panningModel = 'equalpower'; p.rolloffFactor = 0;
      src.connect(low).connect(gain).connect(p).connect(this.bus); src.start(t, Math.random() * src.buffer.duration);
      f = { src, low, gain, p, live: true }; this.flights.set(id, f);
    }
    f.live = true;
    f.gain.gain.setTargetAtTime(vol, t, 0.03);
    f.low.frequency.value = 18000 / (1 + (d / 40) ** 2);
    // Más agudo cuando viene y más grave cuando se va. La bomba además baja de tono al caer.
    const away = (dx * vx + dy * vy + dz * vz) / d, fall = w.kind === 'arc' ? 1.05 + vy * 0.007 : 1;
    f.src.playbackRate.setTargetAtTime(Math.max(0.5, fall * (1 - away / 260)), t, 0.04);
    f.p.positionX.value = x; f.p.positionY.value = y; f.p.positionZ.value = z;
  }
  private land(id: number, t: number) {
    const f = this.flights.get(id);
    if (!f) return;
    f.gain.gain.setTargetAtTime(0, t, 0.02); f.src.stop(t + 0.12); this.flights.delete(id);
  }
  /** Corta todo lo que esté en el aire: pestaña oculta o partida terminada. */
  hush() { for (const id of [...this.flights.keys()]) this.land(id, this.ctx!.currentTime); this.bursts.clear(); }

  /** Cuánto llega de un sonido según la distancia, y de qué lado viene. */
  private place(at: { x: number; z: number }) {
    const dx = at.x - this.ear.x, dz = at.z - this.ear.z, d = Math.hypot(dx, dz);
    return { d, near: 1 / (1 + (d / 24) ** 2), pan: Math.max(-0.8, Math.min(0.8, ((-dx * Math.cos(this.ear.yaw) + dz * Math.sin(this.ear.yaw)) / (d + 8)) * 0.9)) };
  }
  /** Salida con distancia y paneo. Devuelve null si no vale la pena sonar. */
  private out(key: string, gap: number, vol: number, at?: { x: number; z: number }): { c: AudioContext; t: number; g: AudioNode; vol: number } | null {
    const c = this.ctx;
    if (!c || c.state !== 'running' || !this.volume) return null;
    const t = c.currentTime;
    if (t - (this.last.get(key) ?? -9) < gap) return null;
    let pan = 0;
    if (at) {
      const q = this.place(at);
      vol *= q.near; pan = q.pan;
      if (vol < 0.012) return null;
    }
    this.last.set(key, t);
    const p = c.createStereoPanner();
    p.pan.value = pan; p.connect(this.bus);
    return { c, t, g: p, vol };
  }
  private tone(o: Out, type: Shape, f0: number, f1: number, len: number, vol: number, delay = 0) {
    const s = o.c.createOscillator(), g = o.c.createGain(), t = o.t + delay;
    s.type = type;
    s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(g).connect(o.g); s.start(t); s.stop(t + len + 0.02);
  }
  private hiss(o: Out, type: BiquadFilterType, f0: number, f1: number, len: number, vol: number, qv = 1, delay = 0) {
    const s = o.c.createBufferSource(), f = o.c.createBiquadFilter(), g = o.c.createGain(), t = o.t + delay;
    s.buffer = this.noise; f.type = type; f.Q.value = qv;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(o.g); s.start(t, Math.random()); s.stop(t + len + 0.02);
  }

  /** `who` identifica al robot, para saber cuándo suelta el gatillo. Sin él es un tiro suelto y no deja eco. */
  shot(w: WeaponDef, at: At, own: boolean, who = -1) {
    if (this.only === 'impacto') return;
    const f = WEAPON_FX[w.id], kind = w.kind;
    if (f) {
      const b = this.bursts.get(who);
      if (who >= 0 && f.sound.tail && this.ctx) this.bursts.set(who, { t: this.ctx.currentTime, gap: w.interval * 1.7, n: (b?.n ?? 0) + 1, x: at.x, z: at.z, own, fx: f.sound.tail });
      return this.play(f.sound.shot, at, own);
    }
    const o = this.out(`${own ? 'yo' : 'ot'}${kind}`, own ? 0.045 : 0.07, own ? 0.5 : 0.42, at);
    if (!o) return;
    const v = o.vol, r = 0.94 + Math.random() * 0.12;
    switch (kind) {
      case 'bullet': this.hiss(o, 'bandpass', 2300 * r, 700, 0.07, v * 0.8, 0.8); this.tone(o, 'square', 210 * r, 70, 0.06, v * 0.3); break;
      case 'plasma': this.tone(o, 'sawtooth', 920 * r, 170, 0.16, v * 0.3); this.tone(o, 'sine', 1500 * r, 300, 0.12, v * 0.35); break;
      case 'pellet': this.hiss(o, 'lowpass', 3200, 260, 0.22, v * 1.3); this.tone(o, 'triangle', 170 * r, 45, 0.18, v); break;
      case 'rocket': this.hiss(o, 'bandpass', 500, 1900, 0.32, v * 0.8, 1.4); break;
      case 'rail': this.tone(o, 'sawtooth', 2600 * r, 90, 0.34, v * 0.5); this.hiss(o, 'highpass', 2500, 900, 0.22, v * 0.7); this.tone(o, 'sine', 130, 38, 0.3, v); break;
      case 'shell': this.tone(o, 'sine', 180 * r, 38, 0.3, v * 1.5); this.hiss(o, 'lowpass', 1500, 160, 0.24, v * 1.1); break;
      case 'arc': this.tone(o, 'sine', 240 * r, 60, 0.22, v * 1.3); this.hiss(o, 'lowpass', 800, 200, 0.15, v * 0.8); break;
      case 'flame': this.hiss(o, 'lowpass', 900 * r, 420, 0.2, v * 0.55); break;
    }
  }
  /** Energía que se junta antes del tiro. Dura lo que falta para que el arma esté lista. */
  charge(w: WeaponDef, at: At, own: boolean) {
    const s = WEAPON_FX[w.id]?.sound.charge;
    if (s && this.only !== 'impacto') this.play(s, at, own);
  }
  /** Un tiro que llegó. Los propios se oyen siempre un poco: confirman que pegaste. */
  impact(w: WeaponDef, at: { x: number; z: number }, robot: boolean, own: boolean) {
    if (this.only === 'disparo') return;
    const f = WEAPON_FX[w.id];
    if (f?.sound.blast) this.play(f.sound.blast, at, own);
    if (f) this.play(robot ? f.sound.robot : f.sound.wall, at, own, own && robot ? 0.5 : 0);
    else if (w.splash) this.boom(at, w.splash);
  }
  /** Una vaina contra el piso. Por ahora la única que las tira es la repetidora. */
  casing(at: At, first: boolean) {
    const s = WEAPON_FX.repetidora?.sound.casing;
    if (s && this.only === 'todo' && (first || Math.random() < 0.4)) this.play(s, at, false);
  }
  boom(at: { x: number; z: number }, size: number) {
    const o = this.out(size > 4 ? 'bum' : 'bam', 0.05, 0.5 + size * 0.07, at);
    if (!o) return;
    this.hiss(o, 'lowpass', 1700, 70, 0.35 + size * 0.08, o.vol * 1.3); this.tone(o, 'sine', 120, 28, 0.4 + size * 0.05, o.vol * 1.3);
  }
  step(at: { x: number; z: number }, heavy: number) {
    const o = this.out(`paso${heavy > 1.2}`, 0.09, 0.1 + heavy * 0.12, at);
    if (!o) return;
    this.tone(o, 'sine', 95 - heavy * 22, 30, 0.13, o.vol); this.hiss(o, 'bandpass', 1100, 350, 0.05, o.vol * 0.35);
  }
  hit(kind: 'da' | 'escudo' | 'recibe') {
    if (this.only === 'disparo') return;
    const o = this.out(kind, 0.07, kind === 'recibe' ? 0.32 : 0.13);
    if (!o) return;
    if (kind === 'da') this.tone(o, 'triangle', 1350, 950, 0.05, o.vol);
    else if (kind === 'escudo') this.tone(o, 'sine', 640, 1000, 0.09, o.vol);
    else { this.hiss(o, 'bandpass', 650, 220, 0.13, o.vol, 1.5); this.tone(o, 'square', 130, 60, 0.08, o.vol * 0.4); }
  }
  ability(id: string, at: { x: number; z: number }) {
    const o = this.out(`hab${id}`, 0.1, 0.5, at);
    if (!o) return;
    const v = o.vol;
    switch (id) {
      case 'domo': case 'coraza': this.tone(o, 'sine', 180, 540, 0.5, v); this.tone(o, 'triangle', 270, 810, 0.55, v * 0.5, 0.05); break;
      case 'pisoton': this.tone(o, 'sine', 95, 22, 0.8, v * 1.9); this.hiss(o, 'lowpass', 900, 60, 0.7, v * 1.4); break;
      case 'rafaga': case 'arpon': this.hiss(o, 'bandpass', 400, 2600, 0.3, v, 1.2); break;
      case 'salto': this.hiss(o, 'bandpass', 300, 1500, 0.55, v, 0.9); this.tone(o, 'sawtooth', 90, 230, 0.4, v * 0.3); break;
      case 'niebla': this.tone(o, 'sine', 900, 130, 0.7, v * 0.6); this.hiss(o, 'highpass', 6000, 1500, 0.7, v * 0.25); break;
      case 'sobrecarga': for (let i = 0; i < 4; i++) this.tone(o, 'sawtooth', 220 * 1.26 ** i, 260 * 1.26 ** i, 0.13, v * 0.4, i * 0.06); break;
      case 'marca': this.tone(o, 'square', 1100, 1100, 0.07, v * 0.3); this.tone(o, 'square', 1470, 1470, 0.12, v * 0.3, 0.1); break;
      case 'pulso': this.tone(o, 'sawtooth', 1400, 45, 0.6, v * 0.7); this.hiss(o, 'highpass', 1500, 5000, 0.4, v * 0.35); break;
      case 'taller': for (const [i, f] of [392, 494, 587].entries()) this.tone(o, 'triangle', f, f, 0.45, v * 0.5, i * 0.08); break;
      default: this.hiss(o, 'bandpass', 500, 1900, 0.4, v, 1);
    }
  }
  chime(kind: 'captura' | 'perdida' | 'baja' | 'cuenta' | 'inicio' | 'gana' | 'pierde' | 'click' | 'fijado' | 'lista') {
    const o = this.out(kind, 0.06, 0.3);
    if (!o) return;
    const seq = (type: Shape, notes: number[], gap: number, len: number, k = 1) => notes.forEach((f, i) => this.tone(o, type, f, f, len, o.vol * k, i * gap));
    switch (kind) {
      case 'captura': seq('triangle', [523, 659, 784], 0.09, 0.4); break;
      case 'perdida': seq('triangle', [466, 370, 311], 0.11, 0.4); break;
      case 'baja': seq('square', [660, 990], 0.07, 0.18, 0.45); this.hiss(o, 'highpass', 4000, 7000, 0.16, o.vol * 0.4); break;
      case 'cuenta': seq('triangle', [440], 0, 0.14); break;
      case 'inicio': seq('sawtooth', [220, 330, 440], 0.1, 0.5, 0.45); break;
      case 'gana': seq('triangle', [392, 523, 659, 784, 1047], 0.13, 0.7); break;
      case 'pierde': seq('triangle', [392, 349, 311, 262], 0.2, 0.7); break;
      case 'click': seq('triangle', [720], 0, 0.045, 0.4); break;
      case 'fijado': seq('square', [1250], 0, 0.04, 0.16); break;
      case 'lista': seq('sine', [880, 1175], 0.06, 0.16, 0.5); break;
    }
  }
}
export const audio = new Audio();
