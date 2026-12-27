/**
 * Il database dell'app con la transazione esclusiva che conosce la chiave (RNF-15).
 * `withExclusiveTransactionAsync` di expo-sqlite apre una connessione nativa nuova e non le
 * passa nessuna chiave: sul database cifrato fallirebbe. Qui la connessione nuova la apre
 * chi chiama (`openConnection`) e riceve `PRAGMA key` come prima istruzione. Anche le
 * transazioni normali e le scritture singole passano da qui, in coda con quelle esclusive
 * (`transactions.ts`). Le letture vanno al database principale così come sono.
 *
 * Solo tipi strutturali: il modulo non importa expo-sqlite, così gira anche nei test in Node.
 */

import type { SqlDatabase, SqlValue } from './sql';
import { runTransaction, taskQueue } from './transactions';

/** Una connessione aperta per una transazione esclusiva (in expo-sqlite, `useNewConnection`). */
export interface KeyedConnection {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: SqlValue[]): Promise<{ changes: number }>;
  getAllAsync<T>(source: string, ...params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(source: string, ...params: SqlValue[]): Promise<T | null>;
  getFirstSync<T>(source: string, ...params: SqlValue[]): T | null;
  closeAsync(): Promise<void>;
}

/** La parte del `SQLiteDatabase` di expo-sqlite che si delega così com'è. */
export type KeyedSource = Omit<KeyedConnection, 'closeAsync'>;

export interface KeyedDatabaseOptions {
  /** `keyPragma(key)` di `dbKey.ts`; null per il database in chiaro. */
  keyPragma: string | null;
  /** Apre una connessione nuova allo stesso file, senza chiave: la mette questo modulo. */
  openConnection: () => Promise<KeyedConnection>;
}

/** Quanto aspetta un blocco ogni connessione al file, questa e la principale (`schema.ts`). */
export const BUSY_TIMEOUT_PRAGMA = 'PRAGMA busy_timeout = 5000';

/** Dentro una transazione SQLite non ne apre un'altra. */
function nestedTransaction(): Promise<never> {
  return Promise.reject(new Error('Transazione dentro una transazione: non supportata da SQLite.'));
}

/** Il `txn` di un compito: va dritto alla connessione, senza passare dalla coda. */
function transactionView(conn: KeyedSource): SqlDatabase {
  return {
    execAsync: (source) => conn.execAsync(source),
    runAsync: (source, ...params) => conn.runAsync(source, ...params),
    getAllAsync: (source, ...params) => conn.getAllAsync(source, ...params),
    getFirstAsync: (source, ...params) => conn.getFirstAsync(source, ...params),
    getFirstSync: (source, ...params) => conn.getFirstSync(source, ...params),
    withExclusiveTransactionAsync: nestedTransaction,
    withTransactionAsync: nestedTransaction,
  };
}

/**
 * Avvolge il database dell'app. La transazione esclusiva ha la semantica di expo-sqlite
 * (connessione nuova, quindi foreign_keys spento: vedi `sql.ts`): chiave, `busy_timeout`, poi
 * `runTransaction`. La connessione si chiude sempre.
 *
 * Tutte le scritture, singole o in una transazione normale o esclusiva, stanno in una coda sola:
 * una alla volta, nell'ordine in cui sono chieste. Aspettare in coda e non dentro SQLite lascia
 * libera la connessione principale (mentre si salva il catalogo le schermate leggono, anche se un
 * salvataggio è in attesa) e non ha il limite di `busy_timeout`. La coda vale per questo oggetto,
 * quindi per ogni database se ne usa uno solo alla volta.
 */
export function keyedDatabase(db: KeyedSource, options: KeyedDatabaseOptions): SqlDatabase {
  const { keyPragma, openConnection } = options;
  const inQueue = taskQueue();
  return {
    execAsync: (source) => inQueue(() => db.execAsync(source)),
    runAsync: (source, ...params) => inQueue(() => db.runAsync(source, ...params)),
    getAllAsync: (source, ...params) => db.getAllAsync(source, ...params),
    getFirstAsync: (source, ...params) => db.getFirstAsync(source, ...params),
    getFirstSync: (source, ...params) => db.getFirstSync(source, ...params),
    withTransactionAsync: (task) =>
      inQueue(() => runTransaction(db, () => task(transactionView(db)))),
    withExclusiveTransactionAsync: (task) =>
      inQueue(async () => {
        const conn = await openConnection();
        let failure: { error: unknown } | null = null;
        try {
          if (keyPragma !== null) await conn.execAsync(keyPragma);
          // Come la connessione principale (`schema.ts`): aspetta un blocco invece di fallire.
          await conn.execAsync(BUSY_TIMEOUT_PRAGMA);
          await runTransaction(conn, () => task(transactionView(conn)));
        } catch (error) {
          failure = { error };
        }
        try {
          await conn.closeAsync();
        } catch (error) {
          // Un errore di chiusura non copre quello del compito.
          if (failure === null) throw error;
        }
        if (failure !== null) throw failure.error;
      }),
  };
}
