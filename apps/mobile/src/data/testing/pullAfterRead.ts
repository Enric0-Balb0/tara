import type { SqlDatabase, SqlValue } from '../database/sql';
import type { Change } from '../sync/syncApi';
import { applyRows, withApplying } from '../sync/syncApply';

/**
 * Lo stesso database, con un pull che porta `rows` subito dopo la lettura numero `nth` tra quelle
 * che contengono `read`: il momento peggiore per chi legge e poi scrive. Se quella lettura è
 * dentro una transazione il pull è solo chiesto, e aspetta in coda la sua fine come sul telefono.
 * `pulled` finisce con il pull; se la lettura non avviene non finisce mai, e il test scade.
 */
export function pullAfterRead(
  db: SqlDatabase,
  options: { read: string; nth?: number; userId: string; rows: Change[]; now: Date },
): { db: SqlDatabase; pulled: Promise<void> } {
  const { read, nth = 1, userId, rows, now } = options;
  let ask!: () => void;
  // Collegato qui, fuori da ogni transazione: il pull non parte da dentro il compito di nessuno.
  const pulled = new Promise<void>((resolve) => {
    ask = resolve;
  }).then(() =>
    withApplying(db, async (txn) => {
      await applyRows(txn, userId, rows, { now });
    }),
  );
  let seen = 0;

  function watch(conn: SqlDatabase, inTransaction: boolean): SqlDatabase {
    const afterRead = async (source: string) => {
      if (!source.includes(read)) return;
      seen += 1;
      if (seen !== nth) return;
      ask();
      if (!inTransaction) await pulled;
    };
    return {
      ...conn,
      async getAllAsync<T>(source: string, ...params: SqlValue[]) {
        const result = await conn.getAllAsync<T>(source, ...params);
        await afterRead(source);
        return result;
      },
      async getFirstAsync<T>(source: string, ...params: SqlValue[]) {
        const result = await conn.getFirstAsync<T>(source, ...params);
        await afterRead(source);
        return result;
      },
      withTransactionAsync: (task) => conn.withTransactionAsync((txn) => task(watch(txn, true))),
      withExclusiveTransactionAsync: (task) =>
        conn.withExclusiveTransactionAsync((txn) => task(watch(txn, true))),
    };
  }
  return { db: watch(db, false), pulled };
}
