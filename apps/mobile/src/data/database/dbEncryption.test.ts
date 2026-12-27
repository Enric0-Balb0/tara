import { describe, expect, it } from 'vitest';

import { DB_KEY_ITEM } from './dbKey';
import {
  BACKUP_NAME,
  clearAsideDatabases,
  DB_NAME,
  type DbConnection,
  type DbEncryptionPorts,
  ENCRYPTED_NAME,
  isAsideDatabase,
  prepareDatabase,
  type PrepareResult,
} from './dbEncryption';

// Chiavi finte a bassa entropia: valide per la forma, e gitleaks non le scambia per segreti.
// Il generatore finto restituisce i byte ab 12 ripetuti, quindi la chiave creata è KEY.
const KEY = 'ab12'.repeat(16);
const OTHER_KEY = 'cd34'.repeat(16);

const P = DB_NAME;
const E = ENCRYPTED_NAME;
const B = BACKUP_NAME;
const DIR = '/data/SQLite/';
const MAGIC = new TextEncoder().encode('SQLite format 3\0');

// ---------------------------------------------------------------------------------------
// Un telefono finto: file del database e Keychain sopravvivono ai "processi"; ogni avvio
// dell'app è un `boot` nuovo, con connessioni nuove e, se serve, un guasto iniettato.
// ---------------------------------------------------------------------------------------

type Tables = Record<string, number[]>;
interface Content {
  tables: Tables;
  userVersion: number;
}
type FakeFile =
  | { kind: 'empty' }
  | { kind: 'plain'; content: Content }
  | { kind: 'encrypted'; key: string; content: Content }
  /** Il WAL accanto a un database: righe già confermate ma non ancora nel file principale. */
  | { kind: 'wal'; tables: Tables }
  /** `-shm`, `-journal`: file ausiliari senza dati propri. */
  | { kind: 'aux' };

interface World {
  disk: Map<string, FakeFile>;
  keychain: Map<string, string>;
  /** L'orologio del telefono: va avanti anche tra un avvio e l'altro. */
  clock: { now: number };
}

