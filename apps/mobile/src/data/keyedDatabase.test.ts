/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { SQLiteDatabase } from 'expo-sqlite';
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';

import { catalogInfo, replaceCatalog } from './catalogStore';
import { keyPragma } from './dbKey';
import { keyedDatabase, type KeyedConnection, type KeyedSource } from './keyedDatabase';
import { initDatabase } from './schema';
import type { SqlValue } from './sql';
import { snapshotText } from './testing/snapshot';

// Chiave finta a bassa entropia: valida per la forma, e gitleaks non la scambia per un segreto.
const KEY = 'ab12'.repeat(16);
const PRAGMA = keyPragma(KEY);
/** Come in `schema.ts`: la connessione della transazione aspetta la principale. */
const BUSY = 'PRAGMA busy_timeout = 5000';

/** Una connessione finta che registra le istruzioni; `failOn` fa fallire quelle che combaciano. */
function fakeConnection(log: string[], failOn: (source: string) => boolean = () => false) {
  const conn: KeyedConnection & { closed: boolean } = {
    closed: false,
    async execAsync(source) {
      log.push(source);
      if (failOn(source)) throw new Error(`fallita: ${source}`);
    },
    async runAsync(source, ...params) {
      log.push(`${source} ${JSON.stringify(params)}`);
      return { changes: 1 };
    },
    async getAllAsync<T>(source: string) {
      log.push(source);
      return [] as T[];
    },
    async getFirstAsync<T>(source: string) {
      log.push(source);
      return null as T | null;
    },
    getFirstSync<T>(source: string) {
      log.push(source);
      return null as T | null;
    },
    async closeAsync() {
      log.push('close');
      conn.closed = true;
    },
  };
  return conn;
}

/** Il database principale finto: ogni metodo restituisce un valore riconoscibile. */
function fakeSource(log: string[]): KeyedSource {
  return {
    async execAsync(source) {
      log.push(`exec ${source}`);
    },
    async runAsync(source, ...params) {
      log.push(`run ${source} ${JSON.stringify(params)}`);
      return { changes: 7 };
    },
    async getAllAsync<T>(source: string, ...params: SqlValue[]) {
      log.push(`all ${source} ${JSON.stringify(params)}`);
      return [{ all: true }] as T[];
    },
    async getFirstAsync<T>(source: string, ...params: SqlValue[]) {
      log.push(`first ${source} ${JSON.stringify(params)}`);
      return { first: true } as T;
    },
    getFirstSync<T>(source: string, ...params: SqlValue[]) {
      log.push(`sync ${source} ${JSON.stringify(params)}`);
      return { sync: true } as T;
    },
    async withTransactionAsync(task) {
      log.push('BEGIN main');
      await task();
      log.push('COMMIT main');
    },
  };
}

