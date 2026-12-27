/**
 * Applicazione delle righe arrivate dal server (RNF-03, spec 6.3): dentro una transazione
 * esclusiva con `applying` scritto, così i trigger tacciono solo per queste righe. Una riga
 * in coda che vince resta com'è e partirà con il prossimo invio; le altre si sovrascrivono.
 * Le chiavi naturali e i nomi dei pasti si risolvono qui, e quello che il telefono cambia
 * per risolverli si accoda a mano (i trigger tacciono).
 */

import type { SqlDatabase } from '../database/sql';
import type { Change } from './syncApi';
import { SYNC_TABLES, syncKey } from './syncContract';
import { deviceId } from './syncOutbox';
import { type RowVersion, rowKeyOf, versionWins, type WireRow, writeWireRow } from './syncRows';

export interface ApplyOptions {
  /** Istante delle scritture del telefono (tombstone, rinomina). */
  now?: Date;
  /** Applica la riga anche se quella locale in coda vincerebbe: i risultati `stale`. */
  unconditional?: boolean;
}

/** Tabelle senza figli con una chiave naturale tra le righe vive (spec 6.2), oltre a user_id. */
export const NATURAL_KEYS: Readonly<Record<string, readonly string[]>> = {
  day_type_target: ['day_type_id', 'valid_from'],
  day_plan: ['date'],
  day_type_water: ['day_type_id'],
  favorite_food: ['food_id'],
  weight_entry: ['date'],
  diary_entry: ['date', 'plan_item_id'],
  supplement_intake: ['date', 'dose_id'],
};

const RECIPE_TABLES = new Set(['food', 'recipe', 'recipe_item']);
const NAME_CLASH = 'unique:meal_slot_name_once';

/**
 * Apre la transazione esclusiva in cui si applicano le righe: chiavi esterne controllate al
 * commit, `applying` scritto all'inizio e tolto prima del commit. Chi chiama ci aggiunge le
 * sue scritture (il cursore del pull) sulla stessa `txn`.
 */
export async function withApplying(
  db: SqlDatabase,
  task: (txn: SqlDatabase) => Promise<void>,
): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync('PRAGMA defer_foreign_keys = ON');
    await txn.runAsync(
      `INSERT INTO sync_state (key, value) VALUES ('applying', '1')
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    );
    await task(txn);
    await txn.runAsync("DELETE FROM sync_state WHERE key = 'applying'");
  });
}

/** Accoda una riga a mano, come i trigger (che dentro `withApplying` tacciono). */
export async function queueRow(txn: SqlDatabase, userId: string, table: string, rowKey: string) {
  await txn.runAsync(
    `INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at)
     VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT (user_id, table_name, row_key) DO UPDATE SET
       queued_at = CASE WHEN excluded.queued_at > sync_outbox.queued_at THEN excluded.queued_at
         ELSE strftime('%Y-%m-%dT%H:%M:%fZ', sync_outbox.queued_at, '+0.001 seconds') END,
       attempts = 0, last_error = NULL`,
    userId,
    table,
    rowKey,
  );
}

/** Se la riga è in coda (e non rifiutata) la versione locale è di questo telefono. */
async function isQueued(txn: SqlDatabase, userId: string, table: string, rowKey: string) {
  const entry = await txn.getFirstAsync<{ queued: number }>(
    `SELECT 1 AS queued FROM sync_outbox
     WHERE user_id = ? AND table_name = ? AND row_key = ? AND last_error IS NULL`,
    userId,
    table,
    rowKey,
  );
  return entry !== null;
}

/** Versione di una riga locale: questo telefono se è in coda, altrimenti l'origine nota. */
async function localVersion(
  txn: SqlDatabase,
  userId: string,
  table: string,
  rowKey: string,
  updatedAt: string,
  device: string,
): Promise<RowVersion> {
  if (await isQueued(txn, userId, table, rowKey)) {
    return { updated_at: updatedAt, origin_device: device };
  }
  const origin = await txn.getFirstAsync<{ origin_device: string }>(
    `SELECT origin_device FROM sync_row_origin
     WHERE user_id = ? AND table_name = ? AND row_key = ?`,
    userId,
    table,
    rowKey,
  );
  return { updated_at: updatedAt, origin_device: origin?.origin_device ?? '' };
}

/**
 * Istante di una scrittura fatta qui per risolvere un conflitto: almeno `now` e un
 * millisecondo sopra ogni versione che risolve. Con l'orologio del telefono indietro, una
 * rinomina o un tombstone datati `now` perderebbero sul server, tornerebbero `stale` e si
 * rifarebbero a ogni giro.
 */
export function stampAbove(now: string, ...versions: unknown[]): string {
  let stamp = Date.parse(now);
  for (const version of versions) {
    const at = typeof version === 'string' ? Date.parse(version) : NaN;
    if (!Number.isNaN(at) && at + 1 > stamp) stamp = at + 1;
  }
  return new Date(stamp).toISOString();
}

const incomingVersion = (row: WireRow): RowVersion => ({
  updated_at: typeof row.updated_at === 'string' ? row.updated_at : '',
  // Il server non dice da quale dispositivo viene la riga: a parità di istante perde.
  origin_device: '',
});

/**
 * Un'altra riga viva con la stessa chiave naturale: se vince quella in arrivo, la locale
 * diventa un tombstone e si accoda; altrimenti la riga in arrivo si salta (false).
 */
async function settleNaturalKey(
  txn: SqlDatabase,
  userId: string,
  table: string,
  row: WireRow,
  device: string,
  now: string,
): Promise<boolean> {
  const columns = NATURAL_KEYS[table];
  if (!columns || columns.some((column) => row[column] === null || row[column] === undefined)) {
    return true;
  }
  const rivals = await txn.getAllAsync<{ id: string; updated_at: string }>(
    `SELECT id, updated_at FROM ${table}
     WHERE user_id = ? AND deleted_at IS NULL AND id <> ?
       AND ${columns.map((column) => `${column} = ?`).join(' AND ')}`,
    userId,
    String(row.id),
    ...columns.map((column) => String(row[column])),
  );
  for (const rival of rivals) {
    const key = rowKeyOf(table, rival);
    const local = await localVersion(txn, userId, table, key, rival.updated_at, device);
    if (versionWins(local, incomingVersion(row))) return false;
  }
  for (const rival of rivals) {
    const stamp = stampAbove(now, row.updated_at, rival.updated_at);
    await txn.runAsync(
      `UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      stamp,
      stamp,
      rival.id,
    );
    await queueRow(txn, userId, table, rowKeyOf(table, rival));
  }
  return true;
}

