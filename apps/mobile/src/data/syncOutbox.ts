/**
 * Coda delle modifiche personali (RNF-03): i trigger del database accodano ogni riga
 * sincronizzata che cambia (`sync_outbox`); qui si leggono, si tolgono dopo la conferma del
 * server e si rimettono in coda. Una voce è una riga, non una modifica: più scritture sulla
 * stessa riga prima dell'invio ne fanno una sola.
 */

import { newId } from '@/domain/ids';

import type { SqlDatabase } from './sql';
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
  await db.withTransactionAsync(async () => {
    for (const entry of entries) {
      await db.runAsync(
        `DELETE FROM sync_outbox
         WHERE user_id = ? AND table_name = ? AND row_key = ? AND queued_at = ?`,
        userId,
        entry.table,
        entry.rowKey,
        entry.queuedAt,
      );
      await db.runAsync(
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
  await db.withTransactionAsync(async () => {
    for (const table of SYNC_TABLES) {
      const [key] = syncKey(table);
      await db.runAsync(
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
