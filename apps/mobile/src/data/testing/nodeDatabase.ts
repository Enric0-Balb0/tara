/// <reference types="node" />

import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';

import { keyedDatabase, type KeyedConnection } from '../database/keyedDatabase';
import type { SqlDatabase, SqlValue } from '../database/sql';

const OUTSIDE_TXN = 'Query sul database principale con una transazione aperta: va fatta su txn';

/**
 * Database SQLite in memoria per i test, con la stessa interfaccia di expo-sqlite; le
 * transazioni sono quelle vere dell'app (`keyedDatabase`). Sul telefono `txn` è una connessione
 * nuova: lì foreign_keys è spento e le query sul database principale restano fuori dalla
 * transazione (le scritture aspettano in coda la sua fine). Qui foreign_keys si
 * spegne per la durata della transazione e il database principale rifiuta ogni query
 * finché è aperta, anche le letture: più severo del telefono, mai più permissivo.
 *
 * Nel compito di una transazione, normale o esclusiva, rifiuta subito ogni query sul database
 * principale e ogni altra transazione: sul telefono le scritture aspetterebbero per sempre
 * (`transactions.ts`).
 */
export function openTestDatabase(): SqlDatabase {
  const sqlite = new DatabaseSync(':memory:');
  let transactionOpen = false;

  function connection(isTransaction: boolean, close: () => void): KeyedConnection {
    const guard = () => {
      if (transactionOpen && !isTransaction) throw new Error(OUTSIDE_TXN);
    };
    return {
      async execAsync(source) {
        guard();
        sqlite.exec(source);
      },
      async runAsync(source, ...params: SqlValue[]) {
        guard();
        const { changes } = sqlite.prepare(source).run(...params);
        return { changes: Number(changes) };
      },
      async getAllAsync<T>(source: string, ...params: SqlValue[]) {
        guard();
        return sqlite.prepare(source).all(...params) as T[];
      },
      async getFirstAsync<T>(source: string, ...params: SqlValue[]) {
        guard();
        return (sqlite.prepare(source).get(...params) as T | undefined) ?? null;
      },
      getFirstSync<T>(source: string, ...params: SqlValue[]) {
        guard();
        return (sqlite.prepare(source).get(...params) as T | undefined) ?? null;
      },
      async closeAsync() {
        close();
      },
    };
  }

  const db = keyedDatabase(
    connection(false, () => sqlite.close()),
    {
      keyPragma: null,
      async openConnection() {
        const { foreign_keys } = sqlite.prepare('PRAGMA foreign_keys').get() as {
          foreign_keys: number;
        };
        // La pragma non ha effetto dentro una transazione: va prima di BEGIN.
        sqlite.exec('PRAGMA foreign_keys = OFF');
        transactionOpen = true;
        return connection(true, () => {
          transactionOpen = false;
          sqlite.exec(`PRAGMA foreign_keys = ${foreign_keys}`);
        });
      },
    },
  );

  /** La transazione in cui gira il codice che chiama, anche dopo un `await`: solo in Node. */
  const around = new AsyncLocalStorage<{ open: boolean }>();

  /** Esegue `task` segnando la transazione; rifiuta se chi chiama è già dentro un'altra. */
  async function notNested(open: (inside: <T>(run: () => T) => T) => Promise<void>): Promise<void> {
    if (around.getStore()?.open) {
      throw new Error('Transazione dentro una transazione: sul telefono non partirebbe mai');
    }
    const scope = { open: true };
    try {
      await open((run) => around.run(scope, run));
    } finally {
      scope.open = false;
    }
  }

  /** Dentro un compito si usa solo `txn`: una scrittura su `db` aspetterebbe sé stessa. */
  const onTxn = () => {
    if (around.getStore()?.open) throw new Error(OUTSIDE_TXN);
  };

  return {
    async execAsync(source) {
      onTxn();
      return db.execAsync(source);
    },
    async runAsync(source, ...params) {
      onTxn();
      return db.runAsync(source, ...params);
    },
    async getAllAsync<T>(source: string, ...params: SqlValue[]) {
      onTxn();
      return db.getAllAsync<T>(source, ...params);
    },
    async getFirstAsync<T>(source: string, ...params: SqlValue[]) {
      onTxn();
      return db.getFirstAsync<T>(source, ...params);
    },
    getFirstSync<T>(source: string, ...params: SqlValue[]) {
      onTxn();
      return db.getFirstSync<T>(source, ...params);
    },
    withTransactionAsync: (task) =>
      notNested((inside) => db.withTransactionAsync((txn) => inside(() => task(txn)))),
    withExclusiveTransactionAsync: (task) =>
      notNested((inside) => db.withExclusiveTransactionAsync((txn) => inside(() => task(txn)))),
  };
}