describe('keyedDatabase', () => {
  it('il database di expo-sqlite soddisfa i tipi attesi (lo verifica il typecheck)', () => {
    expectTypeOf<SQLiteDatabase>().toExtend<KeyedSource>();
    expectTypeOf<SQLiteDatabase>().toExtend<KeyedConnection>();
  });

  it('delega al database principale tutto tranne la transazione esclusiva', async () => {
    const log: string[] = [];
    let opened = 0;
    const db = keyedDatabase(fakeSource(log), {
      keyPragma: PRAGMA,
      openConnection: async () => {
        opened++;
        return fakeConnection([]);
      },
    });
    await db.execAsync('E');
    expect(await db.runAsync('R', 1, 'a', null)).toEqual({ changes: 7 });
    expect(await db.getAllAsync('A', 2)).toEqual([{ all: true }]);
    expect(await db.getFirstAsync('F', 3)).toEqual({ first: true });
    expect(db.getFirstSync('S', 4)).toEqual({ sync: true });
    await db.withTransactionAsync(async () => {
      await db.execAsync('IN');
    });
    expect(log).toEqual([
      'exec E',
      'run R [1,"a",null]',
      'all A [2]',
      'first F [3]',
      'sync S [4]',
      'BEGIN main',
      'exec IN',
      'COMMIT main',
    ]);
    expect(opened).toBe(0);
  });

  it('la transazione esclusiva gira su una connessione nuova, con la chiave per prima e poi busy_timeout', async () => {
    const main: string[] = [];
    const txnLog: string[] = [];
    const conn = fakeConnection(txnLog);
    const db = keyedDatabase(fakeSource(main), {
      keyPragma: PRAGMA,
      openConnection: async () => conn,
    });
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync('DELETE FROM food');
      await txn.runAsync('INSERT INTO food VALUES (?)', 'f1');
      await txn.getAllAsync('SELECT 1');
      await txn.getFirstAsync('SELECT 2');
      txn.getFirstSync('SELECT 3');
    });
    expect(txnLog).toEqual([
      PRAGMA,
      BUSY,
      'BEGIN',
      'DELETE FROM food',
      'INSERT INTO food VALUES (?) ["f1"]',
      'SELECT 1',
      'SELECT 2',
      'SELECT 3',
      'COMMIT',
      'close',
    ]);
    expect(conn.closed).toBe(true);
    expect(main).toEqual([]);
  });

  it('senza chiave nessuna PRAGMA key sulla connessione nuova', async () => {
    const txnLog: string[] = [];
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: null,
      openConnection: async () => fakeConnection(txnLog),
    });
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync('UPDATE x SET y = 1');
    });
    expect(txnLog).toEqual([BUSY, 'BEGIN', 'UPDATE x SET y = 1', 'COMMIT', 'close']);
  });

  it("se il compito fallisce: ROLLBACK, chiusura e l'errore originale", async () => {
    const txnLog: string[] = [];
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: PRAGMA,
      openConnection: async () => fakeConnection(txnLog),
    });
    const original = new Error('snapshot rotto');
    await expect(
      db.withExclusiveTransactionAsync(async (txn) => {
        await txn.execAsync('DELETE FROM food');
        throw original;
      }),
    ).rejects.toBe(original);
    expect(txnLog).toEqual([PRAGMA, BUSY, 'BEGIN', 'DELETE FROM food', 'ROLLBACK', 'close']);
  });

  it("anche se ROLLBACK fallisce arriva l'errore originale, e la connessione si chiude", async () => {
    const txnLog: string[] = [];
    const conn = fakeConnection(txnLog, (s) => s === 'ROLLBACK');
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: PRAGMA,
      openConnection: async () => conn,
    });
    const original = new Error('compito fallito');
    await expect(
      db.withExclusiveTransactionAsync(async () => {
        throw original;
      }),
    ).rejects.toBe(original);
    expect(txnLog).toEqual([PRAGMA, BUSY, 'BEGIN', 'ROLLBACK', 'close']);
    expect(conn.closed).toBe(true);
  });

  it('se COMMIT fallisce la connessione si chiude e arriva il suo errore', async () => {
    const txnLog: string[] = [];
    const conn = fakeConnection(txnLog, (s) => s === 'COMMIT');
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: null,
      openConnection: async () => conn,
    });
    await expect(db.withExclusiveTransactionAsync(async () => {})).rejects.toThrow(
      'fallita: COMMIT',
    );
    expect(txnLog).toEqual([BUSY, 'BEGIN', 'COMMIT', 'ROLLBACK', 'close']);
    expect(conn.closed).toBe(true);
  });

  it('se la chiave non apre la connessione: ROLLBACK tentato, chiusura, errore', async () => {
    const txnLog: string[] = [];
    const conn = fakeConnection(txnLog, (s) => s === PRAGMA || s === 'ROLLBACK');
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: PRAGMA,
      openConnection: async () => conn,
    });
    let ran = false;
    await expect(
      db.withExclusiveTransactionAsync(async () => {
        ran = true;
      }),
    ).rejects.toThrow(/fallita: PRAGMA key/);
    expect(ran).toBe(false);
    expect(conn.closed).toBe(true);
  });

  it("un errore di chiusura non copre l'errore del compito", async () => {
    const conn = fakeConnection([]);
    conn.closeAsync = () => Promise.reject(new Error('close fallita'));
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: null,
      openConnection: async () => conn,
    });
    const original = new Error('compito fallito');
    await expect(
      db.withExclusiveTransactionAsync(async () => {
        throw original;
      }),
    ).rejects.toBe(original);
  });

  it('senza errori del compito, un errore di chiusura arriva al chiamante', async () => {
    const conn = fakeConnection([]);
    conn.closeAsync = () => Promise.reject(new Error('close fallita'));
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: null,
      openConnection: async () => conn,
    });
    await expect(db.withExclusiveTransactionAsync(async () => {})).rejects.toThrow(
      'close fallita',
    );
  });

  it("se la connessione nuova non si apre arriva l'errore e il compito non parte", async () => {
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: PRAGMA,
      openConnection: () => Promise.reject(new Error('apertura fallita')),
    });
    let ran = false;
    await expect(
      db.withExclusiveTransactionAsync(async () => {
        ran = true;
      }),
    ).rejects.toThrow('apertura fallita');
    expect(ran).toBe(false);
  });

  it('dentro la transazione esclusiva non si apre una seconda transazione', async () => {
    const db = keyedDatabase(fakeSource([]), {
      keyPragma: null,
      openConnection: async () => fakeConnection([]),
    });
    await expect(
      db.withExclusiveTransactionAsync(async (txn) => {
        await txn.withTransactionAsync(async () => {});
      }),
    ).rejects.toThrow(/transazione/);
    await expect(
      db.withExclusiveTransactionAsync(async (txn) => {
        await txn.withExclusiveTransactionAsync(async () => {});
      }),
    ).rejects.toThrow(/transazione/);
  });
});

