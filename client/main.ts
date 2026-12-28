import '@fontsource-variable/grenze-gotisch';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/alegreya-sans/800.css';
import './style.css';
import { audio } from './audio.ts';
import { Battle } from './battle.ts';
import { Input } from './input.ts';
import { net } from './net.ts';
import { Hangar } from './render/hangar.ts';
import { Stage } from './render/stage.ts';
import type { Quality } from './render/stage.ts';
import { store } from './store.ts';
import { h, installBrushes, toast } from './ui/dom.ts';
import { Hud, endView } from './ui/hud.ts';
import { Menu, lobbyView, settingsView } from './ui/menu.ts';
import type { Lobby } from './ui/menu.ts';
import { makePortraits } from './ui/portraits.ts';

const ui = document.getElementById('ui')!;

function guessQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): Quality {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (/swiftshader|llvmpipe|basic render|intel(?!.*arc)/i.test(name)) return 'baja';
  return /rtx|radeon rx [5-9]|apple m[1-9]|arc/i.test(name) ? 'alta' : 'media';
}

async function boot() {
  let stage: Stage;
  try { stage = new Stage(document.getElementById('lienzo')!); } catch {
    ui.replaceChildren(h('main', { class: 'espera' }, h('h2', {}, 'No se pudieron iniciar los gráficos'), h('p', {}, 'El juego necesita WebGL 2. Activá la aceleración por hardware en el navegador, o probá con Chrome, Edge o Firefox actualizados.')));
    return;
  }
  installBrushes();
  await Promise.all([document.fonts.load('700 20px "Grenze Gotisch Variable"'), document.fonts.load('700 16px "Alegreya Sans"'), document.fonts.load('800 16px "Alegreya Sans"')]).catch(() => {});
  stage.setQuality(store.quality ?? guessQuality(stage.renderer.getContext()));
  audio.setVolume(store.volume);
  makePortraits(stage);
  const hangar = new Hangar(stage);
  const input = new Input(stage.renderer.domElement);
  const menu = new Menu(hangar, () => openSettings());

  let battle: Battle | null = null;
  let hud: Hud | null = null;
  let lobby: Lobby | null = null;
  let settings: HTMLElement | null = null;
  let openedAt = 0;
  let end: HTMLElement | null = null;

  const refresh = () => { input.active = !!battle && !battle.ended && !settings && !hud?.deployOpen; document.body.classList.toggle('en-batalla', !!battle && !battle.ended); };
  const closeBattle = () => { hud?.dispose(); battle?.dispose(); hud = null; battle = null; end = null; input.release(); };
  const showMenu = () => { closeBattle(); lobby = null; hangar.enter(); menu.render(); ui.replaceChildren(menu.el); refresh(); };
  const showLobby = () => { if (battle) { closeBattle(); hangar.enter(); } if (lobby) ui.replaceChildren(lobbyView(lobby)); refresh(); };
  function closeSettings(capture = true) {
    settings?.remove(); settings = null; refresh();
    if (capture && input.active) input.capture();
  }
  function openSettings() {
    if (settings) return;
    settings = settingsView(stage, { inMatch: !!battle && !battle.ended, close: () => closeSettings(), quit: () => { closeSettings(false); net.send({ t: 'leave' }); } });
    ui.append(settings);
    openedAt = performance.now();
    input.release(); refresh();
    settings.querySelector<HTMLElement>('.jugar')?.focus();
  }
  input.onRelease = () => { if (battle && !battle.ended && !hud?.deployOpen) openSettings(); };

  net.onStatus = (up) => {
    document.body.classList.toggle('sin-red', !up);
    if (!up && battle) toast('Se cortó la conexión. Estamos tratando de volver a la partida.');
    menu.setOnline(0);
  };
  net.onSnapshot = (s) => battle?.snapshot(s);
  net.onMessage = (m) => {
    switch (m.t) {
      case 'welcome':
        menu.setOnline(m.online);
        // Si volvimos y la partida ya no está, el servidor no manda nada más.
        if (battle || lobby) setTimeout(() => { if (net.connected && performance.now() - lastWord > 1500) { toast('La partida terminó mientras no estabas.'); showMenu(); } }, 1600);
        break;
      case 'online': menu.setOnline(m.n); break;
      case 'error': toast(m.msg); break;
      case 'lobby': lobby = m; if (!end) showLobby(); break;
      case 'left': showMenu(); break;
      case 'match': {
        closeBattle();
        closeSettings(false);
        lobby = null;
        battle = new Battle(m, stage, input);
        hud = new Hud(battle, stage);
        hud.onDeployShown = (open) => { if (open) input.release(); refresh(); if (!open && input.active) input.capture(); };
        ui.replaceChildren(hud.el);
        refresh();
        break;
      }
      case 'slots': battle?.setSlots(m.slots); break;
      case 'spawn': battle?.spawn(m); break;
      case 'kill': battle?.kill(m.v, m.k); hud?.kill(m.v, m.k, m.how); break;
      case 'cast': battle?.cast(m.i, m.ability, m.target); break;
      case 'capture': hud?.capture(m.b, m.team); break;
      case 'repair': { const u = battle?.units.get(m.i); if (u) { audio.ability('taller', u); battle!.fx.wave(u.x, u.y, u.z, 6, 0x8dffb0); } break; }
      case 'state': battle?.setState(m.s); break;
      case 'deck': hud?.setDeck(m); refresh(); break;
      case 'end':
        if (!battle || !hud) break;
        battle.setState(m.state);
        battle.ended = true;
        closeSettings(false); input.release(); refresh();
        audio.chime(m.winner === battle.team ? 'gana' : 'pierde');
        end = endView(battle, m, { again: () => { end = null; showLobby(); }, leave: () => net.send({ t: 'leave' }), label: 'Volver a la sala' });
        hud.el.classList.add('terminada');
        ui.append(end);
        break;
    }
  };
  let lastWord = performance.now();
  const word = net.onSnapshot, talk = net.onMessage;
  net.onSnapshot = (s) => { lastWord = performance.now(); word(s); };
  net.onMessage = (m) => { if (m.t !== 'welcome' && m.t !== 'online') lastWord = performance.now(); talk(m); };

  addEventListener('pointerdown', () => audio.unlock());
  addEventListener('keydown', (e) => {
    audio.unlock();
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    // Al soltar el mouse con Escape, algunos navegadores mandan además la tecla.
    if (e.code === 'Escape' && performance.now() - openedAt > 250) { if (settings) closeSettings(); else if (battle && !battle.ended) openSettings(); else if (!battle) openSettings(); }
    if (/^Digit[1-5]$/.test(e.code)) hud?.quickDeploy(Number(e.code[5]) - 1);
  });

  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000, dt = Math.min(0.1, Math.max(0.0001, raw)), t = now / 1000;
    last = now;
    if (battle) {
      battle.update(dt, t);
      hud?.update(dt, { scoreboard: input.scoreboard, eject: input.held('KeyK') });
    } else hangar.update(dt, t);
    stage.render(t);
    stage.watch(raw);
  };
  showMenu();
  if (!matchMedia('(any-pointer: fine)').matches) toast('Por ahora se juega con teclado y mouse. Abrilo en una computadora.');
  net.start();
  document.body.classList.add('listo');
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) {
    const ctx = { stage, input, net, get battle() { return battle; } };
    Object.assign(window, { __juego: ctx });
    (await import('./dev/pruebas.ts')).installRange(ctx);
  }
}
void boot();
