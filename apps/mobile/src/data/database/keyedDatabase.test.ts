/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { SQLiteDatabase } from 'expo-sqlite';
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';

import { catalogInfo, replaceCatalog } from '../catalogStore';
import { keyPragma } from './dbKey';
import { keyedDatabase, type KeyedConnection, type KeyedSource } from './keyedDatabase';
import { initDatabase } from './schema';
import type { SqlDatabase, SqlValue } from './sql';
import { snapshotText } from '../testing/snapshot';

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
  };
}

describe('keyedDatabase', () => {
  it('il database di expo-sqlite soddisfa i tipi attesi (lo verifica il typecheck)', () => {
    expectTypeOf<SQLiteDatabase>().toExtend<KeyedSource>();
    expectTypeOf<SQLiteDatabase>().toExtend<KeyedConnection>();
  });

  it('delega al database principale tutto tranne le transazioni, che apre da sé', async () => {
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
    await db.withTransactionAsync(async (txn) => {
      await txn.execAsync('IN');
    });
    expect(log).toEqual([
      'exec E',
      'run R [1,"a",null]',
      'all A [2]',
      'first F [3]',
      'sync S [4]',
      'exec BEGIN IMMEDIATE',
      'exec IN',
      'exec COMMIT',
    ]);
    expect(opened).toBe(0);
  });

  it.each([
    ['BEGIN IMMEDIATE', ['BEGIN IMMEDIATE'], false],
    ['COMMIT', ['BEGIN IMMEDIATE', 'IN', 'COMMIT', 'ROLLBACK'], true],
  ])('se %s fallisce arriva il suo errore, e la coda va avanti', async (broken, expected, ran) => {
    const log: string[] = [];
    let failing = true;
    const conn = fakeConnection(log, (s) => failing && (s === broken || s === 'ROLLBACK'));
    const db = keyedDatabase(conn, { keyPragma: null, openConnection: async () => conn });
    let started = false;
    const task = async (txn: SqlDatabase) => {
      started = true;
      await txn.execAsync('IN');
    };
    await expect(db.withTransactionAsync(task)).rejects.toThrow(`fallita: ${broken}`);
    expect(log).toEqual(expected);
    expect(started).toBe(ran);
    failing = false;
    log.length = 0;
    await db.withTransactionAsync(task);
    expect(log).toEqual(['BEGIN IMMEDIATE', 'IN', 'COMMIT']);
  });

  it('nel compito di una transazione normale txn scrive e legge subito, sulla connessione principale', async () => {
    const log: string[] = [];
    const db = keyedDatabase(fakeSource(log), {
      keyPragma: PRAGMA,
      openConnection: async () => fakeConnection([]),
    });
    await db.withTransactionAsync(async (txn) => {
      await txn.execAsync('E');
      expect(await txn.runAsync('R', 1, null)).toEqual({ changes: 7 });
      expect(await txn.getAllAsync('A', 2)).toEqual([{ all: true }]);
      expect(await txn.getFirstAsync('F', 3)).toEqual({ first: true });
      expect(txn.getFirstSync('S', 4)).toEqual({ sync: true });
    });
    expect(log).toEqual([
      'exec BEGIN IMMEDIATE',
      'exec E',
      'run R [1,null]',
      'all A [2]',
      'first F [3]',
      'sync S [4]',
      'exec COMMIT',
    ]);
  });

  it('una transazione aperta su txn è rifiutata invece di aspettare per sempre, e la coda va avanti', async () => {
    const log: string[] = [];
    const conn = fakeConnection(log);
    const db = keyedDatabase(conn, {
      keyPragma: null,
      openConnection: async () => conn,
    });
    await expect(
      db.withTransactionAsync((txn) => txn.withTransactionAsync(async () => {})),
    ).rejects.toThrow(/dentro una transazione/);
    await expect(
      db.withTransactionAsync((txn) => txn.withExclusiveTransactionAsync(async () => {})),
    ).rejects.toThrow(/dentro una transazione/);
    log.length = 0;
    await db.execAsync('DOPO');
    expect(log).toEqual(['DOPO']);
  });

  it('runAsync ed execAsync aspettano la transazione aperta, nell’ordine in cui sono chiesti', async () => {
    const log: string[] = [];
    const db = keyedDatabase(fakeSource(log), {
      keyPragma: null,
      openConnection: async () => fakeConnection([]),
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const saving = db.withTransactionAsync(async (txn) => {
      await released;
      await txn.runAsync('IN');
    });
    const loose = [db.runAsync('R'), db.execAsync('E')];
    const last = db.withTransactionAsync(async (txn) => void (await txn.runAsync('ULTIMA')));
    // La transazione è aperta e le scritture sono in attesa: le letture non fanno la coda.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await db.getFirstAsync('F');
    release();
    await Promise.all([saving, ...loose, last]);
    expect(log).toEqual([
      'exec BEGIN IMMEDIATE',
      'first F []',
      'run IN []',
      'exec COMMIT',
      'run R []',
      'exec E',
      'exec BEGIN IMMEDIATE',
      'run ULTIMA []',
      'exec COMMIT',
    ]);
  });

  it('una scrittura singola che fallisce dà il suo errore e non ferma le successive', async () => {
    const log: string[] = [];
    const conn = fakeConnection(log, (source) => source === 'ROTTA');
    const db = keyedDatabase(conn, {
      keyPragma: null,
      openConnection: async () => conn,
    });
    const results = await Promise.allSettled([db.execAsync('ROTTA'), db.runAsync('BUONA')]);
    expect(results).toEqual([
      { status: 'rejected', reason: new Error('fallita: ROTTA') },
      { status: 'fulfilled', value: { changes: 1 } },
    ]);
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
      'BEGIN IMMEDIATE',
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
    expect(txnLog).toEqual([BUSY, 'BEGIN IMMEDIATE', 'UPDATE x SET y = 1', 'COMMIT', 'close']);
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
    expect(txnLog).toEqual([
      PRAGMA,
      BUSY,
      'BEGIN IMMEDIATE',
      'DELETE FROM food',
      'ROLLBACK',
      'close',
    ]);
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
    expect(txnLog).toEqual([PRAGMA, BUSY, 'BEGIN IMMEDIATE', 'ROLLBACK', 'close']);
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
    expect(txnLog).toEqual([BUSY, 'BEGIN IMMEDIATE', 'COMMIT', 'ROLLBACK', 'close']);
    expect(conn.closed).toBe(true);
  });

  it('se la chiave non apre la connessione: niente transazione, chiusura, errore', async () => {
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
  function connection(path: string): KeyedConnection {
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