/**
 * Un pasto attivo in arrivo con il nome di un pasto attivo locale prende "<nome> (2)" (o il
 * primo numero libero) e riparte verso il server (spec 6.8 punto 3). Null se il nome è libero.
 */
async function renameOnClash(
  txn: SqlDatabase,
  userId: string,
  row: WireRow,
  now: string,
): Promise<WireRow | null> {
  if ((row.archived_at ?? null) !== null) return null;
  const taken = async (name: string) =>
    txn.getAllAsync<{ id: string }>(
      `SELECT id FROM meal_slot
       WHERE user_id = ? AND id <> ? AND deleted_at IS NULL AND archived_at IS NULL
         AND lower(trim(name)) = lower(trim(?))`,
      userId,
      String(row.id),
      name,
    );
  const base = String(row.name).trim();
  const clashing = await taken(base);
  if (clashing.length === 0) return null;
  // Il pasto locale rifiutato per lo stesso nome ora può ripartire.
  for (const slot of clashing) {
    await txn.runAsync(
      `UPDATE sync_outbox SET last_error = NULL, attempts = 0
       WHERE user_id = ? AND table_name = 'meal_slot' AND row_key = ? AND last_error = ?`,
      userId,
      rowKeyOf('meal_slot', slot),
      NAME_CLASH,
    );
  }
  let suffix = 2;
  while ((await taken(`${base} (${suffix})`)).length > 0) suffix += 1;
  return { ...row, name: `${base} (${suffix})`, updated_at: stampAbove(now, row.updated_at) };
}

/**
 * Applica le righe del server dentro una transazione aperta da `withApplying`, nell'ordine
 * dato (le chiavi esterne si controllano al commit). Le righe di altri utenti si saltano.
 */
export async function applyRows(
  txn: SqlDatabase,
  userId: string,
  rows: readonly Change[],
  options: ApplyOptions = {},
): Promise<{ applied: number; recipesTouched: boolean }> {
  const now = (options.now ?? new Date()).toISOString();
  const device = await deviceId(txn);
  let applied = 0;
  let recipesTouched = false;
  for (const { table, row } of rows) {
    if (!SYNC_TABLES.includes(table) || row.user_id !== userId) continue;
    const rowKey = rowKeyOf(table, row);

    if (!options.unconditional && (await isQueued(txn, userId, table, rowKey))) {
      const local = await txn.getFirstAsync<{ updated_at: string | null }>(
        `SELECT updated_at FROM ${table} WHERE user_id = ? AND ${syncKey(table)
          .map((column) => `${column} = ?`)
          .join(' AND ')}`,
        userId,
        ...(JSON.parse(rowKey) as string[]),
      );
      if (
        local &&
        versionWins(
          { updated_at: local.updated_at ?? '', origin_device: device },
          incomingVersion(row),
        )
      ) {
        continue;
      }
    }

    let write = row;
    let renamed = false;
    if ((row.deleted_at ?? null) === null) {
      // Anche per una riga `stale` (unconditional): se perde contro una rivale locale in coda
      // si salta, e la rivale, datata sopra, la sostituirà sul server con il prossimo invio.
      if (!(await settleNaturalKey(txn, userId, table, row, device, now))) continue;
      if (table === 'meal_slot') {
        const other = await renameOnClash(txn, userId, row, now);
        if (other) {
          write = other;
          renamed = true;
        }
      }
    }

    await writeWireRow(txn, table, write);
    await txn.runAsync(
      'DELETE FROM sync_outbox WHERE user_id = ? AND table_name = ? AND row_key = ?',
      userId,
      table,
      rowKey,
    );
    await txn.runAsync(
      `INSERT INTO sync_row_origin (user_id, table_name, row_key, origin_device)
       VALUES (?, ?, ?, '')
       ON CONFLICT (user_id, table_name, row_key) DO UPDATE SET origin_device = ''`,
      userId,
      table,
      rowKey,
    );
    if (renamed) await queueRow(txn, userId, table, rowKey);
    applied += 1;
    if (RECIPE_TABLES.has(table)) recipesTouched = true;
  }
  return { applied, recipesTouched };
}
