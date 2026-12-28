type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string };

/** Crea un elemento. Los textos entran siempre como texto: no hay forma de colar HTML en un nombre. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = String(v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') e.style.cssText = String(v);
    else if (k in e && k !== 'list' && k !== 'role') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
export const fmt = (n: number) => Math.round(n).toLocaleString('es-AR');
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let timer = 0;
export function toast(msg: string) {
  const box = document.getElementById('avisos')!;
  box.replaceChildren(h('p', { class: 'aviso' }, msg));
  clearTimeout(timer);
  timer = window.setTimeout(() => box.replaceChildren(), 4500);
}

/** Trazos de pincel seco: se usan como máscara, así cada elemento les pone su color. */
export function installBrushes() {
  let seed = 41;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const stroke = (w: number, hgt: number, lines: number, dry: number) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = hgt;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    for (let i = 0; i < lines; i++) {
      const y = (i / lines) * hgt, edge = Math.abs(i / lines - 0.5) * 2;
      const a = (r() * dry + edge ** 3 * dry * 0.8) * w, b = w - (r() * dry * 1.6 + edge ** 3 * dry) * w;
      g.globalAlpha = 1;
      g.beginPath(); g.moveTo(a, y); g.quadraticCurveTo(w / 2, y + (r() - 0.5) * 5, b, y + (r() - 0.5) * 3);
      g.lineTo(b - 6, y + (hgt / lines) * 1.9); g.lineTo(a + 6, y + (hgt / lines) * 1.9); g.fill();
      if (r() < 0.3) { g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.55; g.fillRect(b - r() * w * dry * 3, y, w * dry * 2, 1.4); g.globalCompositeOperation = 'source-over'; }
    }
    return `url(${c.toDataURL()})`;
  };
  const s = document.documentElement.style;
  s.setProperty('--trazo', stroke(700, 150, 42, 0.035));
  s.setProperty('--trazo-fino', stroke(600, 36, 11, 0.014));
  s.setProperty('--mancha', stroke(400, 400, 80, 0.045));
}
