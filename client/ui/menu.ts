/** Pantalla principal: modos, mazo y ficha del robot. También la sala de espera y las opciones. */
import { DECK_SIZE } from '../../shared/constants.ts';
import { ABILITIES, ROBOTS, ROBOT_BY_ID, ROLE_INFO, loadoutDps } from '../../shared/robots.ts';
import type { Mount, Role } from '../../shared/robots.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import { MODES, MODE_IDS } from '../../shared/modes.ts';
import { MAPS, MAP_IDS } from '../../shared/maps.ts';
import { DIFFICULTIES } from '../../shared/protocol.ts';
import type { ServerMsg } from '../../shared/protocol.ts';
import { audio } from '../audio.ts';
import { net } from '../net.ts';
import type { Hangar } from '../render/hangar.ts';
import type { Quality, Stage } from '../render/stage.ts';
import { save, store } from '../store.ts';
import { fmt, h, toast } from './dom.ts';
import { portraits } from './portraits.ts';

export type Lobby = Extract<ServerMsg, { t: 'lobby' }>;
const DIFF_NAME = { facil: 'Tranquilos', normal: 'Normales', dificil: 'Bravos' };
const MAX_HP = Math.max(...ROBOTS.map((r) => r.hp)), MAX_SPEED = Math.max(...ROBOTS.map((r) => r.speed));
const MAX_DPS = Math.max(...ROBOTS.flatMap((r) => r.loadouts.map((l) => loadoutDps(r, l))));

export class Menu {
  readonly el = h('main', { class: 'menu' });
  private slot = 0;
  private picking = false;
  private online = 0;
  private hangar: Hangar;
  private onSettings: () => void;