/** Il contenuto dell'utente: tre righe nel file, una ancora nel WAL, un nome di tabella ostile. */
const STORED: Content = {
  tables: { diary_entry: [1, 2, 3], food: [10, 11], 'strano"nome': [7], sqlite_sequence: [1] },
  userVersion: 17,
};
const PENDING: Tables = { diary_entry: [4] };
/** Quello che l'utente vede: file più WAL. Deve arrivare intatto nel database cifrato. */
const ORIGINAL: Content = {
  tables: { diary_entry: [1, 2, 3, 4], food: [10, 11], 'strano"nome': [7], sqlite_sequence: [1] },
  userVersion: 17,
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

function world(files: Record<string, FakeFile> = {}, key?: string): World {
  return {
    disk: new Map(Object.entries(clone(files))),
    keychain: new Map(key === undefined ? [] : [[DB_KEY_ITEM, key]]),
    clock: { now: 1000 },
  };
}

/** Il telefono di Enrico oggi: database in chiaro in WAL, nessuna chiave. */
function plaintextPhone(key?: string): World {
  return world(
    {
      [P]: { kind: 'plain', content: STORED },
      [`${P}-wal`]: { kind: 'wal', tables: PENDING },
      [`${P}-shm`]: { kind: 'aux' },
    },
    key,
  );
}

function cloneWorld(w: World): World {
  return { disk: clone(w.disk), keychain: clone(w.keychain), clock: { ...w.clock } };
}

function merge(base: Tables, extra: Tables): Tables {
  const out = clone(base);
  for (const [name, rows] of Object.entries(extra)) out[name] = [...(out[name] ?? []), ...rows];
  return out;
}

/** Il contenuto visibile di un database (file più WAL), se la chiave lo apre; altrimenti null. */
function readable(w: World, name: string, key: string | null): Content | null {
  const file = w.disk.get(name);
  if (file === undefined) return null;
  let base: Content;
  if (file.kind === 'empty') base = { tables: {}, userVersion: 0 };
  else if (file.kind === 'plain' && key === null) base = file.content;
  else if (file.kind === 'encrypted' && key === file.key) base = file.content;
  else return null;
  const wal = w.disk.get(`${name}-wal`);
  const tables = wal?.kind === 'wal' ? merge(base.tables, wal.tables) : clone(base.tables);
  return { tables, userVersion: base.userVersion };
}

function sizeOf(file: FakeFile): number {
  switch (file.kind) {
    case 'empty':
      return 0;
    case 'plain':
    case 'encrypted':
      return 4096 * (1 + Object.keys(file.content.tables).length);
    case 'wal':
      return Object.keys(file.tables).length === 0 ? 0 : 32 + 4120;
    case 'aux':
      return 32768;
  }
}

function headerOf(file: FakeFile): Uint8Array {
  switch (file.kind) {
    case 'empty':
      return new Uint8Array(0);
    case 'plain':
      return MAGIC.slice();
    case 'encrypted':
      // Il sale casuale di SQLCipher: qualunque cosa tranne l'intestazione in chiaro.
      return Uint8Array.from({ length: 16 }, (_, i) => (i * 37 + 101) % 256);
    case 'wal':
      return Uint8Array.from([0x37, 0x7f, 0x06, 0x82, ...new Array<number>(12).fill(0)]);
    case 'aux':
      return new Uint8Array(16);
  }
}

interface BootOptions {
  /** Il guasto: la chiamata numero `index` lancia un errore, o il processo muore dopo di essa. */
  fault?: { index: number; mode: 'throw' | 'die' };
  /** sqlcipher_export che perde una riga: la verifica deve accorgersene. */
  exportDropsRow?: boolean;
  /** sqlcipher_export che si interrompe a metà, lasciando un file parziale e il suo journal. */
  exportFailsHalfway?: boolean;
  checkpointBusy?: boolean;
  /** journal_mode che resta WAL (un'altra connessione tiene il file). */
  journalModeStaysWal?: boolean;
  /** journal_mode che risponde 'delete' ma lascia i file -wal e -shm. */
  journalModeLeavesSiblings?: boolean;
  quickCheck?: string;
  keychainReadFails?: boolean;
}

const NOT_A_DATABASE = 'file is not a database';

/** Un avvio dell'app sul telefono finto, con le chiamate alle porte contate in ordine. */
function boot(w: World, options: BootOptions = {}) {
  const calls: string[] = [];
  const warnings: string[] = [];
  let dead = false;

  async function call<T>(label: string, effect: () => T): Promise<T> {
    if (dead) throw new Error('processo terminato');
    const index = calls.length;
    calls.push(label);
    const fault = options.fault?.index === index ? options.fault.mode : null;
    if (fault === 'throw') throw new Error(`guasto iniettato: ${label}`);
    try {
      return effect();
    } finally {
      if (fault === 'die') dead = true;
    }
  }

  function need(name: string): FakeFile {
    const file = w.disk.get(name);
    if (file === undefined) throw new Error(`ENOENT: ${name}`);
    return file;
  }

  function nameOf(path: string): string {
    if (!path.startsWith(DIR)) throw new Error(`percorso fuori dalla cartella: ${path}`);
    return path.slice(DIR.length);
  }

  function redact(source: string): string {
    return source.replace(/[0-9a-f]{64}/g, '<chiave>');
  }

  function connection(name: string, key: string | null): DbConnection {
    let closed = false;
    let attached: { name: string; key: string } | null = null;

    /** Il file come lo vede SQLCipher con questa chiave; fallisce come SQLCipher. */
    function open(): FakeFile {
      if (closed) throw new Error('connessione chiusa');
      const file = need(name);
      if (file.kind === 'plain' && key !== null) throw new Error(NOT_A_DATABASE);
      if (file.kind === 'encrypted' && key !== file.key) throw new Error(NOT_A_DATABASE);
      if (file.kind === 'wal' || file.kind === 'aux') throw new Error(NOT_A_DATABASE);
      return file;
    }

    function content(): Content {
      open();
      const visible = readable(w, name, key);
      if (visible === null) throw new Error(NOT_A_DATABASE);
      return visible;
    }

    /** Porta il WAL nel file principale (checkpoint). */
    function checkpoint(): void {
      const file = open();
      const visible = content();
      if (file.kind === 'plain' || file.kind === 'encrypted') file.content = visible;
      if (w.disk.get(`${name}-wal`)?.kind === 'wal') w.disk.set(`${name}-wal`, { kind: 'wal', tables: {} });
    }

    function needAttached(): { name: string; key: string } {
      if (attached === null) throw new Error('no such database: encrypted');
      return attached;
    }

    function unexpected(source: string): never {
      throw new Error(`SQL inattesa nel finto: ${redact(source)}`);
    }

    return {
      execAsync: (source) =>
        call(`sql.exec ${redact(source)}`, () => {
          open();
          const attach = /^ATTACH '((?:[^']|'')+)' AS encrypted KEY "x'([0-9a-f]{64})'"$/.exec(source);
          if (attach !== null) {
            const target = nameOf((attach[1] ?? '').replace(/''/g, "'"));
            if (!w.disk.has(target)) w.disk.set(target, { kind: 'empty' });
            attached = { name: target, key: attach[2] ?? '' };
            return;
          }
          if (source === "SELECT sqlcipher_export('encrypted')") {
            const target = needAttached();
            const tables = content().tables;
            if (options.exportFailsHalfway === true) {
              w.disk.set(target.name, {
                kind: 'encrypted',
                key: target.key,
                content: { tables: { food: tables.food ?? [] }, userVersion: 0 },
              });
              w.disk.set(`${target.name}-journal`, { kind: 'aux' });
              throw new Error('disk I/O error');
            }
            if (options.exportDropsRow === true) tables.diary_entry = (tables.diary_entry ?? []).slice(1);
            // Come il vero sqlcipher_export: copia le tabelle, non user_version.
            w.disk.set(target.name, {
              kind: 'encrypted',
              key: target.key,
              content: { tables, userVersion: 0 },
            });
            return;
          }
          const version = /^PRAGMA encrypted\.user_version = (\d+)$/.exec(source);
          if (version !== null) {
            const target = needAttached();
            const file = need(target.name);
            const tables = file.kind === 'encrypted' ? file.content.tables : {};
            w.disk.set(target.name, {
              kind: 'encrypted',
              key: target.key,
              content: { tables, userVersion: Number(version[1]) },
            });
            return;
          }
          if (source === 'DETACH encrypted') {
            needAttached();
            attached = null;
            return;
          }
          unexpected(source);
        }),

      getFirstAsync: <T>(source: string) =>
        call(`sql.first ${redact(source)}`, () => {
          if (source === 'PRAGMA wal_checkpoint(TRUNCATE)') {
            if (options.checkpointBusy === true) {
              open();
              return { busy: 1, log: 3, checkpointed: 1 } as T;
            }
            checkpoint();
            return { busy: 0, log: 0, checkpointed: 0 } as T;
          }
          if (source === 'PRAGMA journal_mode = DELETE') {
            if (options.journalModeStaysWal === true) {
              open();
              return { journal_mode: 'wal' } as T;
            }
            checkpoint();
            if (options.journalModeLeavesSiblings !== true) {
              w.disk.delete(`${name}-wal`);
              w.disk.delete(`${name}-shm`);
            }
            return { journal_mode: 'delete' } as T;
          }
          if (source === 'PRAGMA user_version') {
            return { user_version: content().userVersion } as T;
          }
          if (source === 'SELECT count(*) AS n FROM sqlite_master') {
            return { n: Object.keys(content().tables).length } as T;
          }
          const count = /^SELECT count\(\*\) AS n FROM "((?:[^"]|"")+)"$/.exec(source);
          if (count !== null) {
            const table = (count[1] ?? '').replace(/""/g, '"');
            const rows = content().tables[table];
            if (rows === undefined) throw new Error(`no such table: ${table}`);
            return { n: rows.length } as T;
          }
          return unexpected(source);
        }),

      getAllAsync: <T>(source: string) =>
        call(`sql.all ${redact(source)}`, () => {
          if (
            source ===
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
          ) {
            return Object.keys(content().tables)
              .filter((table) => !table.startsWith('sqlite_'))
              .sort()
              .map((table) => ({ name: table })) as T[];
          }
          if (source === 'PRAGMA quick_check') {
            content();
            return [{ quick_check: options.quickCheck ?? 'ok' }] as T[];
          }
          return unexpected(source);
        }),

      closeAsync: () =>
        call('sql.close', () => {
          closed = true;
        }),
    };
  }

  const ports: DbEncryptionPorts = {
    files: {
      exists: (name) => call(`files.exists ${name}`, () => w.disk.has(name)),
      size: (name) => call(`files.size ${name}`, () => sizeOf(need(name))),
      readHeader: (name) => call(`files.readHeader ${name}`, () => headerOf(need(name))),
      move: (from, to) =>
        call(`files.move ${from} -> ${to}`, () => {
          const file = need(from);
          if (w.disk.has(to)) throw new Error(`destinazione esistente: ${to}`);
          w.disk.set(to, file);
          w.disk.delete(from);
        }),
      remove: (name) =>
        call(`files.remove ${name}`, () => {
          w.disk.delete(name);
        }),
      path: (name) => DIR + name,
    },
    sqlite: {
      open: (name, key) =>
        call(`sqlite.open ${name} ${key === null ? 'senza chiave' : 'con chiave'}`, () => {
          // Come expo-sqlite: aprire un file che non c'è lo crea.
          if (!w.disk.has(name)) w.disk.set(name, { kind: 'empty' });
          return connection(name, key);
        }),
    },
    keys: {
      store: {
        getItemAsync: (item) =>
          call('keychain.get', () => {
            if (options.keychainReadFails === true) throw new Error('Keychain non disponibile');
            return w.keychain.get(item) ?? null;
          }),
        setItemAsync: (item, value) =>
          call('keychain.set', () => {
            w.keychain.set(item, value);
          }),
      },
      randomBytes: (count) =>
        call('random', () => Uint8Array.from({ length: count }, (_, i) => (i % 2 === 0 ? 0xab : 0x12))),
    },
    now: () => w.clock.now++,
    warn: (message) => {
      warnings.push(message);
    },
  };

  return { ports, calls, warnings };
}

