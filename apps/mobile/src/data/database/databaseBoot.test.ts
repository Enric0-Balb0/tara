import { describe, expect, it } from 'vitest';

import { appDatabase, BootError, createBoot, initAppDatabase } from './databaseBoot';
import type { PrepareResult } from './dbEncryption';
import { keyPragma } from './dbKey';
import type { KeyedConnection, KeyedSource } from './keyedDatabase';
import { SCHEMA_VERSION } from './schema';
import type { SqlValue } from './sql';
import { openTestDatabase } from '../testing/nodeDatabase';

// Chiave finta a bassa entropia: valida per la forma, e gitleaks non la scambia per un segreto.
const KEY = 'cd34'.repeat(16);
const READY: PrepareResult = { key: KEY, outcome: 'encrypted' };

/** Una promessa che si risolve o si rifiuta da fuori. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, ko) => {
    resolve = ok;
    reject = ko;
  });
  return { promise, resolve, reject };
}

/** Passi d'avvio finti: ogni chiamata crea un'attesa da risolvere a mano. */
function steps() {
  const prepares: ReturnType<typeof deferred<PrepareResult>>[] = [];
  const loads: ReturnType<typeof deferred<void>>[] = [];
  return {
    prepares,
    loads,
    prepareDatabase: () => {
      const d = deferred<PrepareResult>();
      prepares.push(d);
      return d.promise;
    },
    loadSession: () => {
      const d = deferred<void>();
      loads.push(d);
      return d.promise;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createBoot', () => {
  it('prepara database e sessione in parallelo e restituisce chiave ed esito', async () => {
    const s = steps();
    const run = createBoot(s)();
    expect(s.prepares).toHaveLength(1);
    expect(s.loads).toHaveLength(1);
    s.loads[0]?.resolve();
    s.prepares[0]?.resolve(READY);
    await expect(run).resolves.toEqual(READY);
  });

  it('mentre un avvio è in corso, una seconda richiesta lo aspetta invece di ripartire', async () => {
    const s = steps();
    const boot = createBoot(s);
    const first = boot();
    const second = boot();
    expect(second).toBe(first);
    expect(s.prepares).toHaveLength(1);
    expect(s.loads).toHaveLength(1);
    s.prepares[0]?.resolve(READY);
    s.loads[0]?.resolve();
    await expect(second).resolves.toEqual(READY);
  });

  it('un avvio fallito si può ripetere, e riparte da capo', async () => {
    const s = steps();
    const boot = createBoot(s);
    const failed = boot();
    s.prepares[0]?.reject(new Error('SecureStore'));
    s.loads[0]?.resolve();
    await expect(failed).rejects.toBeInstanceOf(BootError);
    const retried = boot();
    expect(s.prepares).toHaveLength(2);
    expect(s.loads).toHaveLength(2);
    s.prepares[1]?.resolve(READY);
    s.loads[1]?.resolve();
    await expect(retried).resolves.toEqual(READY);
  });

  it('se un passo fallisce subito, l’avvio finisce solo quando anche l’altro è finito', async () => {
    const s = steps();
    const boot = createBoot(s);
    let done = false;
    const run = boot().catch((error: unknown) => {
      done = true;
      return error;
    });
    s.prepares[0]?.reject(new Error('chiave'));
    await settle();
    // La sessione si sta ancora leggendo: "Riprova" non deve far partire un secondo avvio.
    expect(done).toBe(false);
    expect(boot()).toBe(boot());
    expect(s.prepares).toHaveLength(1);
    s.loads[0]?.resolve();
    expect(await run).toMatchObject({ step: 'database' });
  });

  it('dice quale passo è fallito; con entrambi falliti conta il database', async () => {
    const s = steps();
    const boot = createBoot(s);
    const cause = new Error('sessione');
    const sessionOnly = boot();
    s.prepares[0]?.resolve(READY);
    s.loads[0]?.reject(cause);
    const failure = await sessionOnly.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BootError);
    expect(failure).toMatchObject({ step: 'session', cause });
    expect((failure as Error).message).toContain('sessione');

    const both = boot();
    const dbCause = new Error('file');
    s.prepares[1]?.reject(dbCause);
    s.loads[1]?.reject(new Error('sessione'));
    await expect(both).rejects.toMatchObject({ step: 'database', cause: dbCause });
  });
});

