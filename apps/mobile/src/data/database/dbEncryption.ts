/**
 * Migrazione una tantum del database in chiaro a SQLCipher (RNF-15), da eseguire prima che
 * l'app apra `tara.db`. Il vincolo che comanda tutto: i dati che l'utente ha già sul telefono
 * non si perdono mai. Qualunque guasto, anche il processo ucciso a metà, lascia il database
 * in chiaro intatto, o recuperabile con sole rinomine, e il lancio seguente riprende o finisce.
 *
 * File, tutti nella cartella dei database di expo-sqlite:
 * - P = `tara.db` (con `-wal` e `-shm`), il database dell'app;
 * - E = `tara.db.enc` (con `-journal`), la copia cifrata in costruzione;
 * - B = `tara.db.plain`, il database in chiaro messo da parte durante lo scambio.
 *
 * L'argomento di sicurezza, in breve:
 * - finché lo scambio (passo e) non comincia, P non cambia contenuto: si lavora solo su E,
 *   che si può buttare in qualunque momento;
 * - lo scambio è fatto di rinomine atomiche nella stessa cartella; B nasce solo quando E è
 *   già stato verificato, quindi "B c'è" vuol dire "E, se c'è, è buono";
 * - l'unica cancellazione di un file in chiaro con dati (B) avviene solo quando P è cifrato
 *   e si apre con la chiave salvata;
 * - i file che non si capiscono (un P nuovo accanto a B, un P cifrato con la chiave persa)
 *   si spostano da parte con un suffisso `-<ts>`, mai cancellati.
 *
 * Il modulo è pura orchestrazione: file, SQLite, SecureStore e orologio arrivano dalle porte
 * (`dbEncryptionPorts.ts` per l'app, un telefono finto nei test).
 */

import { createDbKey, type KeyStore, keyLiteral, readDbKey } from './dbKey';

export const DB_NAME = 'tara.db';
export const ENCRYPTED_NAME = `${DB_NAME}.enc`;
export const BACKUP_NAME = `${DB_NAME}.plain`;

/** I file che SQLite tiene accanto a un database in WAL: viaggiano sempre con il loro file. */
const WAL_SIBLINGS = ['-wal', '-shm'] as const;
/** Gli ausiliari possibili della copia cifrata: si buttano con lei. */
const ENCRYPTED_SIBLINGS = ['-journal', '-wal', '-shm'] as const;

/** Le prime 16 byte di un database SQLite in chiaro. */
const PLAINTEXT_HEADER = 'SQLite format 3\0';

const TABLES_SQL =
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name";

/** I file della cartella dei database, per nome. */
export interface DbFiles {
  exists(name: string): Promise<boolean>;
  size(name: string): Promise<number>;
  /** Le prime 16 byte del file (meno se il file è più corto). */
  readHeader(name: string): Promise<Uint8Array>;
  /** Rinomina atomica; fallisce se `to` esiste già. */
  move(from: string, to: string): Promise<void>;
  /** Cancella il file; nessun errore se non c'è. */
  remove(name: string): Promise<void>;
  /** Il percorso assoluto, senza `file://`, per `ATTACH`. */
  path(name: string): string;
}

/** Una connessione SQLite nuova, già aperta con la chiave se richiesta. */
export interface DbConnection {
  execAsync(source: string): Promise<void>;
  getFirstAsync<T>(source: string): Promise<T | null>;
  getAllAsync<T>(source: string): Promise<T[]>;
  closeAsync(): Promise<void>;
}

export interface DbEncryptionPorts {
  files: DbFiles;
  sqlite: {
    /** Apre una connessione nuova al file; con la chiave, `PRAGMA key` è la prima istruzione. */
    open(name: string, key: string | null): Promise<DbConnection>;
  };
  keys: { store: KeyStore; randomBytes: (byteCount: number) => Promise<Uint8Array> };
  /** Per i suffissi `-<ts>` dei file messi da parte. */
  now(): number;
  /** Diagnostica: mai la chiave nei messaggi. */
  warn(message: string): void;
}