async function run(w: World, options: BootOptions = {}) {
  const phone = boot(w, options);
  let result: PrepareResult | null = null;
  let error: unknown = null;
  try {
    result = await prepareDatabase(phone.ports);
  } catch (caught) {
    error = caught;
  }
  return { ...phone, result, error };
}

function storedKey(w: World): string | null {
  return w.keychain.get(DB_KEY_ITEM) ?? null;
}

function names(w: World): string[] {
  return [...w.disk.keys()].sort();
}

/**
 * I dati dell'utente sono ancora tutti in P o in B, leggibili in chiaro o con la chiave
 * salvata. Unico stato intermedio ammesso: B che torna P con il suo WAL, dove il -wal (che
 * si sposta per primo) è già `tara.db-wal` e B non ancora; il lancio seguente li riunisce
 * con la sola rinomina di B, e il secondo lancio dei test lo verifica.
 */
function userDataSurvives(w: World): boolean {
  const matches = (visible: Content | null) =>
    visible !== null && JSON.stringify(sorted(visible)) === JSON.stringify(sorted(ORIGINAL));
  const direct = [P, B].some((name) => [null, storedKey(w)].some((key) => matches(readable(w, name, key))));
  if (direct) return true;
  const restoring = w.disk.get(B);
  const movedWal = w.disk.get(`${P}-wal`);
  if (w.disk.has(P) || restoring === undefined || movedWal === undefined) return false;
  const rejoined: World = { ...w, disk: new Map([[P, restoring], [`${P}-wal`, movedWal]]) };
  return matches(readable(rejoined, P, null));
}

