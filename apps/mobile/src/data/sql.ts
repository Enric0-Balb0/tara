/**
 * La parte di `SQLiteDatabase` di expo-sqlite che usa lo strato dati. Il database
 * dell'app la soddisfa così com'è; nei test la implementa `node:sqlite` in memoria
 * (`testing/nodeDatabase.ts`), così l'SQL si prova vero anche in Node.
 */

export type SqlValue = string | number | null;

export interface SqlDatabase {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: SqlValue[]): Promise<{ changes: number }>;
  getAllAsync<T>(source: string, ...params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(source: string, ...params: SqlValue[]): Promise<T | null>;
  /**
   * Lettura sincrona, solo per ciò che decide la prima schermata (il consenso): niente
   * attesa e niente schermata sbagliata per un istante. Il resto passa dalle versioni Async.
   */
  getFirstSync<T>(source: string, ...params: SqlValue[]): T | null;
  /**
   * Solo le query fatte su `txn` stanno nella transazione. In expo-sqlite `txn` è una
   * connessione nuova: le pragma della connessione principale (es. `foreign_keys`) lì
   * non valgono, quindi l'SQL della transazione non deve dipenderne. Nel compito si scrive solo
   * con `txn`: una scrittura sul database principale aspetterebbe questa e fallirebbe.
   */
  withExclusiveTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void>;
  /**
   * Transazione sulla connessione principale, con le sue pragma (foreign_keys e
   * busy_timeout). Per scritture brevi di più istruzioni: una query fatta altrove mentre è
   * aperta ci finisce dentro, quindi il compito deve restare corto.
   *
   * Una alla volta, in coda con le esclusive: se altrove ce n'è una aperta questa la aspetta.
   * Per questo il compito, di una normale o di un'esclusiva, non deve chiamare niente che apra
   * un'altra transazione su questo database: resterebbero in attesa per sempre tutte e due, e
   * anche le successive. Ciò che serve dentro un'altra transazione sta in una funzione a parte
   * che non la apre (come `writeWeight` per `setWeight`).
   */
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

/** Quanto basta per una lettura sincrona. */
export type SqlSyncReader = Pick<SqlDatabase, 'getFirstSync'>;
