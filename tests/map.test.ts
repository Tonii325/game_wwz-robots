import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS } from '../shared/maps.ts';
import { navFor } from '../server/nav.ts';
import { newMover, stepMover, clearLine, traceMap } from '../shared/physics.ts';
import { ROBOTS } from '../shared/robots.ts';

for (const map of Object.values(MAPS)) {
  test(`${map.name}: es simétrico para los dos equipos`, () => {
    for (const b of map.boxes) assert.ok(map.boxes.some((o) => o.x === -b.x && o.z === -b.z && o.w === b.w && o.d === b.d && o.h === b.h));
    for (const p of map.beacons) assert.ok(map.beacons.some((o) => o.x === -p.x && o.z === -p.z));
  });
  test(`${map.name}: se llega a todos los puntos desde todos lados`, () => {
    const nav = navFor(map);
    const from = [...map.spawns[0], ...map.spawns[1], ...map.ffaSpawns];
    for (const p of [...from, ...map.beacons, ...map.repairs]) assert.ok(nav.isOpen(p.x, p.z), `punto tapado ${JSON.stringify(p)}`);
    for (const a of from) for (const b of [...map.beacons, ...map.repairs]) {
      assert.ok(nav.path(a.x, a.z, b.x, b.z), `sin camino de ${JSON.stringify(a)} a ${JSON.stringify(b)}`);
    }
  });
  test(`${map.name}: el robot más ancho recorre los caminos con la física real`, () => {
    const nav = navFor(map);
    const big = ROBOTS.reduce((a, b) => (b.radius > a.radius ? b : a));
    for (const b of map.beacons) {
      const s = map.spawns[0][2];
      const m = newMover(s.x, 0, s.z);
      const path = nav.path(s.x, s.z, b.x, b.z)!;
      let t = 0;
      while (path.length && t < 90) {
        const n = path[0], dx = n.x - m.x, dz = n.z - m.z, d = Math.hypot(dx, dz);
        if (d < 2.2) { path.shift(); continue; }
        stepMover(m, big, dx / d, dz / d, map, 1 / 30);
        t += 1 / 30;
      }
      assert.ok(Math.hypot(m.x - b.x, m.z - b.z) < 6, `no llegó a (${b.x},${b.z}): quedó en ${m.x.toFixed(1)},${m.y.toFixed(1)},${m.z.toFixed(1)}`);
    }
  });
}
test('las paredes frenan los tiros y la altura los deja pasar', () => {
  const map = MAPS.cenit, e = map.boxes.find((b) => b.kind === 'edificio')!;
  assert.equal(clearLine(map, e.x - 30, 5, e.z, e.x + 30, 5, e.z), false);
  assert.ok(traceMap(map, e.x, e.h + 5, e.z, e.x, e.h - 1, e.z) < 1);
  assert.equal(clearLine(map, e.x - 12, e.h + 1, e.z, e.x + 12, e.h + 1, e.z), true);
});