function sorted(content: Content): Content {
  return {
    tables: Object.fromEntries(Object.entries(content.tables).sort(([a], [b]) => a.localeCompare(b))),
    userVersion: content.userVersion,
  };
}

/** Stato finale atteso: solo tara.db, cifrato con la chiave salvata, con i dati originali. */
function expectConverged(w: World, result: PrepareResult | null) {
  expect(result?.outcome === 'migrated' || result?.outcome === 'encrypted').toBe(true);
  expect(result?.key).toBe(KEY);
  expect(storedKey(w)).toBe(KEY);
  expect(names(w)).toEqual([P]);
  expect(w.disk.get(P)?.kind).toBe('encrypted');
  expect(readable(w, P, KEY)).toEqual(ORIGINAL);
}

function expectNoKeyInLogs(warnings: string[]) {
  for (const message of warnings) {
    expect(message).not.toContain(KEY);
    expect(message).not.toContain(OTHER_KEY);
  }
}

// ---------------------------------------------------------------------------------------

describe('prepareDatabase: classificazione', () => {
  it('installazione nuova: crea la chiave e non crea file', async () => {
    const w = world();
    const { result, warnings } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'fresh' });
    expect(storedKey(w)).toBe(KEY);
    expect(names(w)).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("database vuoto: fresh, il file resta com'è", async () => {
    const w = world({ [P]: { kind: 'empty' } });
    const { result } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'fresh' });
    expect(names(w)).toEqual([P]);
    expect(w.disk.get(P)).toEqual({ kind: 'empty' });
  });

  it('database già cifrato con la chiave salvata: encrypted, nessun file toccato', async () => {
    const files: Record<string, FakeFile> = {
      [P]: { kind: 'encrypted', key: KEY, content: STORED },
      [`${P}-wal`]: { kind: 'wal', tables: PENDING },
      [`${P}-shm`]: { kind: 'aux' },
    };
    const w = world(files, KEY);
    const { result, calls } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'encrypted' });
    expect(Object.fromEntries(w.disk)).toEqual(files);
    expect(calls.some((label) => label.startsWith('sqlite.open'))).toBe(false);
    expect(calls.some((label) => label.startsWith('keychain.set'))).toBe(false);
  });

  it('database in chiaro: migrated, cifrato con la stessa chiave e gli stessi dati', async () => {
    const w = plaintextPhone();
    const { result, warnings } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'migrated' });
    expectConverged(w, result);
    expect(warnings).toEqual([]);
  });

  it('database in chiaro e chiave già salvata (dopo un ripiego): la riusa', async () => {
    const w = plaintextPhone(KEY);
    const { result, calls } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'migrated' });
    expectConverged(w, result);
    expect(calls).not.toContain('keychain.set');
  });

  it('la lettura della chiave fallisce: rifiuta senza toccare nulla e senza creare chiavi', async () => {
    const w = plaintextPhone();
    const before = clone(w.disk);
    const { result, error, calls } = await run(w, { keychainReadFails: true });
    expect(result).toBeNull();
    expect(String(error)).toContain('Keychain non disponibile');
    expect(w.disk).toEqual(before);
    expect(storedKey(w)).toBeNull();
    expect(calls).toEqual(['keychain.get']);
  });

  it('chiave persa e database cifrato: key-lost, il file resta da parte con WAL e SHM', async () => {
    const w = world({
      [P]: { kind: 'encrypted', key: OTHER_KEY, content: STORED },
      [`${P}-wal`]: { kind: 'wal', tables: PENDING },
      [`${P}-shm`]: { kind: 'aux' },
    });
    const { result, warnings } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'key-lost' });
    expect(storedKey(w)).toBe(KEY);
    const aside = `${P}.unreadable-1000`;
    expect(names(w)).toEqual([aside, `${aside}-shm`, `${aside}-wal`]);
    expect(readable(w, aside, OTHER_KEY)).toEqual(ORIGINAL);
    expect(warnings).toHaveLength(1);
    expectNoKeyInLogs(warnings);
  });
});

