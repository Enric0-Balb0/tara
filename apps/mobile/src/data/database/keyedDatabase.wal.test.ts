/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { keyedDatabase, type KeyedConnection } from './keyedDatabase';
import { savedProfile, skipSetup } from '../profileStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import { withApplying } from '../sync/syncApply';
import { ackQueued, pendingCount, queuedKeys } from '../sync/syncOutbox';
import { openThreadConnection } from '../testing/threadConnection';
import { deleteWeight, setWeight, weights } from '../weightStore';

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
    const saving = [skipSetup(db, USER, NOW), db.withTransactionAsync((txn) => increment(txn))];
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
    const saving = db
      .withTransactionAsync((txn) => increment(txn))
      .then(() => log.push('salvataggio'));
    // Il salvataggio ha già chiesto la sua transazione.
    await pause(30);
    const reading = counter().then((n) => log.push(`lettura ${n}`));
    // Se la lettura aspettasse la transazione non finirebbe mai: la ferma il limite del test.
    await reading;
    release.fire();
    await Promise.all([catalog, saving, reading]);
    expect(log).toEqual(['lettura 0', 'catalogo', 'salvataggio']);
    expect(await counter()).toBe(2);
  });

  it('la transazione esclusiva aspetta quella della connessione principale, anche se legge prima', async () => {
    const reading = signal();
    const saving = db.withTransactionAsync(async (txn) => {
      await increment(txn, HOLD_MS, reading.fire);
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
      db.withTransactionAsync((txn) => increment(txn)),
      db.withTransactionAsync(async (txn) => {
        await increment(txn);
        throw original;
      }),
      db.withTransactionAsync((txn) => increment(txn)),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(results[1]).toMatchObject({ reason: original });
    expect(await counter()).toBe(2);
    await db.withTransactionAsync((txn) => increment(txn));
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
    await db.withTransactionAsync((txn) => increment(txn));
    expect(await counter()).toBe(11);
  });

  it('una scrittura singola aspetta un’esclusiva più lunga di busy_timeout, senza fermare le letture', async () => {
    await main.execAsync('PRAGMA busy_timeout = 20');
    const writing = signal();
    const release = signal();
    const catalog = db.withExclusiveTransactionAsync(async (txn) => {
      await increment(txn);
      writing.fire();
      await release.fired;
    });
    await writing.fired;
    const saving = Promise.allSettled([
      db.runAsync('UPDATE counter SET n = n + 10'),
      db.execAsync('UPDATE counter SET n = n + 100'),
    ]);
    await pause(HOLD_MS);
    // Chiesta dopo le scritture in attesa, passa lo stesso.
    expect(await counter()).toBe(0);
    release.fire();
    await catalog;
    expect((await saving).map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await counter()).toBe(111);
  });

  it('una scrittura singola non supera una transazione chiesta prima: la pesata eliminata non torna', async () => {
    const writing = signal();
    const release = signal();
    const catalog = db.withExclusiveTransactionAsync(async (txn) => {
      // Una lettura non prende il blocco: senza coda l'eliminazione passerebbe per prima.
      await txn.getFirstAsync('SELECT n FROM counter');
      writing.fire();
      await release.fired;
    });
    await writing.fired;
    const saving = setWeight(db, USER, '2026-12-22', 79, NOW);
    const deleting = deleteWeight(db, USER, '2026-12-22', NOW);
    await pause(HOLD_MS);
    release.fire();
    await Promise.all([catalog, saving, deleting]);
    expect(await weights(db, USER, '2026-12-01', '2026-12-31')).toEqual([]);
  });

  it('una scrittura singola non entra nella transazione di un altro e non si perde con il suo ROLLBACK', async () => {
    const reading = signal();
    const failing = db.withTransactionAsync(async (txn) => {
      await increment(txn, HOLD_MS, reading.fire);
      throw new Error('compito fallito');
    });
    await reading.fired;
    const saving = db.runAsync('UPDATE counter SET n = n + 10');
    await expect(failing).rejects.toThrow('compito fallito');
    expect(await saving).toMatchObject({ changes: 1 });
    expect(await counter()).toBe(10);
  });

  it('molte scritture insieme, singole e in transazione: nessuna si perde e nessuna si ferma', async () => {
    await Promise.all(
      Array.from({ length: 24 }, (_, index) =>
        index % 4 === 0
          ? db.withExclusiveTransactionAsync((txn) => increment(txn))
          : index % 4 === 1
            ? db.runAsync('UPDATE counter SET n = n + 1')
            : db.withTransactionAsync((txn) => increment(txn)),
      ),
    );
    expect(await counter()).toBe(24);
  });
});

describe('avvio con il file occupato da un’altra connessione', () => {
  // Chiave finta: node:sqlite non ha SQLCipher e la ignora, ma le letture dell'avvio sono le stesse.
  it.each([
    ['con la chiave', 'ab12'.repeat(16)],
    ['in chiaro', null],
  ])('%s aspetta che si liberi invece di fallire', async (_, key) => {
    const dir = mkdtempSync(join(tmpdir(), 'tara-boot-'));
    const path = join(dir, 'tara.db');
    const other = openThreadConnection(path);
    const main = openThreadConnection(path);
    try {
      await other.execAsync('BEGIN EXCLUSIVE');
      const boot = initDatabase(
        keyedDatabase(main, { keyPragma: null, openConnection: async () => openThreadConnection(path) }),
        { key },
      );
      const outcome = boot.then(
        () => 'aperto',
        (error: Error) => error.message,
      );
      await pause(HOLD_MS);
      await other.execAsync('COMMIT');
      expect(await outcome).toBe('aperto');
    } finally {
      await other.closeAsync();
      await main.closeAsync();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