export type PrepareOutcome = 'fresh' | 'encrypted' | 'migrated' | 'plaintext-fallback' | 'key-lost';

export interface PrepareResult {
  /** La chiave con cui aprire `tara.db`; null per aprirlo in chiaro (solo nel ripiego). */
  key: string | null;
  outcome: PrepareOutcome;
}

type FileState = 'missing' | 'empty' | 'plaintext' | 'encrypted';

interface Snapshot {
  userVersion: number;
  counts: Record<string, number>;
}

/**
 * Prepara `tara.db` per l'apertura: recupera uno scambio interrotto, procura la chiave e,
 * se il database è ancora in chiaro, lo cifra.
 *
 * Esiti: 'fresh' (nessun database o vuoto: SQLCipher cifra dalla prima scrittura),
 * 'encrypted' (già cifrato), 'migrated' (appena cifrato), 'plaintext-fallback' (la cifratura
 * non è riuscita: P è intatto, l'app lo apre in chiaro per questa sessione e si riprova al
 * prossimo lancio), 'key-lost' (P cifrato ma la chiave non c'è più: P resta da parte, si
 * riparte da un database nuovo).
 *
 * Rifiuta se il SecureStore non si legge o non conserva la chiave nuova, o se il recupero
 * non riesce a rinominare: meglio un errore con "Riprova" che un database aperto alla cieca.
 */
export async function prepareDatabase(ports: DbEncryptionPorts): Promise<PrepareResult> {
  // La chiave si legge per prima: se il SecureStore fallisce non si è toccato nulla, e il
  // recupero sa se un P cifrato si può ancora aprire prima di decidere su B.
  const storedKey = await readDbKey(ports.keys.store);
  await recoverSwap(ports, storedKey);

  const state = await classify(ports.files, DB_NAME);
  if (storedKey === null && state === 'encrypted') {
    // Senza chiave il file è illeggibile: resta da parte (mai cancellato) e si riparte.
    const aside = await moveAside(ports, DB_NAME, 'unreadable');
    ports.warn(`Chiave del database assente: il database cifrato resta in ${aside}.`);
    const key = await createDbKey(ports.keys.store, ports.keys.randomBytes);
    return { key, outcome: 'key-lost' };
  }
  const key = storedKey ?? (await createDbKey(ports.keys.store, ports.keys.randomBytes));
  if (state === 'missing' || state === 'empty') return { key, outcome: 'fresh' };
  if (state === 'encrypted') return { key, outcome: 'encrypted' };
  return migrate(ports, key);
}

/**
 * Passo 1: rimette in ordine uno scambio interrotto, con sole rinomine. Senza B non c'è
 * nulla da recuperare. Con B:
 * - P cifrato e leggibile con la chiave: lo scambio era finito, B si cancella;
 * - P cifrato ma non leggibile con la chiave salvata: non si cancella nulla (P può avere
 *   dati nuovi, B è la copia in chiaro); l'apertura dirà se il problema è vero;
 * - P cifrato e chiave assente: P va da parte come `unreadable`, B torna al suo posto;
 * - P in chiaro o vuoto: qualcosa ha creato un P nuovo dopo il crash; va da parte come
 *   `stray` (può contenere righe della sessione) e si prosegue come se mancasse;
 * - P mancante: se E c'è ed esiste la chiave, E era verificato prima che B nascesse e
 *   diventa P; altrimenti B torna P e la migrazione riparte da capo.
 */
