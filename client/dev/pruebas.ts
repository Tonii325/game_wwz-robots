/**
 * Campo de pruebas. Sólo existe con `npm run dev`: la versión publicada no lo incluye.
 * Corre la simulación del servidor adentro de la página, así que cadencia, recarga,
 * alcance y tiempo de vuelo son los de verdad. No manda nada a la red.
 */
import { World } from '../../server/world.ts';
import type { Slot } from '../../server/world.ts';
import { DT, NO_TARGET } from '../../shared/constants.ts';
import { decodeSnapshot, encodeSnapshot } from '../../shared/protocol.ts';
import type { ClientMsg } from '../../shared/protocol.ts';
import { ROBOTS } from '../../shared/robots.ts';
import type { DeckEntry } from '../../shared/robots.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import type { WeaponId } from '../../shared/weapons.ts';
import { audio } from '../audio.ts';
import type { Battle } from '../battle.ts';
import type { Input } from '../input.ts';
import type { Net } from '../net.ts';
import type { Stage } from '../render/stage.ts';
import { h } from '../ui/dom.ts';
import { WEAPON_FX } from '../weaponFx.ts';

interface Ctx { stage: Stage; input: Input; net: Net; readonly battle: Battle | null }
const IDS = Object.keys(WEAPONS) as WeaponId[];
const LISTEN = { todo: 'Todo', disparo: 'Sólo disparos', impacto: 'Sólo impactos' } as const;
const DISTANCES = [12, 25, 38, 50];
/** Calle despejada de Plaza Cenit donde se arma la prueba. */
const LANE = -21, FROM = -60;

/** El robot que lleva más cañones de esa arma. A igual cantidad, uno liviano: tapa menos la vista que un tanque. */
function holder(id: WeaponId): { deck: DeckEntry; group: 0 | 1 } {
  let best: { deck: DeckEntry; group: 0 | 1 } | null = null, most = 0;
  for (const r of ROBOTS) r.loadouts.forEach((l, i) => [l.primary, l.secondary].forEach((m, g) => {
    if (m.weapon === id && m.count >= most) { most = m.count; best = { deck: { robot: r.id, loadout: i as 0 | 1 }, group: g as 0 | 1 }; }
  }));
  return best!;
}

const CSS = `
.pruebas-abrir { position: fixed; left: 44px; bottom: 24px; z-index: 30; }
.en-batalla .pruebas-abrir { display: none; }
.pruebas { position: fixed; left: 16px; top: 16px; z-index: 30; width: 268px; padding: 12px 14px 14px; display: grid; gap: 6px; background: rgb(20 27 39 / .86); font-size: 15px; }
.pruebas h2 { font-size: 26px; color: var(--laton-claro); }
.pruebas div { display: flex; flex-wrap: wrap; gap: 4px; }
.pruebas .opcion { padding: 2px 8px 4px; }
.pruebas .opcion:disabled { opacity: .45; }
.pruebas output { font-weight: 700; }`;

