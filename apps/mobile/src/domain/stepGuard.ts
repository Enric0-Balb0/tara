/**
 * Il cambio di schermata in "Obiettivo e dati personali" (RF-160): "Usa questi target" sta dove c'era
 * "Continua", e il secondo tocco di un doppio tocco salverebbe target mai visti.
 */

/** Più di un doppio tocco, meno di quanto serve a leggere la schermata nuova. */
export const STEP_SETTLE_MS = 400;

/** Se un tocco vale per la schermata in vista, cambiata in `changedAt` (null: mai). */
export function stepSettled(changedAt: number | null, now: number): boolean {
  // Un orologio spostato indietro non deve bloccare il pulsante.
  return changedAt === null || now < changedAt || now - changedAt >= STEP_SETTLE_MS;
}

/** Lo stesso controllo per un pulsante che ne sostituisce un altro nella stessa posizione. */
export function createSettle(clock: () => number = Date.now): {
  changed: () => void;
  settled: () => boolean;
} {
  let changedAt: number | null = null;
  return {
    changed: () => {
      changedAt = clock();
    },
    settled: () => stepSettled(changedAt, clock()),
  };
}
