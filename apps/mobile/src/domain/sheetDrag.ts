/**
 * Un foglio trascinato giù (docs/design.md, "Movimento e vibrazione"): si chiude o torna su?
 * Lo chiede il gesto al rilascio, sul thread dell'interfaccia: per questo è un worklet.
 */

/** Oltre questa parte dell'altezza il foglio si chiude anche lasciandolo da fermi. */
const CLOSE_FRACTION = 0.25;

/** Uno scatto, in punti al secondo: verso il basso chiude, verso l'alto tiene aperto. */
export const SHEET_FLICK = 500;

export interface SheetRelease {
  /** Di quanto il foglio è sceso rispetto alla sua posizione. */
  offset: number;
  /** L'altezza del foglio; 0 finché non è misurato. */
  height: number;
  /** Velocità verticale del dito, positiva verso il basso. */
  velocity: number;
}

export function sheetCloses({ offset, height, velocity }: SheetRelease): boolean {
  'worklet';
  if (offset <= 0 || height <= 0 || velocity <= -SHEET_FLICK) return false;
  return velocity >= SHEET_FLICK || offset > height * CLOSE_FRACTION;
}
