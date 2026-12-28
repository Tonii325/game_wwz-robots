import { BTN_ABILITY, BTN_PRIMARY, BTN_SECONDARY } from '../shared/protocol.ts';
import { clamp } from '../shared/constants.ts';
import { store } from './store.ts';

/** Teclado y mouse. Sólo escucha mientras `active`. */
export class Input {
  yaw = 0;
  pitch = -0.08;
  active = false;
  scoreboard = false;
  onCycle: () => void = () => {};
  onRelease: () => void = () => {};
  private keys = new Set<string>();
  private mouse = 0;
  private locked = false;
  private el: HTMLElement;

  constructor(el: HTMLElement) {
    this.el = el;
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (!this.active) return;
      if (['Tab', 'Space', 'AltLeft', 'KeyQ', 'KeyE'].includes(e.code)) e.preventDefault();
      if (e.code === 'Tab') this.scoreboard = true;
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE' || e.code === 'KeyR') this.onCycle();
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (e.code === 'Tab') this.scoreboard = false; });
    addEventListener('blur', () => this.reset());
    el.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (!this.locked) this.capture();
      if (e.button === 1) { e.preventDefault(); this.onCycle(); }
      this.mouse |= 1 << e.button;
    });
    addEventListener('mouseup', (e) => { this.mouse &= ~(1 << e.button); });
    addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    el.addEventListener('wheel', (e) => { if (this.active && Math.abs(e.deltaY) > 20) this.onCycle(); }, { passive: true });
    document.addEventListener('mousemove', (e) => {
      if (!this.active || !this.locked) return;
      // Algunos navegadores mandan un salto enorme al capturar el mouse.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      const k = 0.0021 * store.sens;
      this.yaw -= e.movementX * k;
      this.pitch = clamp(this.pitch - e.movementY * k * (store.invert ? -1 : 1), -0.75, 0.5);
    });
    document.addEventListener('pointerlockchange', () => {
      const now = document.pointerLockElement === this.el;
      const lost = this.locked && !now;
      this.locked = now;
      if (lost) { this.reset(); if (this.active) this.onRelease(); }
    });
  }
  capture() {
    try { void Promise.resolve(this.el.requestPointerLock()).catch(() => {}); } catch { /* el navegador pide un clic antes */ }
  }
  release() { this.reset(); if (this.locked) document.exitPointerLock(); }
  reset() { this.keys.clear(); this.mouse = 0; this.scoreboard = false; }
  held(code: string) { return this.keys.has(code); }
  /** Dirección pedida, en coordenadas del mundo según hacia dónde mira la cámara. */
  move(): [number, number] {
    if (!this.active) return [0, 0];
    const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    const f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), s = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    if (!f && !s) return [0, 0];
    const l = Math.hypot(f, s), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    return [(sy * f - cy * s) / l, (cy * f + sy * s) / l];
  }
  buttons(): number {
    if (!this.active) return 0;
    return (this.mouse & 1 ? BTN_PRIMARY : 0) | (this.mouse & 4 ? BTN_SECONDARY : 0)
      | (this.keys.has('Space') || this.keys.has('KeyQ') || this.keys.has('ShiftLeft') ? BTN_ABILITY : 0);
  }
}
