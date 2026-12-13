/**
 * Avvio dei dati sul telefono (RNF-15), prima della prima schermata: il database si prepara
 * (chiave, migrazione a SQLCipher: `dbEncryption.ts`) mentre la sessione cifrata si legge
 * (`secureSessionStorage.ts`). Poi `SQLiteProvider` apre `tara.db` e `initAppDatabase` mette la
 * chiave e migra lo schema.
 *
 * Logica pura: passi e connessioni arrivano da fuori; la colla React è `DatabaseProvider.tsx`.
 */
import type { PrepareResult } from './dbEncryption';
import { keyPragma } from './dbKey';
import { keyedDatabase, type KeyedConnection, type KeyedSource } from './keyedDatabase';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';

export interface BootSteps {
  prepareDatabase: () => Promise<PrepareResult>;
  loadSession: () => Promise<void>;
}

/** Il passo dell'avvio che è fallito; il messaggio non contiene mai una chiave. */
export class BootError extends Error {
  constructor(
    readonly step: 'database' | 'session',
    cause: unknown,
  ) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(
      `${step === 'database' ? 'Database' : 'Sessione'} non pronta all'avvio: ${detail}`,
      { cause },
    );
    this.name = 'BootError';
  }
}

/**
 * La funzione d'avvio, da creare una volta per processo (a livello di modulo). Non fa mai
 * girare due avvii insieme: React in sviluppo esegue gli effetti due volte e "Riprova" si può
 * toccare durante un avvio, e la migrazione del database non deve partire due volte. Chi
 * chiede mentre un avvio è in corso riceve quello; il successivo parte solo quando è finito,
 * cioè quando sono finiti ENTRAMBI i passi, anche se uno è già fallito. Un avvio fallito si
 * ripete da capo.
 */
export function createBoot(steps: BootSteps): () => Promise<PrepareResult> {
  let running: Promise<PrepareResult> | null = null;

  async function run(): Promise<PrepareResult> {
    const [database, session] = await Promise.allSettled([
      steps.prepareDatabase(),
      steps.loadSession(),
    ]);
    if (database.status === 'rejected') throw new BootError('database', database.reason);
    if (session.status === 'rejected') throw new BootError('session', session.reason);
    return database.value;
  }

  return () => {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };
}

/**
 * Il database dell'app con la chiave dell'avvio: le transazioni esclusive aprono la loro
 * connessione con `openConnection` e ricevono `PRAGMA key`. Chiave null: database in chiaro
 * per questo avvio (migrazione non riuscita, si riprova al prossimo).
 */
export function appDatabase(
  raw: KeyedSource,
  key: string | null,
  openConnection: () => Promise<KeyedConnection>,
): SqlDatabase {
  return keyedDatabase(raw, { keyPragma: key === null ? null : keyPragma(key), openConnection });
}

/** La connessione che SQLiteProvider apre e passa a `onInit`. */
export type AppDatabaseSource = KeyedSource & Pick<KeyedConnection, 'closeAsync'>;

/**
 * `onInit` di SQLiteProvider: chiave, controllo di SQLCipher e migrazioni. Con la chiave
 * SQLCipher è preteso: una build senza ignorerebbe `PRAGMA key` e scriverebbe in chiaro.
 *
 * Se fallisce chiude la connessione: SQLiteProvider non la chiude (la perde e basta), e
 * "Riprova" aprirebbe `tara.db` con una connessione vecchia ancora appesa al file.
 */
export async function initAppDatabase(
  raw: AppDatabaseSource,
  key: string | null,
  openConnection: () => Promise<KeyedConnection>,
): Promise<void> {
  try {
    await initDatabase(appDatabase(raw, key, openConnection), {
      key,
      requireCipher: key !== null,
    });
  } catch (error) {
    await raw.closeAsync().catch(() => undefined);
    throw error;
  }
}
