import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { DEFAULT_DECK } from '../shared/robots.ts';
import { decodeSnapshot, encodeInput } from '../shared/protocol.ts';
import type { ClientMsg, ServerMsg, Snapshot } from '../shared/protocol.ts';

const PORT = 3907;
let proc: ChildProcess;
before(async () => {
  proc = spawn(process.execPath, [fileURLToPath(new URL('../server/index.ts', import.meta.url))], { env: { ...process.env, PORT: String(PORT) } });
  await new Promise<void>((ok, bad) => { proc.stdout!.once('data', () => ok()); proc.once('exit', () => bad(new Error('el servidor no arrancó'))); });
});
const players: Player[] = [];
const timers: NodeJS.Timeout[] = [];
after(() => { timers.forEach(clearInterval); players.forEach((p) => p.ws.terminate()); proc.kill(); });

class Player {
  ws: WebSocket;
  msgs: ServerMsg[] = [];
  snap: Snapshot | null = null;
  constructor(name: string, token?: string) {
    this.ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    this.ws.binaryType = 'arraybuffer';
    players.push(this);
    this.ws.on('open', () => this.send({ t: 'hello', name, deck: DEFAULT_DECK, token }));
    this.ws.on('message', (d, bin) => { if (bin) this.snap = decodeSnapshot(d as ArrayBuffer); else this.msgs.push(JSON.parse(d.toString())); });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  last<T extends ServerMsg['t']>(t: T) { return this.msgs.findLast((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined; }
  async until<R>(f: () => R | undefined | null | false, what: string, ms = 9000): Promise<R> {
    const end = Date.now() + ms;
    for (;;) { const r = f(); if (r) return r; if (Date.now() > end) throw new Error(`se agotó la espera: ${what}`); await new Promise((k) => setTimeout(k, 15)); }
  }
}

test('dos personas en una sala privada: se ven, se mueven, y la que se cae vuelve a su lugar', async () => {
  const ana = new Player('Ana'), beto = new Player('<b>Beto</b>');
  await ana.until(() => ana.last('welcome'), 'bienvenida'); await beto.until(() => beto.last('welcome'), 'bienvenida');
  ana.send({ t: 'create', mode: 'muerte', map: 'cenit', difficulty: 'facil' });
  const code = (await ana.until(() => ana.last('lobby')?.code, 'sala'))!;
  beto.send({ t: 'join', code: 'ZZZZ' });
  await beto.until(() => beto.last('error'), 'error por código malo');
  beto.send({ t: 'join', code: code.toLowerCase() });
  await ana.until(() => ana.last('lobby')?.players.length === 2, 'segundo jugador');
  // Quien no creó la sala no puede cambiarla ni empezar.
  beto.send({ t: 'config', mode: 'todos' }); beto.send({ t: 'start' });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(ana.last('lobby')!.mode, 'muerte');
  assert.equal(ana.last('match'), undefined);
  ana.send({ t: 'start' });
  const ma = await ana.until(() => ana.last('match'), 'partida'), mb = await beto.until(() => beto.last('match'), 'partida');
  assert.notEqual(ma.you, mb.you);
  assert.equal(ma.slots.length, 10);
  assert.equal(ma.slots.filter((s) => s.bot).length, 8);
  ana.send({ t: 'deploy', slot: 0, at: -1 }); beto.send({ t: 'deploy', slot: 1, at: -1 });
  await ana.until(() => ana.snap?.self && ana.snap.robots.some((r) => r.i === mb.you), 'ver al otro');
  const x0 = ana.snap!.self!.x;
  const dir = x0 < 0 ? 1 : -1;
  let seq = 0;
  const timer = setInterval(() => ana.ws.send(encodeInput({ seq: ++seq, mx: dir, mz: 0, yaw: 0, pitch: 0, buttons: 0, target: 255 })), 33);
  timers.push(timer);
  await ana.until(() => ana.snap?.self && Math.abs(ana.snap.self.x - x0) > 6, 'moverse', 12000);
  clearInterval(timer);
  assert.ok(ana.snap!.self!.ack > 0);
  await beto.until(() => { const r = beto.snap?.robots.find((q) => q.i === ma.you); return r && Math.abs(r.x - x0) > 5; }, 'que el otro lo vea moverse');

  const token = beto.last('welcome')!.token;
  beto.ws.terminate();
  await ana.until(() => ana.last('slots')?.slots.find((s) => s.idx === mb.you)?.bot, 'bot de reemplazo');
  const again = new Player('Beto', token);
  const back = await again.until(() => again.last('match'), 'volver a la partida');
  assert.equal(back.you, mb.you);
  ana.ws.close(); again.ws.close();
});

test('sala sin bots: si alguien se va gana el otro, y no se puede entrar si no hay lugar', async () => {
  const a = new Player('A'), b = new Player('B');
  await a.until(() => a.last('welcome'), 'bienvenida'); await b.until(() => b.last('welcome'), 'bienvenida');
  a.send({ t: 'create', mode: 'muerte', map: 'cenit', difficulty: 'facil' });
  const code = (await a.until(() => a.last('lobby')?.code, 'sala'))!;
  a.send({ t: 'config', bots: false });
  a.send({ t: 'start' });
  assert.match((await a.until(() => a.last('error'), 'aviso de que falta gente')).msg, /al menos 2/);
  b.send({ t: 'join', code });
  await a.until(() => a.last('lobby')?.players.length === 2, 'segundo jugador');
  a.send({ t: 'start' });
  const m = await a.until(() => a.last('match'), 'partida');
  assert.equal(m.slots.length, 2);
  // Un tercero entra tarde: hay lugares vacíos, así que se suma.
  const c = new Player('C');
  await c.until(() => c.last('welcome'), 'bienvenida');
  c.send({ t: 'join', code });
  const mc = await c.until(() => c.last('match'), 'entrar tarde');
  assert.equal(mc.slots.length, 3);
  c.send({ t: 'leave' });
  await c.until(() => c.last('left'), 'salir');
  b.send({ t: 'leave' });
  // Con la cuenta inicial de 6 segundos cumplida, el equipo vacío pierde.
  const end = await a.until(() => a.last('end'), 'fin de partida', 12000);
  assert.equal(end.winner, m.slots.find((s) => s.idx === m.you)!.team);
  await a.until(() => a.msgs.at(-1)?.t === 'lobby' || a.last('lobby')?.players.length === 1, 'volver a la sala');
});

test('la basura no tira el servidor', async () => {
  const p = new Player('X');
  await p.until(() => p.last('welcome'), 'bienvenida');
  for (const raw of ['', '{', 'null', '[]', '{"t":"quick","mode":"__proto__"}', '{"t":"deploy","slot":-1,"at":99}', '{"t":"hello","name":{},"deck":[1,2,3,4,5]}', '{"t":"config","mode":5}', '{"t":"create"}', '{"t":"join","code":7}']) p.ws.send(raw);
  p.ws.send(Buffer.from([1, 2, 3])); p.ws.send(Buffer.alloc(11, 255));
  await new Promise((r) => setTimeout(r, 200));
  const q = new Player('Y');
  assert.ok(await q.until(() => q.last('welcome'), 'que siga vivo'));
  const res = await fetch(`http://localhost:${PORT}/..%2f..%2fpackage.json`);
  assert.notEqual(res.status, 200);
  p.ws.close(); q.ws.close();
});
