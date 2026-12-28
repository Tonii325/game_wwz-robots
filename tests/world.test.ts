import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../server/world.ts';
import type { Slot } from '../server/world.ts';
import { DEFAULT_DECK, ROBOTS, loadoutDps, parseDeck } from '../shared/robots.ts';
import type { DeckEntry } from '../shared/robots.ts';
import type { InputFrame } from '../shared/protocol.ts';
import { moveAbility, stepMover } from '../shared/physics.ts';
import { BTN_ABILITY, BTN_PRIMARY, decodeInput, decodeSnapshot, encodeInput, encodeSnapshot } from '../shared/protocol.ts';
import { NO_TARGET, TICK_RATE } from '../shared/constants.ts';

const deck = (first: string): DeckEntry[] => [{ robot: first, loadout: 0 }, ...DEFAULT_DECK.filter((d) => d.robot !== first)].slice(0, 5) as DeckEntry[];
function duel(a: string, b: string, mode: 'muerte' | 'balizas' | 'todos' = 'muerte') {
  const w = new World(mode, 'cenit', () => 0.5, 0);
  const A = w.addSlot('A', 0, false, deck(a)), B = w.addSlot('B', 1, false, deck(b));
  assert.ok(w.deploy(A, 0, -1)); assert.ok(w.deploy(B, 0, -1));
  // Frente a frente en una calle despejada.
  Object.assign(A.robot!.m, { x: -90, z: 70, y: 0 }); Object.assign(B.robot!.m, { x: -70, z: 70, y: 0 });
  A.robot!.torso = Math.PI / 2; A.robot!.protectT = B.robot!.protectT = 0; A.robot!.cooldown = B.robot!.cooldown = 0;
  return { w, A, B };
}
const run = (w: World, s: number) => { for (let i = 0; i < s * TICK_RATE; i++) w.step(); };
const press = (s: Slot, buttons: number, target = NO_TARGET, mx = 0, mz = 0) => { s.input = { ...s.input, buttons, target, mx, mz }; s.dry = -Infinity; };

