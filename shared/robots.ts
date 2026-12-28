import type { WeaponId } from './weapons.ts';
import { WEAPONS, sustainedDps } from './weapons.ts';
import { DECK_SIZE } from './constants.ts';

export type Role = 'tanque' | 'explorador' | 'asalto' | 'equilibrado';

/** Al sumar un robot acá, `npm run typecheck` avisa si le falta el cuerpo en client/render/robots.ts. */
export type RobotId =
  | 'bastion' | 'yunque' | 'caldera' | 'colibri' | 'espectro' | 'grillo'
  | 'estoque' | 'vigia' | 'tormenta' | 'nomada' | 'boticario' | 'pescador';

export type AbilityId =
  | 'domo' | 'pisoton' | 'coraza' | 'rafaga' | 'niebla' | 'salto'
  | 'sobrecarga' | 'marca' | 'enjambre' | 'pulso' | 'taller' | 'arpon';

export interface AbilityDef {
  id: AbilityId;
  name: string;
  desc: string;
  cooldown: number;
  duration: number;
}

export const ABILITIES: Record<AbilityId, AbilityDef> = {
  domo: { id: 'domo', name: 'Domo', cooldown: 16, duration: 6, desc: 'Un escudo que absorbe 5.500 de daño durante 6 segundos.' },
  pisoton: { id: 'pisoton', name: 'Pisotón', cooldown: 13, duration: 0, desc: 'Golpea el suelo: daña y frena a todos los enemigos a 20 metros.' },
  coraza: { id: 'coraza', name: 'Coraza', cooldown: 17, duration: 5, desc: 'Recibe la mitad del daño y se repara un 18% en 5 segundos.' },
  rafaga: { id: 'rafaga', name: 'Ráfaga', cooldown: 5.5, duration: 0.45, desc: 'Un envión en la dirección en la que te estás moviendo.' },
  niebla: { id: 'niebla', name: 'Niebla', cooldown: 15, duration: 6, desc: 'Nadie puede verte ni fijarte a más de 20 metros. Disparar no lo corta.' },
  salto: { id: 'salto', name: 'Salto', cooldown: 8, duration: 0, desc: 'Salta por encima de las paredes y cae sobre los techos bajos.' },
  sobrecarga: { id: 'sobrecarga', name: 'Sobrecarga', cooldown: 15, duration: 5, desc: 'Dispara un 45% más rápido durante 5 segundos.' },
  marca: { id: 'marca', name: 'Marca', cooldown: 13, duration: 7, desc: 'El blanco fijado recibe un 25% más de daño de todo tu equipo.' },
  enjambre: { id: 'enjambre', name: 'Enjambre', cooldown: 16, duration: 0, desc: 'Lanza 10 misiles guiados de una sola vez.' },
  pulso: { id: 'pulso', name: 'Pulso', cooldown: 16, duration: 3.5, desc: 'Los enemigos a 28 metros quedan frenados y sin habilidad.' },
  taller: { id: 'taller', name: 'Taller', cooldown: 17, duration: 6, desc: 'Vos y los aliados a 16 metros se reparan durante 6 segundos.' },
  arpon: { id: 'arpon', name: 'Arpón', cooldown: 11, duration: 0.8, desc: 'Se engancha al blanco fijado y te lleva volando hacia él.' },
};

export interface Mount { weapon: WeaponId; count: number }
export interface Loadout { name: string; primary: Mount; secondary: Mount }

export interface RobotDef {
  id: RobotId;
  name: string;
  role: Role;
  desc: string;
  hp: number;
  /** Metros por segundo. */
  speed: number;
  accel: number;
  /** Giro del torso en radianes por segundo. */
  torsoTurn: number;
  radius: number;
  height: number;
  /** Multiplicador de velocidad de captura. */
  capture: number;
  /** Multiplicador de daño de todas sus armas. Es la perilla fina de balance. */
  power: number;
  ability: AbilityId;
  loadouts: [Loadout, Loadout];
}