describe('keyedDatabase su file veri (node:sqlite)', () => {
  let dir: string | null = null;
  const open: DatabaseSync[] = [];

  afterEach(() => {
    for (const sqlite of open.splice(0)) if (sqlite.isOpen) sqlite.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  /** Una connessione node:sqlite con la forma di quelle di expo-sqlite. */
  function connection(path: string): KeyedConnection & Pick<KeyedSource, 'withTransactionAsync'> {
    const sqlite = new DatabaseSync(path);
    open.push(sqlite);
    return {
      async execAsync(source) {
        sqlite.exec(source);
      },
      async runAsync(source, ...params) {
        return { changes: Number(sqlite.prepare(source).run(...params).changes) };
      },
      async getAllAsync<T>(source: string, ...params: SqlValue[]) {
        return sqlite.prepare(source).all(...params) as T[];
      },
      async getFirstAsync<T>(source: string, ...params: SqlValue[]) {
        return (sqlite.prepare(source).get(...params) as T | undefined) ?? null;
      },
      getFirstSync<T>(source: string, ...params: SqlValue[]) {
        return (sqlite.prepare(source).get(...params) as T | undefined) ?? null;
      },
      async withTransactionAsync(task) {
        sqlite.exec('BEGIN');
        try {
          await task();
          sqlite.exec('COMMIT');
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      },
      async closeAsync() {
        sqlite.close();
      },
    };
  }

  it('migrazioni e sostituzione del catalogo sulla connessione nuova si vedono dalla principale', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tara-keyed-'));
    const path = join(dir, 'tara.db');
    let connections = 0;
    const db = keyedDatabase(connection(path), {
      // node:sqlite non ha SQLCipher: la pragma è un no-op, ma il percorso è quello vero.
      keyPragma: PRAGMA,
      openConnection: async () => {
        connections++;
        return connection(path);
      },
    });

    await initDatabase(db, { key: KEY, requireCipher: false });
    const result = await replaceCatalog(db, snapshotText(), {
      etag: '"v1"',
      syncedAt: '2026-12-05T10:00:00.000Z',
    });

    expect(result).toEqual({ version: 'v1', foodCount: 3 });
    expect(connections).toBeGreaterThan(1);
    expect((await catalogInfo(db)).foodCount).toBe(3);
    const foods = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM food');
    expect(foods?.n).toBe(3);
    // Ogni connessione della transazione è stata chiusa: resta aperta solo la principale.
    expect(open.filter((sqlite) => sqlite.isOpen)).toHaveLength(1);
  });
});
