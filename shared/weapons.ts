/**
 * Armas. Los números son POR CAÑÓN: un robot con 2 repetidoras dispara el doble.
 * El daño final es `damage * robot.power`.
 */
export type WeaponId =
  | 'repetidora' | 'arco' | 'dispersor' | 'avispero' | 'aguja' | 'canon' | 'mortero' | 'soplete';

export type ProjectileKind = 'bullet' | 'plasma' | 'pellet' | 'rocket' | 'rail' | 'shell' | 'arc' | 'flame';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  desc: string;
  kind: ProjectileKind;
  damage: number;
  /** Segundos entre disparos de un mismo cañón. */
  interval: number;
  /** Tiros por cañón antes de recargar. 0 = no recarga nunca. */
  clip: number;
  reload: number;
  range: number;
  speed: number;
  spread: number;
  pellets: number;
  splash: number;
  /** Cuánto anticipa el movimiento del blanco (0 = nada, 1 = perfecto). */
  lead: number;
  /** Radianes por segundo que puede doblar un proyectil guiado. */
  homing: number;
  color: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  repetidora: {
    id: 'repetidora', name: 'Repetidora', kind: 'bullet',
    desc: 'Fuego sostenido a media distancia. Sirve para todo.',
    damage: 40, interval: 0.14, clip: 42, reload: 2.8, range: 88, speed: 175, spread: 0.02,
    pellets: 1, splash: 0, lead: 0.85, homing: 0, color: 0xffc861,
  },
  arco: {
    id: 'arco', name: 'Arco', kind: 'plasma',
    desc: 'Descargas de plasma que no necesitan recarga.',
    damage: 118, interval: 0.52, clip: 0, reload: 0, range: 64, speed: 125, spread: 0.008,
    pellets: 1, splash: 0, lead: 0.9, homing: 0, color: 0x62e6ff,
  },
  dispersor: {
    id: 'dispersor', name: 'Dispersor', kind: 'pellet',
    desc: 'Nueve perdigones por tiro. Demoledor de cerca, inútil de lejos.',
    damage: 36, interval: 0.85, clip: 7, reload: 3, range: 44, speed: 190, spread: 0.075,
    pellets: 9, splash: 0, lead: 0.85, homing: 0, color: 0xffe08a,
  },
  avispero: {
    id: 'avispero', name: 'Avispero', kind: 'rocket',
    desc: 'Misiles que persiguen al blanco. Se esquivan con una pared.',
    damage: 250, interval: 0.4, clip: 4, reload: 4.6, range: 105, speed: 52, spread: 0.14,
    pellets: 1, splash: 5, lead: 0.5, homing: 1.9, color: 0xff7a4d,
  },
  aguja: {
    id: 'aguja', name: 'Aguja', kind: 'rail',
    desc: 'Un solo tiro muy preciso y muy lejano.',
    damage: 620, interval: 2.7, clip: 0, reload: 0, range: 145, speed: 420, spread: 0.002,
    pellets: 1, splash: 0, lead: 0.9, homing: 0, color: 0xc9a2ff,
  },
  canon: {
    id: 'canon', name: 'Cañón', kind: 'shell',
    desc: 'Proyectil explosivo que castiga a los grupos.',
    damage: 400, interval: 1.7, clip: 0, reload: 0, range: 92, speed: 105, spread: 0.008,
    pellets: 1, splash: 6.5, lead: 0.9, homing: 0, color: 0xff9d3c,
  },
  mortero: {
    id: 'mortero', name: 'Mortero', kind: 'arc',
    desc: 'Dispara por encima de las paredes. Hay que quedarse quieto para comerlo entero.',
    damage: 520, interval: 2.6, clip: 0, reload: 0, range: 115, speed: 46, spread: 0.02,
    pellets: 1, splash: 9.5, lead: 0.6, homing: 0, color: 0xffb35c,
  },
  soplete: {
    id: 'soplete', name: 'Soplete', kind: 'flame',
    desc: 'Chorro de fuego. El mayor daño del juego si llegás a tenerlos encima.',
    damage: 42, interval: 0.09, clip: 55, reload: 3, range: 27, speed: 62, spread: 0.07,
    pellets: 1, splash: 0, lead: 0.7, homing: 0, color: 0xff8a2b,
  },
};

/** Daño por segundo de un cañón contando la recarga. */
export function sustainedDps(w: WeaponDef): number {
  const perShot = w.damage * w.pellets;
  if (!w.clip) return perShot / w.interval;
  return (perShot * w.clip) / (w.clip * w.interval + w.reload);
}
