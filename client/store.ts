import { DEFAULT_DECK, parseDeck } from '../shared/robots.ts';
import type { DeckEntry } from '../shared/robots.ts';
import type { ModeId } from '../shared/modes.ts';
import { isMode } from '../shared/modes.ts';
import type { Quality } from './render/stage.ts';

interface Saved { name: string; deck: DeckEntry[]; mode: ModeId; quality: Quality | null; volume: number; sens: number; invert: boolean; /** De 0 (nada) a 1 (normal). */ shake: number; flashes: number; tips: number }
const KEY = 'colosos-v1';
const NICK = ['Chatarrero', 'Fogonera', 'Soldador', 'Relojera', 'Calderero', 'Tornera', 'Hojalatero', 'Fundidora'];

const unit = (v: unknown, d: number) => (typeof v === 'number' ? Math.min(1, Math.max(0, v)) : d);
function load(): Saved {
  const base: Saved = {
    name: `${NICK[Math.floor(Math.random() * NICK.length)]} ${10 + Math.floor(Math.random() * 90)}`,
    deck: DEFAULT_DECK.map((d) => ({ ...d })), mode: 'balizas', quality: null, volume: 0.7, sens: 1, invert: false, tips: 0,
    shake: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1, flashes: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.35 : 1,
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return {
      ...base,
      name: typeof s.name === 'string' && s.name.trim() ? s.name.slice(0, 16) : base.name,
      deck: parseDeck(s.deck) ?? base.deck,
      mode: isMode(s.mode) ? s.mode : base.mode,
      quality: s.quality && ['baja', 'media', 'alta'].includes(s.quality) ? s.quality : null,
      volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : base.volume,
      sens: typeof s.sens === 'number' ? Math.min(3, Math.max(0.2, s.sens)) : base.sens,
      tips: typeof s.tips === 'number' ? s.tips : 0,
      invert: s.invert === true, // Antes era sí o no: quien ya lo había elegido conserva su elección.
      shake: typeof s.shake === 'boolean' ? Number(s.shake) : unit(s.shake, base.shake), flashes: unit(s.flashes, base.flashes),
    };
  } catch { return base; }
}
export const store = load();
export function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* modo privado: se juega igual */ } }
