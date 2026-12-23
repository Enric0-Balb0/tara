/** Che cosa mostrare mentre si legge dal database: attesa, errore o dati. */

export type ReadView =
  /** I dati in vista sono quelli chiesti. */
  | 'data'
  /** Si legge e in vista c'è ancora la lettura prima (il giorno prima): resta, ma non ci si scrive. */
  | 'previous'
  /** Si legge da poco e non c'è niente da mostrare: né zeri né parole, che lampeggerebbero. */
  | 'blank'
  /** Si legge da troppo: le parole dell'attesa. */
  | 'waiting'
  /** Non si è riusciti a leggere ciò che si è chiesto. */
  | 'error';

export interface ReadState {
  /** Che cosa si vuole vedere: il giorno nel titolo, l'id dell'alimento. */
  wanted: string;
  /** A che cosa rispondono i dati in vista; undefined prima della prima lettura riuscita. */
  loaded: string | undefined;
  /** L'ultima lettura fallita; undefined se dopo ne è riuscita una. */
  failed: string | undefined;
  /** "Riprova" è in corso. */
  retrying: boolean;
}

/** Se si sta aspettando una lettura che cambierà ciò che si vede. */
export function isWaiting({ wanted, loaded, failed, retrying }: ReadState): boolean {
  return loaded !== wanted && (failed !== wanted || retrying);
}

/** `late`: l'attesa dura da più di `WAIT_WORDS_MS`. */
export function readView(state: ReadState, late: boolean): ReadView {
  const { wanted, loaded, failed } = state;
  // Una rilettura fallita degli stessi dati li lascia in vista: sono ancora quelli giusti.
  if (loaded === wanted) return 'data';
  if (late && isWaiting(state)) return 'waiting';
  // L'errore resta finché una lettura non riesce, anche passando a un altro giorno: al suo
  // posto riapparirebbero per un attimo i dati di prima.
  if (failed !== undefined && failed !== loaded) return 'error';
  return loaded === undefined ? 'blank' : 'previous';
}
