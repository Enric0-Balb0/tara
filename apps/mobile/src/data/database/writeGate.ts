/**
 * Il cancello delle scritture personali (RNF-09b): dall'inizio della pulizia all'uscita chi chiede
 * di scrivere riceve un errore, invece di aspettare in coda e lasciare un dato sul telefono dopo
 * la cancellazione. Le scritture chieste prima sono già in coda davanti alla pulizia
 * (`transactions.ts`), che le cancella.
 */
import type { AuthChangeEvent } from '@supabase/supabase-js';

import type { SqlDatabase } from './sql';

/** Scrittura rifiutata: i dati di questo telefono si stanno cancellando. */
export class WritesClosedError extends Error {
  constructor() {
    super('Scrittura rifiutata: i dati di questo telefono si stanno cancellando');
    this.name = 'WritesClosedError';
  }
}

export interface WriteGate {
  /** Il database delle schermate: a cancello chiuso legge ma non scrive. */
  db: SqlDatabase;
  /** Lo stesso database senza cancello: solo per la pulizia e per il catalogo. */
  direct: SqlDatabase;
  /**
   * Esegue pulizia e uscita a cancello chiuso. Poi si riapre, anche dopo un errore, a meno che
   * la sessione sia finita: in quel caso resta chiuso fino al prossimo accesso, perché una
   * schermata che si sta chiudendo può ancora scrivere.
   */
  closeWhile<T>(task: () => Promise<T>): Promise<T>;
  /** Un evento di `onAuthStateChange`, da passare prima di aggiornare le schermate. */
  authChanged(event: AuthChangeEvent, signedIn: boolean): void;
  /**
   * Avvisa dopo ogni scrittura riuscita di `db`, da una schermata o dalla sincronizzazione: chi
   * dipende da molti dati (i promemoria) non deve sapere chi li cambia. Torna la funzione che
   * smette.
   */
  onWrite(listener: () => void): () => void;
}

export function writeGate(direct: SqlDatabase): WriteGate {
  let running = 0;
  let closed = false;
  /** La sessione è finita a cancello chiuso. */
  let left = false;
  /**
   * Cambia a ogni nuovo accesso: un'uscita rimasta appesa (la richiesta di rete può non finire mai)
   * non conta più per le pulizie di chi è rientrato.
   */
  let epoch = 0;

  const listeners = new Set<() => void>();

  /** Rifiuta a cancello chiuso; a scrittura riuscita avvisa. */
  const write = async <T>(task: () => Promise<T>): Promise<T> => {
    if (closed) throw new WritesClosedError();
    const result = await task();
    for (const listener of listeners) listener();
    return result;
  };

  return {
    direct,
    // Asincrone: il rifiuto è una promessa respinta, come ogni altro errore di scrittura.
    db: {
      ...direct,
      execAsync: (source) => write(() => direct.execAsync(source)),
      runAsync: (source, ...params) => write(() => direct.runAsync(source, ...params)),
      withTransactionAsync: (task) => write(() => direct.withTransactionAsync(task)),
      withExclusiveTransactionAsync: (task) =>
        write(() => direct.withExclusiveTransactionAsync(task)),
    },
    async closeWhile(task) {
      const started = epoch;
      running += 1;
      closed = true;
      try {
        return await task();
      } finally {
        if (started === epoch) {
          running -= 1;
          if (running === 0 && !left) closed = false;
        }
      }
    },
    authChanged(event, signedIn) {
      if (event === 'SIGNED_OUT') left = closed;
      else if (signedIn && left) {
        // Un accesso nuovo, non il rinnovo del token di chi sta uscendo.
        epoch += 1;
        running = 0;
        left = false;
        closed = false;
      }
    },
    onWrite(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
