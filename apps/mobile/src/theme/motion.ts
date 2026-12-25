/**
 * Movimento (docs/design.md, "Movimento e vibrazione"): ogni animazione risponde a un
 * gesto. Con il movimento ridotto del telefono restano solo dissolvenze brevi.
 */

export const durations = {
  press: 100,
  quick: 160,
  sheetIn: 240,
  sheetOut: 200,
  entry: 200,
} as const;

/** Parametri di cubic-bezier. */
export const curves = {
  standard: [0.2, 0, 0, 1],
  exit: [0.4, 0, 1, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

export const PRESS_SCALE = 0.97;

/**
 * Le righe larghe delle liste si abbassano solo dopo questo tempo: il dito appoggiato per
 * scorrere non le preme. Un tocco più rapido si vede lo stesso, al rilascio. Tasti, pulsanti e
 * pillole rispondono subito.
 */
export const ROW_PRESS_DELAY_MS = 60;

/**
 * Il foglio lasciato dal dito dopo un trascinamento: torna su o finisce di scendere partendo
 * dalla velocità del dito, senza rimbalzo, che sotto il foglio scoprirebbe la schermata.
 */
export const SHEET_SPRING = { duration: 300, dampingRatio: 1, overshootClamping: true } as const;

/** Il trascinamento del foglio parte dopo questi punti verso il basso: un tocco resta un tocco. */
export const SHEET_DRAG_START = 10;

/** Tenere fermo il dito su un alimento per questo tempo lo solleva; prima si scorre come sempre. */
export const LIFT_DELAY_MS = 350;

/** Quanto cresce un alimento sollevato; con il movimento ridotto non cresce. */
export const LIFT_SCALE = 1.02;

/** Lo spostamento oltre cui si sta trascinando: solo da lì la lista scorre vicino ai bordi. */
export const LIFT_SLOP = 8;

/** Dopo l'ultimo "−" o "+" si aspetta un altro tocco prima di rileggere la giornata. */
export const STEP_REREAD_MS = 400;

/** Dopo questo tempo uno scorrimento animato chiesto alla lista è finito (Android: 250 ms). */
export const SCROLL_SETTLE_MS = 350;

/** Una lettura più lunga di così si dice a parole; sotto, le parole lampeggerebbero. */
export const WAIT_WORDS_MS = 500;

/**
 * Attesa di durata ignota (risveglio del server, salvataggio): il tratteggio della barra
 * avanza di un passo in questo tempo, piano e a velocità costante. Con il movimento
 * ridotto resta fermo.
 */
export const INDETERMINATE_STEP_MS = 320;