const L = (name: string, pw: WeaponId, pn: number, sw: WeaponId, sn: number): Loadout => ({
  name, primary: { weapon: pw, count: pn }, secondary: { weapon: sw, count: sn },
});

const TANQUE = { role: 'tanque' as const, accel: 26, torsoTurn: 1.7, capture: 1 };
const EXPLORADOR = { role: 'explorador' as const, accel: 75, torsoTurn: 4.2, capture: 1.6 };
const ASALTO = { role: 'asalto' as const, accel: 48, torsoTurn: 2.9, capture: 1 };
const EQUILIBRADO = { role: 'equilibrado' as const, accel: 44, torsoTurn: 2.7, capture: 1.15 };

export const ROBOTS: RobotDef[] = [
  {
    ...TANQUE, id: 'bastion', name: 'Bastión', hp: 20200, speed: 9.2, radius: 3.1, height: 8, power: 0.57, ability: 'domo',
    desc: 'Una puerta de fortaleza con piernas. Avanza primero y los demás caminan detrás.',
    loadouts: [L('Muralla', 'repetidora', 2, 'canon', 1), L('Portón', 'dispersor', 2, 'arco', 1)],
  },
  {
    ...TANQUE, id: 'yunque', name: 'Yunque', hp: 24200, speed: 8.6, radius: 3.3, height: 7.4, power: 0.58, ability: 'pisoton',
    desc: 'Pesado como una fundición. Donde pisa, nadie corre.',
    loadouts: [L('Forja', 'soplete', 2, 'canon', 1), L('Martillo', 'dispersor', 2, 'mortero', 1)],
  },
  {
    ...TANQUE, id: 'caldera', name: 'Caldera', hp: 18800, speed: 9.8, radius: 3.2, height: 7.6, power: 0.64, ability: 'coraza',
    desc: 'Una vieja caldera de barco que aprendió a caminar y se niega a apagarse.',
    loadouts: [L('Vapor', 'repetidora', 2, 'mortero', 1), L('Presión', 'arco', 2, 'canon', 1)],
  },
  {
    ...EXPLORADOR, id: 'colibri', name: 'Colibrí', hp: 9800, speed: 19.5, radius: 1.9, height: 5, power: 1.12, ability: 'rafaga',
    desc: 'Nunca está donde le apuntaste.',
    loadouts: [L('Picoteo', 'repetidora', 1, 'arco', 1), L('Aguijón', 'dispersor', 1, 'arco', 1)],
  },
  {
    ...EXPLORADOR, id: 'espectro', name: 'Espectro', hp: 9400, speed: 18, radius: 1.9, height: 5.8, power: 0.98, ability: 'niebla',
    desc: 'Entra sin que lo vean, toma la baliza y se va.',
    loadouts: [L('Navaja', 'dispersor', 1, 'repetidora', 1), L('Susurro', 'arco', 1, 'avispero', 1)],
  },
  {
    ...EXPLORADOR, id: 'grillo', name: 'Grillo', hp: 9900, speed: 17.8, radius: 2, height: 5.2, power: 1.02, ability: 'salto',
    desc: 'Las paredes son una sugerencia. Los techos, su casa.',
    loadouts: [L('Brinco', 'repetidora', 1, 'avispero', 1), L('Patada', 'dispersor', 1, 'dispersor', 1)],
  },
  {
    ...ASALTO, id: 'estoque', name: 'Estoque', hp: 10600, speed: 13.4, radius: 2.3, height: 6.8, power: 1.22, ability: 'sobrecarga',
    desc: 'Un duelista: gana rápido o pierde rápido.',
    loadouts: [L('Duelo', 'arco', 2, 'dispersor', 1), L('Filo', 'repetidora', 2, 'arco', 1)],
  },
  {
    ...ASALTO, id: 'vigia', name: 'Vigía', hp: 9200, speed: 12.6, radius: 2.2, height: 7.6, power: 1.04, ability: 'marca',
    desc: 'Ve todo desde lejos. Pone el dedo en un enemigo y el equipo hace el resto.',
    loadouts: [L('Catalejo', 'aguja', 2, 'repetidora', 1), L('Atalaya', 'aguja', 1, 'canon', 2)],
  },
  {
    ...ASALTO, id: 'tormenta', name: 'Tormenta', hp: 9600, speed: 12.2, radius: 2.5, height: 6.6, power: 1.05, ability: 'enjambre',
    desc: 'Una lanzadera de misiles con mal carácter.',
    loadouts: [L('Granizo', 'avispero', 2, 'repetidora', 1), L('Diluvio', 'mortero', 2, 'avispero', 1)],
  },
  {
    ...EQUILIBRADO, id: 'nomada', name: 'Nómada', hp: 14000, speed: 13.2, radius: 2.5, height: 6.8, power: 1, ability: 'pulso',
    desc: 'No es el mejor en nada, y por eso nunca está fuera de lugar.',
    loadouts: [L('Ruta', 'repetidora', 2, 'canon', 1), L('Desvío', 'arco', 2, 'avispero', 1)],
  },
  {
    ...EQUILIBRADO, id: 'boticario', name: 'Boticario', hp: 12700, speed: 13, radius: 2.5, height: 6.6, power: 0.82, ability: 'taller',
    desc: 'Lleva el taller a cuestas. Un equipo con Boticario dura el doble.',
    loadouts: [L('Consulta', 'arco', 2, 'repetidora', 1), L('Guardia', 'mortero', 1, 'repetidora', 2)],
  },
  {
    ...EQUILIBRADO, id: 'pescador', name: 'Pescador', hp: 17800, speed: 12.8, radius: 2.6, height: 6.8, power: 0.76, ability: 'arpon',
    desc: 'Si te engancha, ya es tarde para correr.',
    loadouts: [L('Anzuelo', 'dispersor', 2, 'repetidora', 1), L('Brasa', 'soplete', 2, 'repetidora', 1)],
  },
];