async function recoverSwap(ports: DbEncryptionPorts, key: string | null): Promise<void> {
  const { files } = ports;
  if (!(await files.exists(BACKUP_NAME))) return;
  if (await files.exists(DB_NAME)) {
    const state = await classify(files, DB_NAME);
    if (state === 'encrypted' && key !== null) {
      await finishSwap(ports, key);
      return;
    }
    const aside = await moveAside(ports, DB_NAME, state === 'encrypted' ? 'unreadable' : 'stray');
    ports.warn(`Recupero della cifratura: il database accanto a ${BACKUP_NAME} resta in ${aside}.`);
  }
  if (key !== null && (await files.exists(ENCRYPTED_NAME))) {
    await files.move(ENCRYPTED_NAME, DB_NAME);
    await finishSwap(ports, key);
    return;
  }
  await moveWithSiblings(files, BACKUP_NAME, DB_NAME);
}

/** P è cifrato e B c'è ancora: B si cancella solo se P si apre davvero con la chiave. */
async function finishSwap(ports: DbEncryptionPorts, key: string): Promise<void> {
  const failure = await openFailure(ports, DB_NAME, key);
  if (failure === null) {
    await removeBackup(ports);
    return;
  }
  ports.warn(
    `Recupero della cifratura: il database cifrato non si apre (${failure}), ${BACKUP_NAME} resta.`,
  );
}

/**
 * Passo 4: cifra un P in chiaro. I passi a-d lavorano solo su E e lasciano P con gli stessi
 * dati (checkpoint e journal_mode non cambiano il contenuto): qualunque errore lì butta E e
 * torna al ripiego in chiaro. Il passo e è lo scambio di rinomine; un suo errore si ripara
 * subito con lo stesso recupero del lancio seguente.
 */