test('fijar y disparar hace daño, y el daño se acredita', () => {
  const { w, A, B } = duel('nomada', 'bastion');
  press(A, BTN_PRIMARY, B.idx);
  run(w, 2);
  assert.ok(B.robot!.hp < B.robot!.def.hp);
  assert.ok(Math.abs(A.damage - (B.robot!.def.hp - B.robot!.hp)) < 1);
});
test('no se puede disparar a lo que está detrás hasta girar el torso', () => {
  const { w, A, B } = duel('bastion', 'nomada');
  A.robot!.torso = -Math.PI / 2;
  press(A, BTN_PRIMARY, B.idx);
  run(w, 0.5);
  assert.equal(B.robot!.hp, B.robot!.def.hp);
  run(w, 3);
  assert.ok(B.robot!.hp < B.robot!.def.hp);
});
test('no se puede fijar a un aliado ni mandar un blanco inexistente', () => {
  const { w, A } = duel('nomada', 'bastion');
  const C = w.addSlot('C', 0, false, deck('nomada'));
  w.deploy(C, 0, -1);
  assert.equal(w.lockedTarget(A.robot!, C.idx), null);
  assert.equal(w.lockedTarget(A.robot!, 200), null);
});
test('la niebla oculta de verdad: el servidor no manda la posición', () => {
  const { w, A, B } = duel('nomada', 'espectro');
  B.robot!.m.x = -40;
  press(B, BTN_ABILITY);
  run(w, 0.1);
  assert.ok(!w.snapshotFor(A.idx).robots.some((r) => r.i === B.idx));
  assert.ok(w.snapshotFor(B.idx).robots.some((r) => r.i === B.idx));
  B.robot!.m.x = -80;
  assert.ok(w.snapshotFor(A.idx).robots.some((r) => r.i === B.idx));
});
test('el domo absorbe y la coraza reduce a la mitad', () => {
  const { w, A, B } = duel('nomada', 'bastion');
  press(B, BTN_ABILITY); run(w, 0.1);
  w.damage(B.robot!, A.idx, 1000, 'x');
  assert.equal(B.robot!.hp, B.robot!.def.hp);
  const c = duel('nomada', 'caldera');
  c.B.robot!.corazaT = 5;
  c.w.damage(c.B.robot!, c.A.idx, 1000, 'x');
  assert.equal(c.B.robot!.def.hp - c.B.robot!.hp, 500);
});
test('todas las habilidades se lanzan sin romper nada y entran en espera', () => {
  for (const r of ROBOTS) {
    const { w, A, B } = duel(r.id, r.id === 'nomada' ? 'bastion' : 'nomada');
    press(A, BTN_ABILITY, B.idx, 1, 0);
    w.step();
    assert.ok(A.robot!.cooldown > 3, r.name);
    run(w, 3);
    for (const v of [A.robot!.m.x, A.robot!.m.y, A.robot!.m.z]) assert.ok(Number.isFinite(v), r.name);
  }
});
test('a muerte: se pierde el robot y sin robots termina la partida', () => {
  const { w, A, B } = duel('nomada', 'bastion');
  for (let i = 0; i < 5; i++) {
    if (!B.robot) { run(w, 4.2); assert.ok(w.deploy(B, i, -1)); assert.equal(w.deploy(B, 0, -1), false); }
    B.robot!.protectT = 0;
    w.damage(B.robot!, A.idx, 1e6, 'x');
  }
  assert.equal(B.out, true);
  w.step();
  assert.equal(w.result!.winner, 0);
  assert.equal(A.kills, 5);
  assert.ok(A.damage < 200000, 'el daño de más no cuenta');
});
test('todos contra todos: el robot vuelve después de repararse', () => {
  const { w, A, B } = duel('nomada', 'bastion', 'todos');
  w.damage(B.robot!, A.idx, 1e6, 'x');
  run(w, 5);
  assert.equal(w.deploy(B, 0, -1), false);
  assert.ok(w.deploy(B, 1, -1));
  run(w, 20);
  assert.equal(w.deckState(B)[0].ready, true);
});
test('balizas: el explorador captura más rápido y dos equipos se frenan', () => {
  const time = (id: string) => {
    const { w, A } = duel(id, 'bastion', 'balizas');
    const b = w.beacons[0];
    Object.assign(A.robot!.m, { x: b.x, z: b.z });
    let t = 0;
    while (b.owner !== 0 && t < 900) { w.step(); t++; }
    return t;
  };
  assert.ok(time('colibri') < time('bastion'));
  const { w, A, B } = duel('nomada', 'pescador', 'balizas');
  const b = w.beacons[0];
  Object.assign(A.robot!.m, { x: b.x - 4, z: b.z }); Object.assign(B.robot!.m, { x: b.x + 4, z: b.z });
  run(w, 5);
  assert.equal(b.progress, 0);
});
test('el mazo tiene que ser de 5 robots distintos y existentes', () => {
  assert.ok(parseDeck(DEFAULT_DECK));
  assert.equal(parseDeck(DEFAULT_DECK.slice(1)), null);
  assert.equal(parseDeck([...DEFAULT_DECK.slice(1), DEFAULT_DECK[1]]), null);
  assert.equal(parseDeck([...DEFAULT_DECK.slice(1), { robot: '__proto__', loadout: 0 }]), null);
  assert.equal(parseDeck('x'), null);
});
test('los roles cumplen lo prometido', () => {
  const avg = (role: string, f: (r: (typeof ROBOTS)[number]) => number) => {
    const l = ROBOTS.filter((r) => r.role === role);
    return l.reduce((n, r) => n + f(r), 0) / l.length;
  };
  const dps = (r: (typeof ROBOTS)[number]) => (loadoutDps(r, r.loadouts[0]) + loadoutDps(r, r.loadouts[1])) / 2;
  assert.ok(avg('tanque', (r) => r.hp) > avg('equilibrado', (r) => r.hp) && avg('equilibrado', (r) => r.hp) > avg('asalto', (r) => r.hp));
  assert.ok(avg('asalto', dps) > avg('equilibrado', dps) && avg('equilibrado', dps) > avg('tanque', dps) && avg('equilibrado', dps) > avg('explorador', dps));
  assert.ok(avg('explorador', (r) => r.speed) > avg('asalto', (r) => r.speed) && avg('asalto', (r) => r.speed) > avg('tanque', (r) => r.speed));
});
test('el protocolo binario va y vuelve igual', () => {
  const i = { seq: 65535, mx: -1, mz: 0.5, yaw: -3.1, pitch: 0.4, buttons: 7, target: 9 };
  const d = decodeInput(new DataView(encodeInput(i)))!;
  assert.ok(Math.abs(d.mz - 0.5) < 0.01 && Math.abs(d.yaw + 3.1) < 1e-3 && d.seq === 65535 && d.buttons === 7 && d.target === 9);
  assert.equal(decodeInput(new DataView(new ArrayBuffer(3))), null);
  const { w, A, B } = duel('nomada', 'bastion');
  press(A, BTN_PRIMARY, B.idx);
  run(w, 0.4);
  const s = w.snapshotFor(A.idx);
  const enc = encodeSnapshot(s);
  const o = decodeSnapshot(enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength) as ArrayBuffer);
  assert.equal(o.robots.length, 2);
  assert.ok(Math.abs(o.robots[0].x - s.robots[0].x) < 0.01);
  assert.equal(o.shots.length, s.shots.length);
  assert.ok(Math.abs(o.self!.x - A.robot!.m.x) < 1e-3);
});