describe('prepareDatabase: recupero di uno scambio interrotto (design §4.1)', () => {
  it('B ed E senza P: E diventa P, B si cancella', async () => {
    const w = world(
      {
        [B]: { kind: 'plain', content: ORIGINAL },
        [E]: { kind: 'encrypted', key: KEY, content: ORIGINAL },
      },
      KEY,
    );
    const { result } = await run(w);
    expectConverged(w, result);
    expect(result?.outcome).toBe('encrypted');
  });

  it('solo B senza P: B torna P e la migrazione riparte', async () => {
    const w = world({ [B]: { kind: 'plain', content: ORIGINAL } }, KEY);
    const { result } = await run(w);
    expect(result?.outcome).toBe('migrated');
    expectConverged(w, result);
  });

  it('B con il suo WAL senza P: tornano insieme, nessuna riga persa', async () => {
    const w = world(
      { [B]: { kind: 'plain', content: STORED }, [`${B}-wal`]: { kind: 'wal', tables: PENDING } },
      KEY,
    );
    const { result } = await run(w);
    expectConverged(w, result);
  });

  it('B e P cifrato e leggibile: B si cancella', async () => {
    const w = world(
      {
        [B]: { kind: 'plain', content: ORIGINAL },
        [P]: { kind: 'encrypted', key: KEY, content: ORIGINAL },
      },
      KEY,
    );
    const { result } = await run(w);
    expect(result?.outcome).toBe('encrypted');
    expectConverged(w, result);
  });

  it('B e P cifrato ma non leggibile con la chiave: non si cancella nulla', async () => {
    const files: Record<string, FakeFile> = {
      [B]: { kind: 'plain', content: ORIGINAL },
      [P]: { kind: 'encrypted', key: OTHER_KEY, content: ORIGINAL },
    };
    const w = world(files, KEY);
    const { result, warnings } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'encrypted' });
    expect(Object.fromEntries(w.disk)).toEqual(files);
    expect(warnings).toHaveLength(1);
    // Il log dice perché non si apre, senza la chiave.
    expect(warnings[0]).toContain(NOT_A_DATABASE);
    expectNoKeyInLogs(warnings);
  });

  it('B e P cifrato con la chiave persa: P da parte, B torna P e si cifra con una chiave nuova', async () => {
    const w = world({
      [B]: { kind: 'plain', content: ORIGINAL },
      [P]: { kind: 'encrypted', key: OTHER_KEY, content: ORIGINAL },
    });
    const { result } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'migrated' });
    const aside = `${P}.unreadable-1000`;
    expect(names(w)).toEqual([P, aside]);
    expect(readable(w, P, KEY)).toEqual(ORIGINAL);
    expect(readable(w, aside, OTHER_KEY)).toEqual(ORIGINAL);
  });

  it('B, E e chiave persa: B torna P, E si scarta, nuova chiave', async () => {
    const w = world({
      [B]: { kind: 'plain', content: ORIGINAL },
      [E]: { kind: 'encrypted', key: OTHER_KEY, content: ORIGINAL },
    });
    const { result } = await run(w);
    expect(result?.outcome).toBe('migrated');
    expectConverged(w, result);
  });

  it('B e un P in chiaro nuovo: P (con WAL) resta da parte come stray, poi E diventa P', async () => {
    const fresh: Content = { tables: { diary_entry: [99] }, userVersion: 17 };
    const w = world(
      {
        [B]: { kind: 'plain', content: ORIGINAL },
        [E]: { kind: 'encrypted', key: KEY, content: ORIGINAL },
        [P]: { kind: 'plain', content: fresh },
        [`${P}-wal`]: { kind: 'wal', tables: { diary_entry: [100] } },
        [`${P}-shm`]: { kind: 'aux' },
      },
      KEY,
    );
    const { result } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'encrypted' });
    const stray = `${P}.stray-1000`;
    expect(names(w)).toEqual([P, stray, `${stray}-shm`, `${stray}-wal`]);
    expect(readable(w, P, KEY)).toEqual(ORIGINAL);
    expect(readable(w, stray, null)).toEqual({ tables: { diary_entry: [99, 100] }, userVersion: 17 });
  });

  it('B e un P vuoto: P resta da parte, B torna P e si cifra', async () => {
    const w = world({ [B]: { kind: 'plain', content: ORIGINAL }, [P]: { kind: 'empty' } }, KEY);
    const { result } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'migrated' });
    expect(names(w)).toEqual([P, `${P}.stray-1000`]);
    expect(readable(w, P, KEY)).toEqual(ORIGINAL);
  });
});

