/**
 * Orari dei pasti (RF-40): come si leggono da ciò che si scrive e dove va un pasto nell'elenco.
 */

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Se è un orario salvato valido, "HH:MM". */
export const isTimeOfDay = (value: unknown): value is string =>
  typeof value === 'string' && TIME.test(value);

/**
 * L'orario scritto a mano come "HH:MM": bastano le ore ("22" è 22:00) e i due punti si possono
 * saltare ("2230", "730") o sostituire con un punto. Vuoto è null, cioè nessun orario;
 * undefined se non è un orario.
 */
export function parseMealTime(text: string): string | null | undefined {
  const clean = text.replace(/\s+/g, '');
  if (clean === '') return null;
  const match = /^(\d{1,2})(?:[:.,]?(\d{2}))?$/.exec(clean) ?? /^(\d{1,2})[:.,]$/.exec(clean);
  if (match === null) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  if (hours > 23 || minutes > 59) return undefined;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

interface TimedSlot {
  id: string;
  expectedTime: string | null;
}

/**
 * L'elenco con il pasto `id` al posto del suo orario: prima del primo che viene più tardi,
 * altrimenti dopo l'ultimo con un orario. I pasti senza orario non si spostano. Se è già in
 * ordine rispetto ai vicini con un orario, o non ha un orario, l'elenco resta com'è.
 */
export function placeByTime<T extends TimedSlot>(slots: readonly T[], id: string): T[] {
  const index = slots.findIndex((slot) => slot.id === id);
  const moved = slots[index];
  const time = moved?.expectedTime ?? null;
  if (moved === undefined || time === null) return [...slots];
  const isLater = (slot: T) => slot.expectedTime !== null && slot.expectedTime > time;
  const isEarlier = (slot: T) => slot.expectedTime !== null && slot.expectedTime < time;
  if (!slots.slice(0, index).some(isLater) && !slots.slice(index + 1).some(isEarlier)) {
    return [...slots];
  }
  const others = slots.filter((slot) => slot.id !== id);
  const next = others.findIndex(isLater);
  const last = others.findLastIndex((slot) => slot.expectedTime !== null);
  const at = next >= 0 ? next : last + 1;
  return [...others.slice(0, at), moved, ...others.slice(at)];
}