export function installRange(ctx: Ctx) {
  const { input, net } = ctx;
  const real = { send: net.send, input: net.input, buttons: input.buttons, release: input.onRelease };
  let world: World | null = null, timer = 0, raf = 0;
  let weapon: WeaponId = 'repetidora', group: 0 | 1 = 0, dist = 38;
  let auto = false, enemy = false, target = true, crowd = false, stroll = false;
  const panel = h('section', { class: 'pruebas oculto', 'aria-label': 'Campo de pruebas' });
  const meter = h('output', {});
  const open = h('button', { class: 'chico pruebas-abrir', onclick: () => start() }, 'Campo de pruebas');
  document.head.append(h('style', {}, CSS));
  document.body.append(open, panel);

  const put = (s: Slot, x: number, z: number, yaw: number) => {
    const deck = holder(weapon).deck;
    s.deck = [deck]; s.readyAt = [0]; s.respawnAt = 0; s.robot = null; s.out = false;
    world!.deploy(s, 0, -1);
    const r = s.robot as unknown as NonNullable<Slot['robot']>;
    r.m.x = x; r.m.z = z; r.m.y = 0; r.torso = yaw; r.protectT = 0;
  };
  /** Coloca a todos según lo elegido en el panel. */
  const arrange = () => {
    const w = world!;
    group = holder(weapon).group;
    w.events = [];
    w.slots.forEach((s, i) => {
      const k = i >> 1, foe = i % 2 === 1, here = i === 0 || (i === 1 ? target || enemy || crowd : crowd);
      if (here) put(s, LANE + k * 7, foe ? FROM + dist : FROM, foe ? Math.PI : 0); else s.robot = null;
      if (i > 0) w.setInput(i, { seq: 0, mx: 0, mz: 0, yaw: foe ? Math.PI : 0, pitch: 0, buttons: crowd || (enemy && i === 1) ? 1 << group : 0, target: crowd ? i ^ 1 : foe ? 0 : NO_TARGET });
    });
  };
  /** Avisa las apariciones y vuelve a mirar al blanco. */
  const rearm = () => {
    if (!world) return;
    arrange();
    for (const e of world.events) net.onMessage(e);
    world.events = [];
    input.yaw = 0; input.pitch = -0.05;
    draw();
  };
  const step = () => {
    const w = world!;
    w.time = 60;
    for (const s of w.slots) if (s.robot) s.robot.hp = s.robot.def.hp;
    if (stroll && w.slots[1].robot) {
      // Va y viene frente a vos sin salirse de la calle.
      const i = w.slots[1].input, m = w.slots[1].robot.m, go = (d: number) => Math.max(-1, Math.min(1, d / 2));
      i.mx = go(LANE + Math.sin(w.tick / 40) * 6 - m.x); i.mz = go(FROM + dist + Math.cos(w.tick / 27) * 3 - m.z);
    }
    w.step();
    for (const e of w.events) net.onMessage(e);
    net.onSnapshot(decodeSnapshot(encodeSnapshot(w.snapshotFor(0)).buffer as ArrayBuffer));
  };

  function start() {
    if (world) return;
    const w = (world = new World('muerte', 'cenit', Math.random, 0));
    for (let i = 0; i < 10; i++) w.addSlot(i === 0 ? 'Vos' : i === 1 ? 'Blanco' : `Robot ${i + 1}`, i % 2, i > 0, [holder(weapon).deck]);
    w.repairAt.fill(Infinity);
    net.send = (m: ClientMsg) => { if (m.t === 'leave') stop(); };
    net.input = (i) => w.queueInput(0, i);
    // Cada botón dispara su arma, como en una partida. El fuego continuo usa la elegida en el panel.
    input.buttons = () => { const b = real.buttons.call(input); return b | (auto ? 1 << group : 0); };
    // Escape suelta el mouse para usar el panel. Apretándolo otra vez se abren las opciones.
    input.onRelease = () => {};
    arrange();
    net.onMessage({ t: 'match', mode: 'muerte', map: 'cenit', you: 0, slots: w.slots.map((s) => ({ idx: s.idx, name: s.name, team: s.team, bot: s.bot })), state: w.state(), robots: w.slots.flatMap((s) => (s.robot ? [w.spawnInfo(s.robot)] : [])), warmup: 0 });
    w.events = [];
    input.yaw = 0; input.pitch = -0.05;
    let last = performance.now(), acc = 0;
    timer = window.setInterval(() => {
      const now = performance.now();
      acc = Math.min(acc + (now - last) / 1000, DT * 3); last = now;
      while (world && acc >= DT) { acc -= DT; step(); }
    }, 8);
    let frames = 0, since = performance.now();
    const count = (now: number) => {
      raf = requestAnimationFrame(count);
      frames++;
      if (now - since < 500) return;
      meter.textContent = `${Math.round((frames * 1000) / (now - since))} FPS, ${ctx.stage.renderer.info.render.calls} draw calls, ${audio.playing} sonidos`;
      frames = 0; since = now;
    };
    raf = requestAnimationFrame(count);
    addEventListener('keydown', onKey);
    panel.classList.remove('oculto');
    draw();
  }
  function stop() {
    clearInterval(timer); cancelAnimationFrame(raf); removeEventListener('keydown', onKey);
    world = null; auto = enemy = crowd = stroll = false; target = true; audio.only = 'todo';
    // Eran métodos de la clase: al borrar los reemplazos vuelven los originales.
    delete (net as Partial<Net>).send; delete (net as Partial<Net>).input; delete (input as Partial<Input>).buttons;
    input.onRelease = real.release;
    panel.classList.add('oculto');
    net.onMessage({ t: 'left' });
  }

  /** Un solo sonido, sin disparar y a la distancia de tu robot. */
  const listen = (what: 'disparo' | 'robot' | 'pared') => {
    const me = ctx.battle?.me, was = audio.only, w = WEAPONS[weapon];
    if (!me) return;
    audio.only = 'todo';
    if (what === 'disparo') audio.shot(w, me, true); else audio.impact(w, me, what === 'robot', true);
    audio.only = was;
  };
  const cycleListen = () => { const k = Object.keys(LISTEN) as (keyof typeof LISTEN)[]; audio.only = k[(k.indexOf(audio.only) + 1) % k.length]; draw(); };
  const actions: Record<string, () => void> = {
    KeyZ: () => listen('disparo'), KeyX: () => listen('robot'), KeyC: () => listen('pared'), KeyO: cycleListen,
    KeyF: () => { auto = !auto; draw(); }, KeyV: () => { enemy = !enemy; rearm(); }, KeyB: () => { crowd = !crowd; rearm(); }, KeyT: () => { target = !target; rearm(); },
    KeyM: () => { stroll = !stroll; rearm(); },
    KeyG: () => { dist = DISTANCES[(DISTANCES.indexOf(dist) + 1) % DISTANCES.length]; rearm(); },
  };
  function pick(id: WeaponId) { weapon = id; dist = DISTANCES.filter((d) => d <= WEAPONS[id].range * 0.8 && d <= 38).at(-1) ?? 12; rearm(); }
  function onKey(e: KeyboardEvent) {
    if (e.repeat || e.ctrlKey || e.metaKey) return;
    const n = /^Digit([1-8])$/.exec(e.code);
    if (n) pick(IDS[Number(n[1]) - 1]); else actions[e.code]?.();
  }
  function draw() {
    const b = (label: string, on: boolean, run: () => void, off = false) =>
      h('button', { class: `opcion${on ? ' elegido' : ''}`, 'aria-pressed': String(on), disabled: off, onclick: (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); run(); } }, label);
    const silent = !WEAPON_FX[weapon] && !WEAPONS[weapon].splash;
    panel.replaceChildren(
      h('h2', {}, 'Campo de pruebas'), meter,
      h('div', {}, IDS.map((id, i) => b(`${i + 1} ${WEAPONS[id].name}`, id === weapon, () => pick(id)))),
      h('small', {}, WEAPON_FX[weapon] ? 'Ya tiene los efectos nuevos.' : 'Todavía usa los efectos anteriores.'),
      h('strong', {}, 'Escuchar por separado'),
      h('div', {}, b('Z Disparo', false, actions.KeyZ), b('X Impacto en robot', false, actions.KeyX, silent), b('C Impacto en pared', false, actions.KeyC, silent)),
      h('div', {}, b(`O Al disparar se oye: ${LISTEN[audio.only]}`, audio.only !== 'todo', actions.KeyO)),
      h('strong', {}, 'Situación'),
      h('div', {}, b('F Fuego continuo', auto, actions.KeyF), b('V El blanco te dispara', enemy, actions.KeyV), b('B Diez robots disparando', crowd, actions.KeyB),
        b('T Con blanco', target, actions.KeyT), b('M El blanco camina', stroll, actions.KeyM), b(`G Distancia: ${dist} m`, false, actions.KeyG)),
      h('small', {}, `${WEAPONS[weapon].name}: clic ${group ? 'derecho' : 'izquierdo'}. El otro botón dispara la otra arma del robot. Escape suelta el mouse; otra vez, abre las opciones para salir.`));
  }
  if (new URLSearchParams(location.search).has('prueba')) start();
}
