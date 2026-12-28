/**
 * Mapas. Se define la mitad y se refleja con una rotación de 180°, así ningún
 * equipo tiene ventaja de terreno.
 */
export type BoxKind = 'edificio' | 'muro' | 'contenedor' | 'plataforma' | 'deposito';
export interface Box { x: number; z: number; w: number; d: number; h: number; kind: BoxKind; seed: number }
export interface Ramp { x: number; z: number; w: number; d: number; h: number; dir: 0 | 1 | 2 | 3 }
export interface Point { x: number; z: number }
export interface MapDef {
  id: MapId;
  name: string;
  desc: string;
  halfX: number;
  halfZ: number;
  boxes: Box[];
  ramps: Ramp[];
  beacons: Point[];
  /** Base del equipo 0; la del 1 es el espejo. */
  spawns: [Point[], Point[]];
  ffaSpawns: Point[];
  repairs: Point[];
}
export type MapId = 'cenit' | 'fosa';

type B = [kind: BoxKind, x: number, z: number, w: number, d: number, h: number];
type R = [x: number, z: number, w: number, d: number, h: number, dir: 0 | 1 | 2 | 3];

function build(o: {
  id: MapId; name: string; desc: string; halfX: number; halfZ: number;
  center: B[]; half: B[]; ramps: R[]; beacons: [number, number][]; repairs: [number, number][];
}): MapDef {
  let seed = 1;
  const box = (b: B, s = 1): Box => ({ kind: b[0], x: b[1] * s, z: b[2] * s, w: b[3], d: b[4], h: b[5], seed: seed++ });
  const flip = { 0: 1, 1: 0, 2: 3, 3: 2 } as const;
  const both = (p: [number, number][]) => p.flatMap(([x, z]) => [{ x, z }, { x: -x, z: -z }]);
  // Detrás de la base queda lugar para que la cámara no arranque aplastada contra el muro.
  const base: Point[] = [-24, -12, 0, 12, 24].map((z) => ({ x: -(o.halfX - 16), z }));
  return {
    id: o.id, name: o.name, desc: o.desc, halfX: o.halfX, halfZ: o.halfZ,
    boxes: [...o.center.map((b) => box(b)), ...o.half.flatMap((b) => [box(b), box(b, -1)])],
    ramps: o.ramps.flatMap(([x, z, w, d, h, dir]) => [
      { x, z, w, d, h, dir }, { x: -x, z: -z, w, d, h, dir: flip[dir] },
    ]),
    beacons: o.beacons.map(([x, z]) => ({ x, z })),
    spawns: [base, base.map((p) => ({ x: -p.x, z: -p.z }))],
    ffaSpawns: [...both([[-90, 0], [-88, -56], [-86, 58], [-30, -66], [-32, 68.5], [-58, -20]])],
    repairs: both(o.repairs),
  };
}

export const MAPS: Record<MapId, MapDef> = {
  cenit: build({
    id: 'cenit', name: 'Plaza Cenit', desc: 'La ciudad alta. Calles anchas, latón y una plaza elevada en el medio.',
    halfX: 110, halfZ: 81,
    center: [['plataforma', 0, 0, 36, 30, 4.5]],
    half: [
      ['edificio', -34, 34, 20, 18, 26],
      ['edificio', -36, -32, 18, 22, 32],
      ['edificio', -68, -40, 20, 16, 24],
      ['edificio', -70, 42, 18, 20, 28],
      ['deposito', -62, 6, 9, 9, 11],
      ['muro', -78, -14, 3, 16, 7],
      ['muro', -78, 18, 3, 16, 7],
      ['muro', -9, 36, 16, 3, 7],
      ['muro', -13, 9, 5, 5, 10.5],
      ['contenedor', -14, -46, 7, 12, 6.5],
      ['contenedor', -52, 58, 12, 6, 6.5],
      ['contenedor', -50, -14, 6, 10, 6.5],
      ['contenedor', -12, 64, 7, 7, 6.5],
    ],
    ramps: [[-25.5, 0, 15, 14, 4.5, 0], [6, -21.5, 14, 13, 4.5, 2]],
    beacons: [[-54, 24], [2, -58], [0, 0], [-2, 58], [54, -24]],
    repairs: [[-22, -58], [-88, 40]],
  }),
  fosa: build({
    id: 'fosa', name: 'La Fosa', desc: 'La ciudad baja. Pasillos cerrados, pasarelas y niebla química.',
    halfX: 106, halfZ: 79,
    center: [],
    half: [
      ['edificio', -26, 22, 14, 20, 20],
      ['edificio', -30, -28, 22, 14, 24],
      ['edificio', -60, 0, 14, 18, 18],
      ['edificio', -67, 43, 22, 14, 22],
      ['edificio', -62, -46, 18, 16, 26],
      ['plataforma', -30, 56, 26, 14, 5],
      ['plataforma', -8, -47, 22, 21, 5],
      ['contenedor', -82, 24, 6, 12, 6.5],
      ['contenedor', -82, -26, 6, 12, 6.5],
      ['contenedor', -42, 4, 5, 12, 6.5],
      ['contenedor', -14, -16, 9, 6, 6.5],
      ['deposito', -44, -62, 8, 8, 12],
      ['deposito', -13, 9, 8, 8, 15],
      ['muro', -13, 30, 14, 3, 7],
      ['muro', -46, 28, 3, 12, 7],
    ],
    ramps: [[-50, 56, 14, 12, 5, 0], [-8, -29.5, 11, 14, 5, 3], [-10, 56, 14, 12, 5, 1]],
    beacons: [[-46, -14], [-8, -47], [0, 0], [8, 47], [46, 14]],
    repairs: [[-30, 56], [-86, -54]],
  }),
};

export const MAP_IDS = Object.keys(MAPS) as MapId[];
export const isMap = (v: unknown): v is MapId => typeof v === 'string' && Object.hasOwn(MAPS, v);
export const BEACON_NAMES = ['A', 'B', 'C', 'D', 'E'];
