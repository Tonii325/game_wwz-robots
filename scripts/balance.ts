/**
 * Informe de balance: juega muchas partidas entre bots, en paralelo, y muestra
 * cómo rinde cada robot. Uso: npm run balance -- [partidas por modo y mapa] [modo] [mapa] [semilla]
 * Para saber si un mapa es parejo hacen falta unas 400: con 60, un 60/40 puede ser azar.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { World } from '../server/world.ts';
import { Bot, botDeck } from '../server/bots.ts';
import { DT } from '../shared/constants.ts';
import { MODE_IDS } from '../shared/modes.ts';
import type { ModeId } from '../shared/modes.ts';
import { MAP_IDS } from '../shared/maps.ts';
import type { MapId } from '../shared/maps.ts';
import { ROBOTS } from '../shared/robots.ts';

interface Job { mode: ModeId; map: MapId; seed: number }
interface Out { mode: ModeId; map: MapId; winner: number; time: number; reason: string; ms: number; ticks: number; stats: [string, { dmg: number; kills: number; deaths: number; alive: number }][]; caps: number }

export function mulberry(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function play(j: Job): Out {
  const rng = mulberry(j.seed);
  const w = new World(j.mode, j.map, rng, 0);
  const bots = Array.from({ length: w.mode.slots }, (_, i) => {
    w.addSlot(`b${i}`, i % 2, true, botDeck(rng));
    return new Bot(w, 'dificil');
  });
  const t0 = performance.now();
  while (!w.result && w.tick < 30 * 600) {
    w.slots.forEach((s, i) => bots[i].update(w, s, DT));
    w.step();
  }
  return {
    mode: j.mode, map: j.map, winner: w.result?.winner ?? -9, time: w.time, reason: w.result?.reason ?? '?', ms: performance.now() - t0, ticks: w.tick,
    stats: [...w.stats], caps: w.slots.reduce((n, s) => n + s.captures, 0),
  };
}

if (isMainThread) {
  const n = Number(process.argv[2]) || 24;
  const [, , , onlyMode, onlyMap, base] = process.argv;
  const modes = MODE_IDS.filter((m) => !onlyMode || m === onlyMode), maps = MAP_IDS.filter((m) => !onlyMap || m === onlyMap);
  const jobs: Job[] = [];
  for (let i = 0; i < n; i++) for (const mode of modes) for (const map of maps) jobs.push({ mode, map, seed: (Number(base) || 0) * 1_000_003 + jobs.length * 7919 + 1 });
  // Se dejan núcleos libres para no trabar la máquina.
  const threads = Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)));
  const res = (await Promise.all(Array.from({ length: threads }, (_, k) => new Promise<Out[]>((ok, bad) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: jobs.filter((_, i) => i % threads === k) });
    wk.once('message', ok); wk.once('error', bad);
  })))).flat();
  for (const mode of modes) for (const map of maps) {
    const r = res.filter((x) => x.mode === mode && x.map === map);
    const avg = (f: (o: Out) => number) => r.reduce((a, x) => a + f(x), 0) / r.length;
    console.log(`${mode}/${map}`.padEnd(16), `duración ${(avg((x) => x.time) / 60).toFixed(1)} min`,
      mode === 'todos' ? '' : `gana azul ${(avg((x) => +(x.winner === 0)) * 100).toFixed(0)}% rojo ${(avg((x) => +(x.winner === 1)) * 100).toFixed(0)}%`,
      `capturas ${avg((x) => x.caps).toFixed(0)}`, `sin robots ${(avg((x) => +(x.reason === 'robots')) * 100).toFixed(0)}%`, `por tiempo ${(avg((x) => +(x.reason === 'tiempo')) * 100).toFixed(0)}%`,
      `${(avg((x) => x.ms / x.ticks) * 1000).toFixed(0)} µs/tick`);
  }
  console.log('\nrobot        rol          daño/min  destr./caída  vida media(s)');
  const all = ROBOTS.map((d) => {
    const t = { dmg: 0, kills: 0, deaths: 0, alive: 0 };
    for (const x of res) for (const [id, s] of x.stats) if (id === d.id) { t.dmg += s.dmg; t.kills += s.kills; t.deaths += s.deaths; t.alive += s.alive; }
    return { d, t };
  });
  for (const { d, t } of all) {
    console.log(d.name.padEnd(12), d.role.padEnd(12), (t.dmg / (t.alive / 60)).toFixed(0).padStart(8), (t.kills / t.deaths).toFixed(2).padStart(13), (t.alive / t.deaths).toFixed(0).padStart(14));
  }
} else {
  parentPort!.postMessage((workerData as Job[]).map(play));
}