  constructor(hangar: Hangar, onSettings: () => void) {
    this.hangar = hangar; this.onSettings = onSettings;
    let down = false;
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el) { down = true; this.el.setPointerCapture(e.pointerId); } });
    this.el.addEventListener('pointermove', (e) => { if (down) hangar.drag(e.movementX); });
    this.el.addEventListener('pointerup', () => { down = false; });
    hangar.show(store.deck[0]);
    this.render();
  }
  setOnline(n: number) {
    this.online = n;
    const e = this.el.querySelector('.conectados');
    if (e) e.textContent = this.onlineText();
  }
  private onlineText() {
    if (!net.connected) return 'Conectando con el servidor…';
    return this.online <= 1 ? 'Sos la única persona conectada. Los bots completan la partida.' : `${this.online} personas conectadas`;
  }
  render() {
    this.el.classList.toggle('eligiendo', this.picking);
    const name = h('input', {
      class: 'nombre', value: store.name, maxLength: 16, 'aria-label': 'Tu nombre', spellcheck: false, autocomplete: 'off',
      onchange: () => { store.name = name.value.trim() || store.name; name.value = store.name; save(); net.hello(); },
      onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') name.blur(); },
    });
    this.el.replaceChildren(
      h('header', { class: 'cabecera' },
        h('h1', {}, 'Colosos de Cobre'),
        h('div', { class: 'cuenta' }, name, h('button', { class: 'chico', onclick: this.onSettings }, 'Opciones'))),
      this.modes(), this.sheet(), this.deck());
  }

  /* ---------------- Modos ---------------- */
  private modes() {
    const code = h('input', { class: 'codigo', placeholder: 'Código', maxLength: 4, 'aria-label': 'Código de sala', autocomplete: 'off', spellcheck: false });
    const join = () => {
      if (code.value.trim().length !== 4) { toast('El código tiene 4 letras o números.'); code.focus(); return; }
      net.hello(); net.send({ t: 'join', code: code.value });
    };
    return h('section', { class: 'modos', 'aria-label': 'Modo de juego' },
      MODE_IDS.map((id) => {
        const m = MODES[id], on = store.mode === id;
        return h('button', { class: `modo${on ? ' elegido' : ''}`, 'aria-pressed': String(on), onclick: () => { audio.chime('click'); store.mode = id; save(); this.render(); } },
          h('span', { class: 'modo-nombre' }, m.name), h('span', { class: 'modo-gente' }, m.short), on && h('span', { class: 'modo-desc' }, m.desc));
      }),
      h('button', { class: 'jugar', onclick: () => { if (!net.connected) return toast('Todavía no hay conexión con el servidor.'); net.hello(); net.send({ t: 'quick', mode: store.mode }); } }, 'Jugar'),
      h('p', { class: 'conectados' }, this.onlineText()),
      h('div', { class: 'privada' },
        h('button', { onclick: () => { net.hello(); net.send({ t: 'create', mode: store.mode, map: MAP_IDS[0], difficulty: 'normal' }); } }, 'Crear sala privada'),
        h('form', { onsubmit: (e: Event) => { e.preventDefault(); join(); } }, code, h('button', { type: 'submit' }, 'Entrar'))));
  }

  /* ---------------- Ficha ---------------- */
  private sheet() {
    const e = store.deck[this.slot], r = ROBOT_BY_ID[e.robot], a = ABILITIES[r.ability];
    const bar = (label: string, val: number, text: string) => h('div', { class: 'medida' }, h('span', {}, label), h('i', { style: `--v:${Math.round(val * 100)}%` }), h('b', {}, text));
    const mount = (m: Mount, key: string) => h('li', {}, h('span', { class: 'tecla' }, key), h('span', {}, `${WEAPONS[m.weapon].name}${m.count > 1 ? ` ×${m.count}` : ''}`), h('small', {}, `${WEAPONS[m.weapon].range} m`));
    return h('section', { class: `ficha rol-${r.role}`, 'aria-label': `Ficha de ${r.name}` },
      h('h2', {}, r.name),
      h('p', { class: 'rol' }, `${ROLE_INFO[r.role].name}. ${ROLE_INFO[r.role].desc}.`),
      h('p', { class: 'historia' }, r.desc),
      bar('Vida', r.hp / MAX_HP, fmt(r.hp)),
      bar('Velocidad', r.speed / MAX_SPEED, `${Math.round(r.speed * 3.6)} km/h`),
      bar('Daño', loadoutDps(r, r.loadouts[e.loadout]) / MAX_DPS, `${fmt(loadoutDps(r, r.loadouts[e.loadout]))} por s`),
      h('div', { class: 'habilidad' }, h('h3', {}, a.name), h('p', {}, a.desc), h('small', {}, `Vuelve a estar lista en ${String(a.cooldown).replace('.', ',')} s`)),
      h('div', { class: 'equipos', role: 'radiogroup', 'aria-label': 'Armamento' }, r.loadouts.map((l, i) =>
        h('button', {
          class: `equipo${e.loadout === i ? ' elegido' : ''}`, role: 'radio', 'aria-checked': String(e.loadout === i),
          title: `${WEAPONS[l.primary.weapon].name}: ${WEAPONS[l.primary.weapon].desc}\n${WEAPONS[l.secondary.weapon].name}: ${WEAPONS[l.secondary.weapon].desc}`,
          onclick: () => { audio.chime('click'); e.loadout = i as 0 | 1; save(); this.hangar.show(e); this.render(); },
        }, h('strong', {}, l.name), h('ul', {}, mount(l.primary, 'Izq'), mount(l.secondary, 'Der'))))));
  }

  /* ---------------- Mazo ---------------- */
  private deck() {
    const roles: Role[] = ['tanque', 'explorador', 'asalto', 'equilibrado'];
    return h('section', { class: 'mazo', 'aria-label': 'Tu mazo' },
      this.picking && h('div', { class: 'catalogo' }, roles.map((role) =>
        h('div', { class: `grupo rol-${role}` }, h('h3', {}, ROLE_INFO[role].name), h('div', {}, ROBOTS.filter((r) => r.role === role).map((r) => {
          const at = store.deck.findIndex((d) => d.robot === r.id);
          return h('button', { class: `retrato${at === this.slot ? ' elegido' : at >= 0 ? ' usado' : ''}`, title: r.desc, onclick: () => this.put(r.id) },
            h('img', { src: portraits[r.id], alt: '', draggable: false }), h('span', {}, r.name));
        }))))),
      h('div', { class: 'fila' },
        store.deck.map((d, i) => h('button', {
          class: `carta rol-${ROBOT_BY_ID[d.robot].role}${i === this.slot ? ' elegido' : ''}`, 'aria-pressed': String(i === this.slot),
          onclick: () => { audio.chime('click'); if (this.slot === i) this.picking = !this.picking; else { this.slot = i; this.hangar.show(store.deck[i]); } this.render(); },
        }, h('img', { src: portraits[d.robot], alt: '', draggable: false }), h('span', {}, ROBOT_BY_ID[d.robot].name))),
        h('button', { class: 'chico cambiar', 'aria-expanded': String(this.picking), onclick: () => { this.picking = !this.picking; this.render(); } }, this.picking ? 'Listo' : 'Cambiar robot')));
  }
  private put(id: string) {
    audio.chime('click');
    const at = store.deck.findIndex((d) => d.robot === id);
    // Si ya estaba en el mazo, los dos lugares se intercambian.
    if (at >= 0) [store.deck[at], store.deck[this.slot]] = [store.deck[this.slot], store.deck[at]];
    else store.deck[this.slot] = { robot: id, loadout: 0 };
    if (store.deck.length !== DECK_SIZE) return;
    save(); net.hello();
    this.hangar.show(store.deck[this.slot]);
    this.render();
  }
}

