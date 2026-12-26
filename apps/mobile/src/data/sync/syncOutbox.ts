/**
 * Coda delle modifiche personali (RNF-03): i trigger del database accodano ogni riga
 * sincronizzata che cambia (`sync_outbox`); qui si leggono, si tolgono dopo la conferma del
 * server e si rimettono in coda. Una voce è una riga, non una modifica: più scritture sulla
 * stessa riga prima dell'invio ne fanno una sola.
 */

import { newId } from '@/domain/ids';

import type { SqlDatabase } from '../database/sql';
import { SYNC_TABLES, syncKey } from './syncContract';

const DEVICE_KEY = 'device_id';

/** Una voce della coda, come la leggono e la confermano il push e il giro di sincronizzazione. */
export interface QueuedEntry {
  table: string;
  rowKey: string;
  queuedAt: string;
}

/** L'identificativo di questo telefono (UUIDv7), creato e salvato alla prima richiesta. */
export async function deviceId(db: SqlDatabase): Promise<string> {
  const read = () =>
    db.getFirstAsync<{ value: string }>('SELECT value FROM sync_state WHERE key = ?', DEVICE_KEY);
  const existing = await read();
  if (existing) return existing.value;
  // Se due chiamate partono insieme vince la prima scrittura, e tutte leggono quella.
  await db.runAsync(
    'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING',
    DEVICE_KEY,
    newId(),
  );
  const created = await read();
  if (!created) throw new Error('device_id non salvato');
  return created.value;
}

/** Le voci da inviare: quelle rifiutate dal server (con `last_error`) non contano. */
export async function pendingCount(db: SqlDatabase, userId: string): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT count(*) AS count FROM sync_outbox WHERE user_id = ? AND last_error IS NULL',
    userId,
  );
  return row?.count ?? 0;
}

/** Le voci rifiutate dal server (con `last_error`): restano finché la riga non cambia. */
export async function rejectedCount(db: SqlDatabase, userId: string): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT count(*) AS count FROM sync_outbox WHERE user_id = ? AND last_error IS NOT NULL',
    userId,
  );
  return row?.count ?? 0;
}

/** Le voci da inviare di una tabella, dalla più vecchia. */
export async function queuedKeys(
  db: SqlDatabase,
  userId: string,
  table: string,
): Promise<{ rowKey: string; queuedAt: string }[]> {
  return db.getAllAsync<{ rowKey: string; queuedAt: string }>(
    `SELECT row_key AS rowKey, queued_at AS queuedAt FROM sync_outbox
     WHERE user_id = ? AND table_name = ? AND last_error IS NULL
     ORDER BY queued_at, row_key`,
    userId,
    table,
  );
}

/**
 * Toglie dalla coda le voci confermate dal server e segna questo telefono come l'origine
 * dell'ultima scrittura di quelle righe. Toglie solo le voci con lo stesso `queued_at` letto:
 * una riga modificata dopo la lettura resta in coda e va rimandata.
 */
export async function ackQueued(
  db: SqlDatabase,
  userId: string,
  entries: readonly QueuedEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  const device = await deviceId(db);
  await db.withTransactionAsync(async (txn) => {
    for (const entry of entries) {
      await txn.runAsync(
        `DELETE FROM sync_outbox
         WHERE user_id = ? AND table_name = ? AND row_key = ? AND queued_at = ?`,
        userId,
        entry.table,
        entry.rowKey,
        entry.queuedAt,
      );
      await txn.runAsync(
        `INSERT INTO sync_row_origin (user_id, table_name, row_key, origin_device)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, table_name, row_key) DO UPDATE SET origin_device = excluded.origin_device`,
        userId,
        entry.table,
        entry.rowKey,
        device,
      );
    }
  });
}

/**
 * Segna una voce come rifiutata dal server, con il motivo. Vale solo se la voce ha ancora il
 * `queued_at` inviato: una riga cambiata durante il push resta da rimandare. Una nuova
 * modifica della riga toglie il rifiuto (lo fa il trigger).
 */