/** Database principale finto che registra le istruzioni e risponde alle pragma. */
function fakeSource(
  log: string[],
  cipherVersion: string | null,
): KeyedSource & { closeAsync(): Promise<void> } {
  return {
    async execAsync(source) {
      log.push(source);
    },
    async runAsync(source: string, ..._params: SqlValue[]) {
      log.push(source);
      return { changes: 0 };
    },
    async getAllAsync<T>(source: string) {
      log.push(source);
      return [] as T[];
    },
    async getFirstAsync<T>(source: string) {
      log.push(source);
      if (source === 'PRAGMA cipher_version') {
        return (cipherVersion === null ? null : { cipher_version: cipherVersion }) as T;
      }
      if (source === 'PRAGMA user_version') return { user_version: SCHEMA_VERSION } as T;
      return null;
    },
    getFirstSync<T>(source: string) {
      log.push(source);
      return null as T | null;
    },
    async closeAsync() {
      log.push('close');
    },
  };
}

function fakeConnection(log: string[]): KeyedConnection {
  return {
    async execAsync(source) {
      log.push(source);
    },
    runAsync: async () => ({ changes: 0 }),
    getAllAsync: async <T,>() => [] as T[],
    getFirstAsync: async () => null,
    getFirstSync: () => null,
    async closeAsync() {
      log.push('close');
    },
  };
}

describe('initAppDatabase', () => {
  it('con la chiave: PRAGMA key per prima e SQLCipher preteso', async () => {
    const log: string[] = [];
    await initAppDatabase(fakeSource(log, '4.6.1 community'), KEY, async () => fakeConnection([]));
    expect(log[0]).toBe(keyPragma(KEY));
    expect(log.slice(1, 3)).toEqual(['PRAGMA busy_timeout = 5000', 'PRAGMA cipher_version']);
  });

  it('con la chiave ma senza SQLCipher nella build si ferma, invece di scrivere in chiaro', async () => {
    const log: string[] = [];
    await expect(
      initAppDatabase(fakeSource(log, null), KEY, async () => fakeConnection([])),
    ).rejects.toThrow(/SQLCipher/);
    expect(log.some((source) => source.startsWith('PRAGMA journal_mode'))).toBe(false);
  });

  it('senza chiave (database in chiaro per questo avvio) niente PRAGMA key e niente SQLCipher', async () => {
    const log: string[] = [];
    await initAppDatabase(fakeSource(log, null), null, async () => fakeConnection([]));
    expect(log.some((source) => source.startsWith('PRAGMA key'))).toBe(false);
    expect(log).not.toContain('PRAGMA cipher_version');
  });

  it('se l’avvio fallisce chiude la connessione aperta da SQLiteProvider, così “Riprova” riparte pulito', async () => {
    const log: string[] = [];
    await expect(
      initAppDatabase(fakeSource(log, null), KEY, async () => fakeConnection([])),
    ).rejects.toThrow(/SQLCipher/);
    expect(log.at(-1)).toBe('close');
  });

  it('se anche la chiusura fallisce arriva l’errore dell’avvio', async () => {
    const source = fakeSource([], null);
    source.closeAsync = () => Promise.reject(new Error('close fallita'));
    await expect(initAppDatabase(source, KEY, async () => fakeConnection([]))).rejects.toThrow(
      /SQLCipher/,
    );
  });

  it('se l’avvio riesce la connessione resta aperta', async () => {
    const log: string[] = [];
    await initAppDatabase(fakeSource(log, '4.6.1 community'), KEY, async () => fakeConnection([]));
    expect(log).not.toContain('close');
  });

  it('senza chiave migra un database vuoto fino all’ultima versione', async () => {
    const db = openTestDatabase();
    // La connessione delle transazioni esclusive è la stessa in memoria: basta per le migrazioni.
    const closeAsync = async () => undefined;
    await initAppDatabase({ ...db, closeAsync }, null, async () => ({ ...db, closeAsync }));
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(row?.user_version).toBe(SCHEMA_VERSION);
  });
});

describe('appDatabase', () => {
  it('le transazioni esclusive aprono una connessione con la chiave del boot', async () => {
    const txn: string[] = [];
    const db = appDatabase(fakeSource([], null), KEY, async () => fakeConnection(txn));
    await db.withExclusiveTransactionAsync(async () => undefined);
    expect(txn).toEqual([
      keyPragma(KEY),
      'PRAGMA busy_timeout = 5000',
      'BEGIN IMMEDIATE',
      'COMMIT',
      'close',
    ]);
  });

  it('senza chiave le transazioni esclusive non ricevono PRAGMA key', async () => {
    const txn: string[] = [];
    const db = appDatabase(fakeSource([], null), null, async () => fakeConnection(txn));
    await db.withExclusiveTransactionAsync(async () => undefined);
    expect(txn).toEqual(['PRAGMA busy_timeout = 5000', 'BEGIN IMMEDIATE', 'COMMIT', 'close']);
  });
});