/* ---------------- Sala de espera ---------------- */
export function lobbyView(l: Lobby): HTMLElement {
  const m = MODES[l.mode];
  const leave = h('button', { class: 'chico', onclick: () => net.send({ t: 'leave' }) }, 'Volver al taller');
  if (l.code === null) {
    return h('main', { class: 'espera' }, h('h2', {}, m.name),
      h('p', { class: 'cuenta-atras' }, l.startsIn === null ? 'Preparando la partida' : `Empieza en ${l.startsIn}`),
      h('p', {}, l.players.length === 1 ? 'Si no entra nadie más, completamos con bots.' : `Ya son ${l.players.length}: ${l.players.map((p) => p.name).join(', ')}.`), leave);
  }
  const code = l.code;
  const choice = <T extends string>(label: string, all: readonly T[], cur: T, name: (v: T) => string, set: (v: T) => void) =>
    h('fieldset', { disabled: !l.host }, h('legend', {}, label), all.map((v) => h('button', { class: `opcion${v === cur ? ' elegido' : ''}`, 'aria-pressed': String(v === cur), onclick: () => { audio.chime('click'); set(v); } }, name(v))));
  const mine = l.players.find((p) => p.you)!;
  const col = (team: number, title: string) => h('div', { class: `equipo-lista eq${team}` }, h('h3', {}, title),
    h('ul', {}, l.players.filter((p) => !m.teams || p.team === team).map((p) => h('li', { class: p.you ? 'yo' : '' }, p.name, p.host && h('small', {}, ' creó la sala')))),
    m.teams && mine.team !== team && h('button', { class: 'chico', onclick: () => net.send({ t: 'team', team: team as 0 | 1 }) }, 'Pasarme acá'));
  return h('main', { class: 'sala' },
    h('header', {}, h('div', {}, h('p', {}, 'Pasale este código a tus amigos'), h('button', {
      class: 'codigo-grande', title: 'Copiar', onclick: () => void navigator.clipboard?.writeText(code).then(() => toast('Código copiado.'), () => toast(`El código es ${code}.`)),
    }, code)), leave),
    h('div', { class: 'equipos-sala' }, m.teams ? [col(0, 'Equipo azul'), col(1, 'Equipo rojo')] : col(0, `Jugadores, hasta ${l.slots}`)),
    h('div', { class: 'ajustes' },
      choice('Modo', MODE_IDS, l.mode, (v) => MODES[v].name, (mode) => net.send({ t: 'config', mode })),
      choice('Mapa', MAP_IDS, l.map, (v) => MAPS[v].name, (map) => net.send({ t: 'config', map })),
      choice('Lugares vacíos', ['si', 'no'] as const, l.bots ? 'si' : 'no', (v) => (v === 'si' ? 'Con bots' : 'Sin bots'), (v) => net.send({ t: 'config', bots: v === 'si' })),
      l.bots && choice('Bots', DIFFICULTIES, l.difficulty, (v) => DIFF_NAME[v], (difficulty) => net.send({ t: 'config', difficulty }))),
    l.host ? h('button', { class: 'jugar', onclick: () => net.send({ t: 'start' }) }, 'Empezar') : h('p', { class: 'cuenta-atras' }, 'Esperando que empiece quien creó la sala'));
}

