/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { keyedDatabase, type KeyedConnection } from './keyedDatabase';
import { savedProfile, skipSetup } from './profileStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import { withApplying } from './syncApply';
import { ackQueued, pendingCount, queuedKeys } from './syncOutbox';
import { openThreadConnection } from './testing/threadConnection';
import { setWeight, weights } from './weightStore';

const USER = '00000000-0000-7000-8000-000000000001';
const NOW = new Date('2026-12-22T10:00:00.000Z');
/** Quanto si tiene un blocco: abbastanza da incrociare le altre transazioni. */
const HOLD_MS = 150;

// File e thread veri: con il computer carico la preparazione può superare i limiti di base.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Una promessa che si risolve da fuori. */
function signal() {
  let fire!: () => void;
  const fired = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { fire, fired };
}

describe('transazioni su un file in WAL, ogni connessione nel suo thread', () => {
  let dir: string;
  let path: string;
  let main: KeyedConnection;
  let db: SqlDatabase;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'tara-wal-'));
    path = join(dir, 'tara.db');
    main = openThreadConnection(path);
    db = keyedDatabase(main, {
      keyPragma: null,
      openConnection: async () => openThreadConnection(path),
    });
    await initDatabase(db);
    await db.execAsync('CREATE TABLE counter (n INTEGER NOT NULL); INSERT INTO counter VALUES (0)');
  });

  afterEach(async () => {
    await main.closeAsync();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Legge e poi scrive: se un'altra transazione si infila in mezzo, un aumento si perde. */
  async function increment(
    conn: Pick<SqlDatabase, 'getFirstAsync' | 'runAsync'>,
    wait = 0,
    onRead?: () => void,
  ) {
    const row = await conn.getFirstAsync<{ n: number }>('SELECT n FROM counter');
    onRead?.();
    await pause(wait);
    await conn.runAsync('UPDATE counter SET n = ?', (row?.n ?? 0) + 1);
  }
  /** Una connessione fuori dalla coda che ha aggiunto 10 al contatore e non ha ancora chiuso. */
  async function locked(): Promise<KeyedConnection> {
    const other = openThreadConnection(path);
    await other.execAsync('BEGIN IMMEDIATE; UPDATE counter SET n = n + 10');
    return other;
  }
  const counter = async () => (await db.getFirstAsync<{ n: number }>('SELECT n FROM counter'))?.n;

  it('chi legge e poi scrive aspetta il blocco breve di una connessione fuori dalla coda', async () => {
    const other = await locked();
    const saving = [skipSetup(db, USER, NOW), db.withTransactionAsync(() => increment(db))];
    await pause(HOLD_MS);
    await other.execAsync('COMMIT');
    await Promise.all(saving);
    await other.closeAsync();
    expect(await savedProfile(db, USER)).not.toBeNull();
    expect(await counter()).toBe(11);
  });

  it('anche la transazione esclusiva aspetta un blocco breve', async () => {
    const other = await locked();
    const applying = withApplying(db, (txn) => increment(txn));
    await pause(HOLD_MS);
    await other.execAsync('COMMIT');
    await applying;
    await other.closeAsync();
    expect(await counter()).toBe(11);
  });

  it('mentre un salvataggio aspetta la transazione esclusiva, le letture delle schermate vanno avanti', async () => {
    const writing = signal();
    const release = signal();
    const log: string[] = [];
    const catalog = db
      .withExclusiveTransactionAsync(async (txn) => {
        await increment(txn);
        writing.fire();
        await release.fired;
      })
      .then(() => log.push('catalogo'));
    await writing.fired;
    const saving = db.withTransactionAsync(() => increment(db)).then(() => log.push('salvataggio'));
    // Il salvataggio ha già chiesto la sua transazione.
    await pause(30);
    const reading = counter().then((n) => log.push(`lettura ${n}`));
    await Promise.race([reading, pause(HOLD_MS)]);
    release.fire();
    await Promise.all([catalog, saving, reading]);
    expect(log).toEqual(['lettura 0', 'catalogo', 'salvataggio']);
    expect(await counter()).toBe(2);
  });

  it('la transazione esclusiva aspetta quella della connessione principale, anche se legge prima', async () => {
    const reading = signal();
    const saving = db.withTransactionAsync(async () => {
      await increment(db, HOLD_MS, reading.fire);
    });
    await reading.fired;
    await db.withExclusiveTransactionAsync((txn) => increment(txn));
    await saving;
    expect(await counter()).toBe(2);
  });

  it('una scrittura della principale non fa fallire l’esclusiva che ha già letto', async () => {
    const reading = signal();
    const exclusive = db.withExclusiveTransactionAsync(async (txn) => {
      await increment(txn, HOLD_MS, reading.fire);
    });
    await reading.fired;
    await db.runAsync('UPDATE counter SET n = n + 10');
    await exclusive;
    expect(await counter()).toBe(11);
  });

  it('un salvataggio mentre il push conferma le righe (ackQueued) riesce, e così il push', async () => {
    await setWeight(db, USER, '2026-12-21', 80, NOW);
    const entries = (await queuedKeys(db, USER, 'weight_entry')).map((queued) => ({
      table: 'weight_entry',
      ...queued,
    }));
    expect(entries).toHaveLength(1);

    await Promise.all([
      ackQueued(db, USER, entries),
      setWeight(db, USER, '2026-12-22', 79, NOW),
      skipSetup(db, USER, NOW),
    ]);

    expect(await weights(db, USER, '2026-12-01', '2026-12-31')).toHaveLength(2);
    expect(await savedProfile(db, USER)).not.toBeNull();
    // In coda restano solo la pesata nuova e il profilo.
    expect(await queuedKeys(db, USER, 'weight_entry')).toHaveLength(1);
    expect(await pendingCount(db, USER)).toBe(2);
  });

  it('un errore nel mezzo annulla solo la sua transazione, e la coda va avanti', async () => {
    const original = new Error('compito fallito');
    const results = await Promise.allSettled([
      db.withTransactionAsync(() => increment(db)),
      db.withTransactionAsync(async () => {
        await increment(db);
        throw original;
      }),
      db.withTransactionAsync(() => increment(db)),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(results[1]).toMatchObject({ reason: original });
    expect(await counter()).toBe(2);
    await db.withTransactionAsync(() => increment(db));
    expect(await counter()).toBe(3);
  });

  it('un blocco più lungo di busy_timeout fallisce senza eseguire il compito, e la coda va avanti', async () => {
    await main.execAsync('PRAGMA busy_timeout = 20');
    const other = await locked();
    let ran = false;
    await expect(
      db.withTransactionAsync(async () => {
        ran = true;
      }),
    ).rejects.toThrow(/locked/);
    expect(ran).toBe(false);
    await other.execAsync('COMMIT');
    await other.closeAsync();
    await db.withTransactionAsync(() => increment(db));
    expect(await counter()).toBe(11);
  });

  it('molte transazioni insieme sulle due vie: nessuna si perde e nessuna si ferma', async () => {
    await Promise.all(
      Array.from({ length: 24 }, (_, index) =>
        index % 4 === 0
          ? db.withExclusiveTransactionAsync((txn) => increment(txn))
          : db.withTransactionAsync(() => increment(db)),
      ),
    );
    expect(await counter()).toBe(24);
  });
});