export async function markRejected(
  db: SqlDatabase,
  userId: string,
  entry: QueuedEntry,
  reason: string,
): Promise<void> {
  await db.runAsync(
    `UPDATE sync_outbox SET attempts = attempts + 1, last_error = ?
     WHERE user_id = ? AND table_name = ? AND row_key = ? AND queued_at = ?`,
    reason,
    userId,
    entry.table,
    entry.rowKey,
    entry.queuedAt,
  );
}

/** Rimette in coda tutte le righe sincronizzate dell'utente, anche quelle già rifiutate. */
export async function requeueAll(db: SqlDatabase, userId: string): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    for (const table of SYNC_TABLES) {
      const [key] = syncKey(table);
      await txn.runAsync(
        `INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at)
         SELECT user_id, ?, json_array(${key}), strftime('%Y-%m-%dT%H:%M:%fZ','now')
         FROM ${table} WHERE user_id = ?
         ON CONFLICT (user_id, table_name, row_key) DO UPDATE SET
           queued_at = CASE WHEN excluded.queued_at > sync_outbox.queued_at THEN excluded.queued_at
             ELSE strftime('%Y-%m-%dT%H:%M:%fZ', sync_outbox.queued_at, '+0.001 seconds') END,
           attempts = 0, last_error = NULL`,
        table,
        userId,
      );
    }
  });
}

/** Il segno di "chiedi al prossimo giro un pull completo" dell'utente, in `sync_state`. */
export const resyncKey = (userId: string) => `resync:${userId}`;

/** Una modifica rifiutata dal server, per la schermata della sincronizzazione. */
export interface RejectedEntry {
  table: string;
  rowKey: string;
  reason: string;
  queuedAt: string;
}

/** Le voci rifiutate dell'utente, dalla più vecchia. */
export async function rejectedEntries(db: SqlDatabase, userId: string): Promise<RejectedEntry[]> {
  return db.getAllAsync<RejectedEntry>(
    `SELECT table_name AS "table", row_key AS rowKey, last_error AS reason, queued_at AS queuedAt
     FROM sync_outbox WHERE user_id = ? AND last_error IS NOT NULL
     ORDER BY queued_at, table_name, row_key`,
    userId,
  );
}

/**
 * "Scarta la modifica": toglie la voce rifiutata e chiede al prossimo giro un pull completo
 * (`resyncKey`), che riporta la riga com'è sul server o la toglie se il server non l'ha.
 * Un pull normale non basta: la riga del server può essere già passata. Non fa niente se la
 * voce non è più rifiutata (la riga è cambiata di nuovo ed è in coda). Restituisce se l'ha tolta.
 */
export async function discardRejected(
  db: SqlDatabase,
  userId: string,
  table: string,
  rowKey: string,
): Promise<boolean> {
  let discarded = false;
  await db.withTransactionAsync(async (txn) => {
    const result = await txn.runAsync(
      `DELETE FROM sync_outbox
       WHERE user_id = ? AND table_name = ? AND row_key = ? AND last_error IS NOT NULL`,
      userId,
      table,
      rowKey,
    );
    discarded = result.changes > 0;
    if (!discarded) return;
    // Un valore nuovo a ogni scarto: il giro toglie il segno solo se è quello che ha letto.
    await txn.runAsync(
      `INSERT INTO sync_state (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      resyncKey(userId),
      newId(),
    );
  });
  return discarded;
}

/**
 * Un segno che cambia a ogni scrittura in coda dell'utente: numero di voci e `queued_at` più
 * recente, che cresce a ogni nuova modifica anche della stessa riga. Serve a notare le
 * scritture controllando la coda ogni tanto.
 */
export async function outboxMark(db: SqlDatabase, userId: string): Promise<string> {
  const row = await db.getFirstAsync<{ count: number; latest: string | null }>(
    'SELECT count(*) AS count, max(queued_at) AS latest FROM sync_outbox WHERE user_id = ?',
    userId,
  );
  return `${row?.count ?? 0}|${row?.latest ?? ''}`;
}