/* ---------------- Opciones ---------------- */
export function settingsView(stage: Stage, o: { inMatch: boolean; close: () => void; quit: () => void }): HTMLElement {
  const Q: [Quality, string][] = [['baja', 'Liviana'], ['media', 'Media'], ['alta', 'Alta']];
  const quality = h('div', { class: 'opciones-calidad' });
  const drawQ = () => quality.replaceChildren(...Q.map(([q, n]) => h('button', {
    class: `opcion${stage.quality === q ? ' elegido' : ''}`, 'aria-pressed': String(stage.quality === q), onclick: () => { store.quality = q; save(); stage.setQuality(q); drawQ(); },
  }, n)));
  drawQ();
  const slider = (label: string, min: number, max: number, step: number, val: number, set: (v: number) => void) => {
    const i = h('input', { type: 'range', min, max, step, value: val, oninput: () => { set(Number(i.value)); save(); } });
    return h('label', { class: 'fila-opcion' }, h('span', {}, label), i);
  };
  const check = (label: string, val: boolean, set: (v: boolean) => void) => {
    const i = h('input', { type: 'checkbox', checked: val, onchange: () => { set(i.checked); save(); } });
    return h('label', { class: 'fila-opcion' }, h('span', {}, label), i);
  };
  const levels = (label: string, all: [string, number][], get: () => number, set: (v: number) => void) => {
    const box = h('div', { class: 'opciones-calidad' });
    const draw = () => box.replaceChildren(...all.map(([n, v]) => h('button', { class: `opcion${get() === v ? ' elegido' : ''}`, 'aria-pressed': String(get() === v), onclick: () => { set(v); save(); draw(); } }, n)));
    draw();
    return h('div', { class: 'fila-opcion' }, h('span', {}, label), box);
  };
  const key = (k: string, what: string) => h('div', {}, h('dt', {}, k), h('dd', {}, what));
  return h('div', { class: 'velo', onclick: (e: Event) => { if (e.target === e.currentTarget) o.close(); } },
    h('div', { class: 'opciones', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Opciones' },
      h('h2', {}, o.inMatch ? 'La partida sigue' : 'Opciones'),
      h('div', { class: 'dos' },
        h('div', {},
          h('div', { class: 'fila-opcion' }, h('span', {}, 'Calidad gráfica'), quality),
          slider('Volumen', 0, 1, 0.05, store.volume, (v) => { store.volume = v; audio.setVolume(v); }),
          slider('Sensibilidad del mouse', 0.2, 3, 0.05, store.sens, (v) => { store.sens = v; }),
          check('Invertir eje vertical', store.invert, (v) => { store.invert = v; }),
          levels('Vibración de cámara', [['No', 0], ['Poca', 0.4], ['Normal', 1]], () => store.shake, (v) => { store.shake = v; }),
          levels('Destellos', [['Suaves', 0.35], ['Normales', 1]], () => store.flashes, (v) => { store.flashes = v; })),
        h('dl', { class: 'controles' },
          key('W A S D', 'Moverte'), key('Mouse', 'Mirar y elegir a quién fijar'), key('Clic izquierdo', 'Arma principal'), key('Clic derecho', 'Arma secundaria'),
          key('Espacio', 'Habilidad'), key('E o rueda', 'Fijar otro enemigo'), key('Tab', 'Ver el marcador'), key('K (mantener)', 'Abandonar el robot'))),
      h('div', { class: 'pie' },
        h('button', { class: 'jugar', onclick: o.close }, o.inMatch ? 'Seguir jugando' : 'Listo'),
        o.inMatch && h('button', { class: 'chico', onclick: o.quit }, 'Salir de la partida'))));
}
