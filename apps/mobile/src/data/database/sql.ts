/**
 * La parte di `SQLiteDatabase` di expo-sqlite che usa lo strato dati. Il database
 * dell'app la soddisfa così com'è; nei test la implementa `node:sqlite` in memoria
 * (`data/testing/nodeDatabase.ts`), così l'SQL si prova vero anche in Node.
 */

export type SqlValue = string | number | null;

export interface SqlDatabase {
  /**
   * Sul database principale `execAsync` e `runAsync` aspettano in coda le scritture e le
   * transazioni chieste prima. Dentro un compito si usano quelle di `txn`, che non aspettano:
   * quelle del database principale aspetterebbero la fine del compito stesso, per sempre.
   */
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
   * non valgono, quindi l'SQL della transazione non deve dipenderne. Nel compito si usa solo
   * `txn`: una scrittura sul database principale aspetterebbe questa per sempre.
   */
  withExclusiveTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void>;
  /**
   * Transazione sulla connessione principale, con le sue pragma (foreign_keys e
   * busy_timeout). Per scritture brevi di più istruzioni: una lettura fatta altrove mentre è
   * aperta ne vede i dati non ancora confermati, quindi il compito deve restare corto.
   *
   * Una alla volta, in coda con le esclusive e le scritture singole. Per questo il compito, di una
   * normale o di un'esclusiva, usa solo `txn`: una scrittura o un'altra transazione su questo
   * database resterebbe in attesa per sempre, e con lei tutte le successive. Ciò che serve dentro
   * un'altra transazione sta in una funzione a parte che non la apre (come `writeWeight` per
   * `setWeight`).
   */
  withTransactionAsync(task: (txn: SqlDatabase) => Promise<void>): Promise<void>;
}

/** Quanto basta per una lettura sincrona. */
export type SqlSyncReader = Pick<SqlDatabase, 'getFirstSync'>;
