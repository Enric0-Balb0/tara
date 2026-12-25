/**
 * La geometria di una voce trascinata in un altro pasto (docs/design.md, "Trascinare un alimento"):
 * il pasto sotto il dito e lo scorrimento vicino ai bordi. Gira a ogni fotogramma sul thread
 * dell'interfaccia: per questo sono worklet.
 */

/** Un pasto su cui si può lasciare, nelle coordinate del contenuto della lista. */
export interface MealBand {
  id: string;
  top: number;
  bottom: number;
}

/** Il riquadro in cui si vede la lista, nelle stesse coordinate del dito. */
export interface ListView {
  top: number;
  height: number;
}

/** Quanto ci si può allontanare dal primo e dall'ultimo pasto senza uscirne. */
export const DROP_REACH = 12;

/** Vicino a un bordo della lista, entro questi punti, la lista scorre. */
export const EDGE_ZONE = 72;

/** La velocità sul bordo, in punti al secondo. */
export const EDGE_SPEED = 720;

/** Il fotogramma più lungo che conta: dopo un blocco la lista non deve saltare. */
const MAX_FRAME_MS = 32;

/** Il pasto in cui finirebbe la voce lasciandola adesso; null fuori, o nel suo stesso pasto. */
export function dropMeal(input: {
  finger: number;
  offset: number;
  view: ListView;
  bands: readonly MealBand[];
  own: string | null;
}): string | null {
  'worklet';
  const { finger, offset, view, bands, own } = input;
  if (finger < view.top || finger > view.top + view.height) return null;
  const at = finger - view.top + offset;
  let nearest: string | null = null;
  let distance = DROP_REACH;
  for (const band of bands) {
    const away = Math.max(band.top - at, at - band.bottom, 0);
    if (nearest === null ? away <= distance : away < distance) {
      nearest = band.id;
      distance = away;
    }
  }
  return nearest === own ? null : nearest;
}

/** Quanto in fretta scorre la lista, negativa verso l'alto: cresce piano entrando nella zona. */
export function edgeSpeed(finger: number, { top, height }: ListView): number {
  'worklet';
  if (height <= 0) return 0;
  const zone = Math.min(EDGE_ZONE, height / 4);
  const up = Math.min(1, Math.max(0, (top + zone - finger) / zone));
  const down = Math.min(1, Math.max(0, (finger - (top + height - zone)) / zone));
  if (up === 0 && down === 0) return 0;
  return EDGE_SPEED * (down * down - up * up);
}

/** Dove sta la lista dopo `elapsed` millisecondi a quella velocità, senza uscire dal contenuto. */
export function scrolledTo(input: {
  offset: number;
  speed: number;
  elapsed: number;
  max: number;
}): number {
  'worklet';
  const { offset, speed, elapsed, max } = input;
  const next = offset + (speed * Math.min(elapsed, MAX_FRAME_MS)) / 1000;
  return Math.max(0, Math.min(next, Math.max(0, max)));
}

/**
 * Dove si posa la copia, sullo schermo, e se la riga lì si vede. Una riga fuori dalla vista non si
 * insegue: la copia si ferma appena oltre il bordo da quella parte.
 */
export function restingPlace(input: {
  /** Il bordo alto della riga, nelle coordinate del contenuto. */
  at: number;
  offset: number;
  view: ListView;
  /** L'altezza minima di una riga. */
  row: number;
}): { to: number; seen: boolean } {
  'worklet';
  const { at, offset, view, row } = input;
  const there = view.top + at - offset;
  const to = Math.max(view.top - row, Math.min(there, view.top + view.height));
  return { to, seen: to === there };
}

/** Vero se le stesse voci sono negli stessi pasti, nello stesso ordine. */
export function samePlaces(
  before: readonly { id: string; mealSlotId: string }[],
  after: readonly { id: string; mealSlotId: string }[],
): boolean {
  return (
    before.length === after.length &&
    before.every(({ id, mealSlotId }, index) => {
      const entry = after[index];
      return entry?.id === id && entry.mealSlotId === mealSlotId;
    })
  );
}