/* ---------------- Entradas por la red ---------------- */
const frame = (seq: number, o: Partial<InputFrame> = {}): InputFrame => ({ seq, mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0, target: NO_TARGET, ...o });

test('las entradas se usan de a una por tick, en orden y sin repetir', () => {
  const { w, A } = duel('nomada', 'bastion');
  for (const n of [1, 2, 2, 1, 3]) w.queueInput(A.idx, frame(n));
  const used: number[] = [];
  for (let i = 0; i < 4; i++) { w.step(); used.push(A.input.seq); }
  assert.deepEqual(used, [1, 2, 3, 3]);
});
test('después de un corte se descarta lo viejo, pero no el toque de habilidad', () => {
  const { w, A } = duel('bastion', 'nomada');
  for (let n = 1; n <= 12; n++) w.queueInput(A.idx, frame(n, { buttons: n === 2 ? BTN_ABILITY : 0 }));
  assert.ok(A.queue.length <= 4);
  w.step();
  assert.ok(A.input.seq >= 9);
  assert.ok(A.robot!.shield > 0, 'el domo tenía que activarse');
});
test('si la red se corta, el robot no sigue caminando ni tirando solo', () => {
  const { w, A } = duel('nomada', 'bastion');
  w.queueInput(A.idx, frame(1, { mx: 0, mz: -1, buttons: BTN_PRIMARY }));
  run(w, 2);
  assert.equal(A.input.buttons, 0);
  assert.ok(Math.hypot(A.robot!.m.vx, A.robot!.m.vz) < 0.5);
});
test('el número de entrada da la vuelta en 65535 sin trabarse', () => {
  const { w, A } = duel('nomada', 'bastion');
  A.input.seq = 65534;
  for (const n of [65535, 0, 1]) w.queueInput(A.idx, frame(n));
  for (let i = 0; i < 3; i++) w.step();
  assert.equal(A.input.seq, 1);
});
for (const id of ['colibri', 'grillo', 'nomada']) {
  test(`${id}: lo que predice el cliente es lo que calcula el servidor`, () => {
    const { w, A, B } = duel(id, 'bastion');
    B.robot!.m.x = 80;
    const def = A.robot!.def, m = { ...A.robot!.m };
    for (let n = 1; n <= 90; n++) {
      const a = n / 14, i = frame(n, { mx: Math.sin(a), mz: Math.cos(a), yaw: a, buttons: n === 20 ? BTN_ABILITY : 0 });
      w.queueInput(A.idx, i);
      w.step();
      stepMover(m, def, i.mx, i.mz, w.map, 1 / TICK_RATE);
      if (n === 20) moveAbility(m, def.ability, i.mx, i.mz, i.yaw);
      assert.ok(Math.hypot(m.x - A.robot!.m.x, m.y - A.robot!.m.y, m.z - A.robot!.m.z) < 1e-6, `se separan en el tick ${n}`);
    }
  });
}