describe('prepareDatabase: ripiego in chiaro', () => {
  it.each<[string, BootOptions]>([
    ['export che perde una riga', { exportDropsRow: true }],
    ['export interrotto a metà (file parziale e journal)', { exportFailsHalfway: true }],
    ['checkpoint occupato', { checkpointBusy: true }],
    ['journal_mode che resta WAL', { journalModeStaysWal: true }],
    ['-wal rimasto dopo journal_mode', { journalModeLeavesSiblings: true }],
    ['quick_check non ok', { quickCheck: '*** in database main *** Page 3: btreeInitPage() returns error code 11' }],
  ])('%s: plaintext-fallback, P intatto, E cancellato', async (_label, options) => {
    const w = plaintextPhone();
    const { result, warnings } = await run(w, options);
    expect(result).toEqual({ key: null, outcome: 'plaintext-fallback' });
    expect(storedKey(w)).toBe(KEY);
    expect(w.disk.get(P)?.kind).toBe('plain');
    expect(readable(w, P, null)).toEqual(ORIGINAL);
    expect(names(w).filter((name) => name.startsWith(E))).toEqual([]);
    expect(names(w).filter((name) => name.startsWith(B))).toEqual([]);
    expect(warnings).toHaveLength(1);
    expectNoKeyInLogs(warnings);
  });

  it('dopo un ripiego la sessione scrive in chiaro e il lancio seguente cifra anche le righe nuove', async () => {
    const w = plaintextPhone();
    expect((await run(w, { exportDropsRow: true })).result?.outcome).toBe('plaintext-fallback');
    // La sessione in chiaro: l'app aggiunge una riga nel WAL.
    w.disk.set(`${P}-wal`, { kind: 'wal', tables: { diary_entry: [5] } });
    const { result } = await run(w);
    expect(result).toEqual({ key: KEY, outcome: 'migrated' });
    expect(names(w)).toEqual([P]);
    expect(readable(w, P, KEY)).toEqual({
      ...ORIGINAL,
      tables: { ...ORIGINAL.tables, diary_entry: [1, 2, 3, 4, 5] },
    });
  });
});

// ---------------------------------------------------------------------------------------
// Guasti iniettati: ogni chiamata alle porte di una migrazione in chiaro, una alla volta,
// fallisce (errore nel processo) o è l'ultima prima che il processo muoia. Le chiamate si
// contano con una migrazione pulita.
// ---------------------------------------------------------------------------------------

const SCENARIOS = {
  'senza chiave (il telefono di Enrico)': () => plaintextPhone(),
  'con la chiave già salvata': () => plaintextPhone(KEY),
} as const;
type Scenario = keyof typeof SCENARIOS;

const CLEAN_CALLS: Record<Scenario, string[]> = {
  'senza chiave (il telefono di Enrico)': (await run(plaintextPhone())).calls,
  'con la chiave già salvata': (await run(plaintextPhone(KEY))).calls,
};

