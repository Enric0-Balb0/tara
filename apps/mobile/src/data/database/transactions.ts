/**
 * Le transazioni dell'app sopra una connessione SQLite e la coda delle scritture: usate da
 * `keyedDatabase` sul telefono e, tramite quello, dal database dei test.
 */

import type { SqlDatabase } from './sql';

/** Oltre questo tempo una scrittura o una transazione aperta è un guasto, non lentezza. */
export const STUCK_MS = 30_000;

type Executor = Pick<SqlDatabase, 'execAsync'>;

/**
 * `BEGIN IMMEDIATE`, compito, `COMMIT`; se qualcosa fallisce `ROLLBACK` e l'errore originale.
 *
 * `IMMEDIATE` prende subito il diritto di scrivere, ed è lì che vale `busy_timeout`: chi trova
 * un'altra scrittura aspetta. Con il `BEGIN` semplice un compito che prima legge e poi scrive
 * fallirebbe all'istante con "database is locked", perché SQLite non aspetta quando una
 * transazione di lettura diventa di scrittura. Tra le scritture dell'app ci pensa già
 * `taskQueue`: qui restano le altre connessioni al file.
 */
export async function runTransaction(conn: Executor, task: () => Promise<void>): Promise<void> {
  // Fuori dal try: se non si apre non c'è niente da annullare, e il compito non parte.
  await conn.execAsync('BEGIN IMMEDIATE');
  try {
    await task();
    await conn.execAsync('COMMIT');
  } catch (error) {
    try {
      await conn.execAsync('ROLLBACK');
    } catch {
      // SQLite può aver già annullato la transazione: conta l'errore originale.
    }
    throw error;
  }
}

/**
 * Una coda: un compito alla volta, nell'ordine in cui sono chiesti. Uno che fallisce non ferma
 * i successivi.
 *
 * Un compito messo in coda da dentro un altro, e aspettato, non parte mai: aspetta che finisca
 * quello che lo contiene. In JavaScript non c'è un modo affidabile di distinguerlo da uno
 * chiesto altrove nello stesso momento, quindi sul telefono una transazione annidata, o una
 * scrittura sul database invece che su `txn`, non si riconosce; il database dei test
 * (`data/testing/nodeDatabase.ts`) invece la rifiuta subito. Un compito aperto troppo a lungo si
 * scrive nei log, senza interromperlo.
 */
export function taskQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const current = last.then(async () => {
      const timer = setTimeout(
        () => console.error('Scrittura aperta da troppo tempo: i salvataggi sono in attesa'),
        STUCK_MS,
      );
      try {
        return await task();
      } finally {
        clearTimeout(timer);
      }
    });
    last = current.catch(() => undefined);
    return current;
  };
}
