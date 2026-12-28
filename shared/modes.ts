export type ModeId = 'balizas' | 'todos' | 'muerte';

export interface ModeDef {
  id: ModeId;
  name: string;
  short: string;
  desc: string;
  slots: number;
  teams: boolean;
  beacons: boolean;
  /** Si es true, cada robot del mazo se usa una sola vez. */
  lives: boolean;
  /** Segundos que tarda en repararse un robot destruido (sólo sin vidas). */
  repair: number;
  time: number;
  goal: number;
}

export const MODES: Record<ModeId, ModeDef> = {
  balizas: {
    id: 'balizas', name: 'Captura la baliza', short: '5 contra 5',
    desc: 'Cinco balizas. El equipo que tiene más le va bajando la reserva al otro. Gana quien lo deja en cero.',
    slots: 10, teams: true, beacons: true, lives: true, repair: 0, time: 480, goal: 400,
  },
  muerte: {
    id: 'muerte', name: 'A muerte', short: '5 contra 5',
    desc: 'Cada robot de tu mazo es una vida. Gana el equipo que deja al otro sin robots.',
    slots: 10, teams: true, beacons: false, lives: true, repair: 0, time: 480, goal: 25,
  },
  todos: {
    id: 'todos', name: 'Todos contra todos', short: '8 jugadores',
    desc: 'Sin equipos. Los robots se reparan y vuelven. Gana quien llega primero a 10 destruidos.',
    slots: 8, teams: false, beacons: false, lives: false, repair: 22, time: 480, goal: 10,
  },
};
export const MODE_IDS = Object.keys(MODES) as ModeId[];
export const isMode = (v: unknown): v is ModeId => typeof v === 'string' && Object.hasOwn(MODES, v);