const CASES = (Object.keys(SCENARIOS) as Scenario[]).flatMap((scenario) =>
  CLEAN_CALLS[scenario].flatMap((label, index) =>
    (['throw', 'die'] as const).map(
      (mode) => [`${scenario} #${index} ${mode}: ${label}`, scenario, index, mode] as const,
    ),
  ),
);

describe('prepareDatabase: guasto a ogni chiamata della migrazione', () => {
  it('la migrazione pulita fa le chiamate attese (elenco dei punti di guasto)', () => {
    const calls = CLEAN_CALLS['senza chiave (il telefono di Enrico)'];
    expect(calls[0]).toBe('keychain.get');
    expect(calls).toContain(`files.move ${P} -> ${B}`);
    expect(calls).toContain(`files.move ${E} -> ${P}`);
    expect(calls).toContain("sql.exec SELECT sqlcipher_export('encrypted')");
    expect(calls.length).toBeGreaterThan(30);
  });

  it.each(CASES)('%s', async (_name, scenario, index, mode) => {
    const w = SCENARIOS[scenario]();
    const clean = CLEAN_CALLS[scenario];
    const first = await run(w, { fault: { index, mode } });

    // Dopo il guasto i dati dell'utente ci sono ancora, in P o in B.
    expect(userDataSurvives(w)).toBe(true);
    expectNoKeyInLogs(first.warnings);

    if (mode === 'throw') {
      const migrationStart = clean.indexOf(`files.remove ${E}`);
      const swap = clean.indexOf(`files.move ${P} -> ${B}`);
      if (index < migrationStart) {
        // Chiave, recupero, classificazione: l'errore arriva al chiamante, nulla è cambiato.
        expect(first.result).toBeNull();
        expect(first.error).not.toBeNull();
        expect(w.disk.get(P)?.kind).toBe('plain');
      } else if (index < swap) {
        // Passi a-d: ripiego in chiaro, P ancora in chiaro con tutte le righe.
        expect(first.result).toEqual({ key: null, outcome: 'plaintext-fallback' });
        expect(readable(w, P, null)).toEqual(ORIGINAL);
        expect(names(w).filter((name) => name.startsWith(E))).toEqual([]);
      } else if (first.result?.outcome === 'plaintext-fallback') {
        expect(first.result.key).toBeNull();
        expect(readable(w, P, null)).toEqual(ORIGINAL);
      } else if (first.result !== null) {
        expect(first.result).toEqual({ key: KEY, outcome: 'migrated' });
        expect(readable(w, P, KEY)).toEqual(ORIGINAL);
      }
    }

    // Il lancio seguente, senza guasti, arriva al database cifrato e pulito.
    const second = await run(w);
    expect(second.error).toBeNull();
    expectConverged(w, second.result);
    expectNoKeyInLogs(second.warnings);
  });

  it('un secondo crash durante il recupero non perde nulla e il terzo lancio converge', async () => {
    const scenario: Scenario = 'senza chiave (il telefono di Enrico)';
    let combinations = 0;
    for (let i = 0; i < CLEAN_CALLS[scenario].length; i++) {
      const crashed = SCENARIOS[scenario]();
      await run(crashed, { fault: { index: i, mode: 'die' } });
      const recoveryCalls = (await run(cloneWorld(crashed))).calls.length;
      for (let j = 0; j < recoveryCalls; j++) {
        const w = cloneWorld(crashed);
        await run(w, { fault: { index: j, mode: 'die' } });
        expect(userDataSurvives(w), `crash a #${i}, poi a #${j}`).toBe(true);
        const third = await run(w);
        expectConverged(w, third.result);
        combinations++;
      }
    }
    expect(combinations).toBeGreaterThan(100);
  });
});

// ---------------------------------------------------------------------------------------
// Guasti anche durante il recupero: per ogni stato lasciato da uno scambio interrotto, ogni
// chiamata del recupero fallisce o è l'ultima prima della morte del processo.
// ---------------------------------------------------------------------------------------