async function migrate(ports: DbEncryptionPorts, key: string): Promise<PrepareResult> {
  const { files, sqlite } = ports;
  let step = 'a';
  let conn: DbConnection | null = null;
  try {
    // a. Una E rimasta da un tentativo fallito non vale nulla (B non c'è: il recupero l'ha
    //    già escluso).
    await removeEncryptedCopy(files);

    // b. P autosufficiente: il WAL entra nel file e il journal torna DELETE, così nessun
    //    -wal resta indietro quando P si sposta. Si fotografa il contenuto per la verifica.
    step = 'b';
    conn = await sqlite.open(DB_NAME, null);
    const checkpoint = await conn.getFirstAsync<{ busy: number }>(
      'PRAGMA wal_checkpoint(TRUNCATE)',
    );
    if (checkpoint?.busy !== 0) throw new Error('checkpoint del WAL non completato');
    const mode = await conn.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode = DELETE');
    if (mode?.journal_mode !== 'delete') {
      throw new Error(`journal_mode resta ${mode?.journal_mode}`);
    }
    const before = await snapshot(conn);

    // c. La copia cifrata. sqlcipher_export non copia user_version: si scrive a parte.
    step = 'c';
    const target = files.path(ENCRYPTED_NAME).replace(/'/g, "''");
    await conn.execAsync(`ATTACH '${target}' AS encrypted KEY ${keyLiteral(key)}`);
    await conn.execAsync("SELECT sqlcipher_export('encrypted')");
    await conn.execAsync(`PRAGMA encrypted.user_version = ${before.userVersion}`);
    await conn.execAsync('DETACH encrypted');
    await conn.closeAsync();
    conn = null;

    // d. Verifica di E con la chiave: integrità, versione, tabelle e righe uguali a P.
    step = 'd';
    conn = await sqlite.open(ENCRYPTED_NAME, key);
    const check = await conn.getAllAsync<{ quick_check: string }>('PRAGMA quick_check');
    if (check.length !== 1 || check[0]?.quick_check !== 'ok') {
      throw new Error('quick_check della copia cifrata non ok');
    }
    const after = await snapshot(conn);
    await conn.closeAsync();
    conn = null;
    const difference = compare(before, after);
    if (difference !== null) throw new Error(`copia cifrata diversa: ${difference}`);
    // Un -wal rimasto vorrebbe dire righe che lo scambio separerebbe dal loro file.
    if (await files.exists(`${DB_NAME}-wal`)) throw new Error('-wal ancora presente dopo DELETE');
    await files.remove(`${DB_NAME}-shm`);
  } catch (error) {
    if (conn !== null) await conn.closeAsync().catch(() => undefined);
    await removeEncryptedCopy(files).catch(() => undefined);
    ports.warn(
      `Cifratura del database non riuscita al passo ${step}, resta in chiaro: ` +
        errorMessage(error, key),
    );
    return { key: null, outcome: 'plaintext-fallback' };
  }

  // e. Lo scambio. Dopo P->B il database in chiaro esiste solo come B, ed E (verificato)
  //    diventa P; B si cancella per ultimo.
  try {
    await files.move(DB_NAME, BACKUP_NAME);
    await files.move(ENCRYPTED_NAME, DB_NAME);
  } catch (error) {
    ports.warn(`Scambio della cifratura interrotto: ${errorMessage(error, key)}`);
    return settleAfterSwapError(ports, key, error);
  }
  await removeBackup(ports);
  return { key, outcome: 'migrated' };
}

/**
 * Un errore a metà scambio: invece di lasciare all'app un P mancante (che expo-sqlite
 * ricreerebbe vuoto), si ripara subito con il recupero del passo 1 e si guarda cosa resta.
 */
async function settleAfterSwapError(
  ports: DbEncryptionPorts,
  key: string,
  error: unknown,
): Promise<PrepareResult> {
  try {
    await recoverSwap(ports, key);
  } catch {
    throw error;
  }
  const state = await classify(ports.files, DB_NAME);
  if (state === 'encrypted') return { key, outcome: 'migrated' };
  if (state === 'plaintext') {
    await removeEncryptedCopy(ports.files).catch(() => undefined);
    return { key: null, outcome: 'plaintext-fallback' };
  }
  throw error;
}

/** Classifica un file dalle prime 16 byte: vuoto, in chiaro o (tutto il resto) cifrato. */
async function classify(files: DbFiles, name: string): Promise<FileState> {
  if (!(await files.exists(name))) return 'missing';
  if ((await files.size(name)) === 0) return 'empty';
  const header = await files.readHeader(name);
  const text = String.fromCharCode(...header);
  return text === PLAINTEXT_HEADER ? 'plaintext' : 'encrypted';
}

/**
 * Lettura economica che con la chiave sbagliata fallisce subito (pagina 1 illeggibile).
 * null se il file si apre; altrimenti il messaggio dell'errore, con la chiave oscurata.
 */
async function openFailure(
  ports: DbEncryptionPorts,
  name: string,
  key: string,
): Promise<string | null> {
  let conn: DbConnection | null = null;
  try {
    conn = await ports.sqlite.open(name, key);
    await conn.getFirstAsync('SELECT count(*) AS n FROM sqlite_master');
    return null;
  } catch (error) {
    return errorMessage(error, key);
  } finally {
    if (conn !== null) await conn.closeAsync().catch(() => undefined);
  }
}

async function snapshot(conn: DbConnection): Promise<Snapshot> {
  const version = await conn.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const userVersion = version?.user_version;
  if (typeof userVersion !== 'number' || !Number.isInteger(userVersion) || userVersion < 0) {
    throw new Error('user_version non leggibile');
  }
  const counts: Record<string, number> = {};
  for (const { name } of await conn.getAllAsync<{ name: string }>(TABLES_SQL)) {
    const row = await conn.getFirstAsync<{ n: number }>(
      `SELECT count(*) AS n FROM ${quoteIdentifier(name)}`,
    );
    counts[name] = row?.n ?? -1;
  }
  return { userVersion, counts };
}

/** null se uguali, altrimenti cosa differisce (nessun dato dell'utente, solo nomi di tabelle). */
function compare(before: Snapshot, after: Snapshot): string | null {
  if (before.userVersion !== after.userVersion) return 'user_version';
  const tables = new Set([...Object.keys(before.counts), ...Object.keys(after.counts)]);
  for (const table of tables) {
    if (before.counts[table] !== after.counts[table]) return `righe di ${table}`;
  }
  return null;
}

/** Identificatore SQL tra virgolette doppie, con le virgolette interne raddoppiate. */
function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Sposta un database con i suoi -wal e -shm. Prima gli ausiliari, poi il file: se il
 * processo muore in mezzo, il file resta al suo posto e la volta dopo si sposta di nuovo;
 * mai un -wal orfano accanto al posto che il file ha lasciato libero.
 */
async function moveWithSiblings(files: DbFiles, from: string, to: string): Promise<void> {
  for (const suffix of WAL_SIBLINGS) {
    if (await files.exists(from + suffix)) await files.move(from + suffix, to + suffix);
  }
  await files.move(from, to);
}

/** Mette da parte P con un suffisso `-<ts>` e lo tiene: si recupera a mano, con rinomine. */
async function moveAside(
  ports: DbEncryptionPorts,
  name: string,
  reason: 'stray' | 'unreadable',
): Promise<string> {
  const aside = `${name}.${reason}-${ports.now()}`;
  await moveWithSiblings(ports.files, name, aside);
  return aside;
}

async function removeEncryptedCopy(files: DbFiles): Promise<void> {
  await files.remove(ENCRYPTED_NAME);
  for (const suffix of ENCRYPTED_SIBLINGS) await files.remove(ENCRYPTED_NAME + suffix);
}

/**
 * Cancella B e gli ausiliari rimasti, quando P cifrato è già al suo posto. Senza fretta:
 * se non riesce, B resta (un residuo in chiaro, non una perdita) e il recupero del lancio
 * seguente ci riprova.
 */
async function removeBackup(ports: DbEncryptionPorts): Promise<void> {
  const names = [BACKUP_NAME, ...WAL_SIBLINGS.map((suffix) => BACKUP_NAME + suffix)];
  names.push(...ENCRYPTED_SIBLINGS.map((suffix) => ENCRYPTED_NAME + suffix));
  for (const name of names) {
    try {
      await ports.files.remove(name);
    } catch (error) {
      ports.warn(`Pulizia della cifratura rimandata (${name}): ${errorMessage(error, null)}`);
    }
  }
}

/** Il messaggio di un errore, con la chiave oscurata se mai ci finisse dentro. */
function errorMessage(error: unknown, key: string | null): string {
  const message = error instanceof Error ? error.message : String(error);
  return key === null ? message : message.split(key).join('[chiave]');
}

/** I database messi da parte da `moveAside`, con i loro -wal e -shm. */
const ASIDE_PATTERN = /^tara\.db\.(?:stray|unreadable)-\d+(?:-wal|-shm)?$/;

/** Vero per un database messo da parte (`tara.db.stray-<ts>`, `tara.db.unreadable-<ts>`). */
export function isAsideDatabase(name: string): boolean {
  return ASIDE_PATTERN.test(name);
}

export interface AsideDatabasesPorts {
  /** I nomi dei file nella cartella dei database. */
  list(): Promise<string[]>;
  /** Cancella il file; nessun errore se non c'è. */
  remove(name: string): Promise<void>;
}

/**
 * Cancella i database messi da parte: possono contenere dati di salute (in chiaro gli
 * `stray`, cifrati con una chiave persa gli `unreadable`), e chi chiede di cancellare i dati
 * dal telefono non deve trovarli ancora lì (RNF-09b, RNF-15). Un file che non si cancella
 * non ferma gli altri; alla fine arriva un errore che lo dice, con la prima causa.
 */
export async function clearAsideDatabases(ports: AsideDatabasesPorts): Promise<void> {
  const failures: unknown[] = [];
  for (const name of await ports.list()) {
    if (!isAsideDatabase(name)) continue;
    try {
      await ports.remove(name);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Non sono riuscito a cancellare ${failures.length} database messi da parte.`, {
      cause: failures[0],
    });
  }
}