export const ROBOT_BY_ID: Record<string, RobotDef> = Object.fromEntries(ROBOTS.map((r) => [r.id, r]));

export const ROLE_INFO: Record<Role, { name: string; desc: string }> = {
  tanque: { name: 'Tanque', desc: 'Mucha vida, poco daño, lento' },
  explorador: { name: 'Explorador', desc: 'Muy rápido, poca vida, poco daño' },
  asalto: { name: 'Asalto', desc: 'Mucho daño, poca vida, velocidad normal' },
  equilibrado: { name: 'Equilibrado', desc: 'Un poco de todo' },
};

export interface DeckEntry { robot: string; loadout: 0 | 1 }

export const DEFAULT_DECK: DeckEntry[] = [
  { robot: 'nomada', loadout: 0 },
  { robot: 'bastion', loadout: 0 },
  { robot: 'colibri', loadout: 0 },
  { robot: 'estoque', loadout: 1 },
  { robot: 'tormenta', loadout: 0 },
];

/** Un mazo válido son 5 robots distintos. Devuelve null si no lo es. */
export function parseDeck(raw: unknown): DeckEntry[] | null {
  if (!Array.isArray(raw) || raw.length !== DECK_SIZE) return null;
  const seen = new Set<string>();
  const out: DeckEntry[] = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object' || typeof e.robot !== 'string') return null;
    if (!Object.hasOwn(ROBOT_BY_ID, e.robot) || seen.has(e.robot)) return null;
    seen.add(e.robot);
    out.push({ robot: e.robot, loadout: e.loadout === 1 ? 1 : 0 });
  }
  return out;
}

export function loadoutDps(r: RobotDef, l: Loadout): number {
  const d = (m: Mount) => sustainedDps(WEAPONS[m.weapon]) * m.count;
  return (d(l.primary) + d(l.secondary)) * r.power;
}