const RECOVERY_SCENARIOS = {
  'solo B con il suo WAL': {
    phone: () =>
      world({ [B]: { kind: 'plain', content: STORED }, [`${B}-wal`]: { kind: 'wal', tables: PENDING } }, KEY),
    aside: null,
  },
  'B, E e un P in chiaro nuovo con WAL': {
    phone: () =>
      world(
        {
          [B]: { kind: 'plain', content: ORIGINAL },
          [E]: { kind: 'encrypted', key: KEY, content: ORIGINAL },
          [P]: { kind: 'plain', content: { tables: { diary_entry: [99] }, userVersion: 17 } },
          [`${P}-wal`]: { kind: 'wal', tables: { diary_entry: [100] } },
          [`${P}-shm`]: { kind: 'aux' },
        },
        KEY,
      ),
    aside: 'stray',
  },
  'B e P cifrato con la chiave persa': {
    phone: () =>
      world({
        [B]: { kind: 'plain', content: ORIGINAL },
        [P]: { kind: 'encrypted', key: OTHER_KEY, content: ORIGINAL },
        [`${P}-wal`]: { kind: 'wal', tables: {} },
      }),
    aside: 'unreadable',
  },
} as const;
type RecoveryScenario = keyof typeof RECOVERY_SCENARIOS;

const RECOVERY_CASES = await Promise.all(
  (Object.keys(RECOVERY_SCENARIOS) as RecoveryScenario[]).map(async (scenario) => {
    const { calls } = await run(RECOVERY_SCENARIOS[scenario].phone());
    return calls.flatMap((label, index) =>
      (['throw', 'die'] as const).map(
        (mode) => [`${scenario} #${index} ${mode}: ${label}`, scenario, index, mode] as const,
      ),
    );
  }),
).then((lists) => lists.flat());

describe('prepareDatabase: guasto a ogni chiamata del recupero', () => {
  it.each(RECOVERY_CASES)('%s', async (_name, scenario, index, mode) => {
    const { phone, aside } = RECOVERY_SCENARIOS[scenario];
    const w = phone();
    const first = await run(w, { fault: { index, mode } });
    expect(userDataSurvives(w)).toBe(true);
    expectNoKeyInLogs(first.warnings);

    const second = await run(w);
    expect(second.error).toBeNull();
    expect(second.result?.key).toBe(KEY);
    expect(storedKey(w)).toBe(KEY);
    expect(w.disk.get(P)?.kind).toBe('encrypted');
    expect(readable(w, P, KEY)).toEqual(ORIGINAL);
    // Restano solo P e, nei casi previsti, i file messi da parte (mai un -wal orfano di P).
    const others = names(w).filter((name) => name !== P);
    if (aside === null) expect(others).toEqual([]);
    else {
      expect(others.every((name) => name.startsWith(`${P}.${aside}-`))).toBe(true);
      expect(others.some((name) => !name.endsWith('-wal') && !name.endsWith('-shm'))).toBe(true);
    }
  });
});

describe('database messi da parte', () => {
  it('riconosce stray e unreadable con i loro -wal e -shm, nient’altro', () => {
    for (const name of [
      'tara.db.stray-1000',
      'tara.db.stray-1000-wal',
      'tara.db.unreadable-1733000000000',
      'tara.db.unreadable-1733000000000-shm',
    ]) {
      expect(isAsideDatabase(name), name).toBe(true);
    }
    for (const name of [
      P,
      `${P}-wal`,
      E,
      B,
      'tara.db.stray-',
      'tara.db.stray-12a',
      'tara.db.unreadable-1-journal',
      'taraxdb.stray-1',
      'ExpoSQLiteStorage',
      'altro.db.stray-1',
    ]) {
      expect(isAsideDatabase(name), name).toBe(false);
    }
  });

  it('i nomi di moveAside sono riconosciuti', async () => {
    const w = world({ [P]: { kind: 'encrypted', key: OTHER_KEY, content: ORIGINAL } });
    await run(w);
    const aside = names(w).filter((name) => name !== P);
    expect(aside.length).toBeGreaterThan(0);
    expect(aside.every(isAsideDatabase)).toBe(true);
  });

  it('cancella solo i database messi da parte', async () => {
    const removed: string[] = [];
    await clearAsideDatabases({
      list: async () => [P, `${P}-wal`, 'tara.db.stray-5', 'tara.db.stray-5-wal', 'tara.db.unreadable-6'],
      remove: async (name) => {
        removed.push(name);
      },
    });
    expect(removed).toEqual(['tara.db.stray-5', 'tara.db.stray-5-wal', 'tara.db.unreadable-6']);
  });

  it('un file che non si cancella non ferma gli altri, e alla fine arriva l’errore', async () => {
    const removed: string[] = [];
    const cause = new Error('occupato');
    const failure = await clearAsideDatabases({
      list: async () => ['tara.db.stray-5', 'tara.db.unreadable-6'],
      remove: async (name) => {
        if (name === 'tara.db.stray-5') throw cause;
        removed.push(name);
      },
    }).catch((error: unknown) => error);
    expect(removed).toEqual(['tara.db.unreadable-6']);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).cause).toBe(cause);
  });
});
