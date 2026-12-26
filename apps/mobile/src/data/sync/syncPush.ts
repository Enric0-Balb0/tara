/**
 * Invio della coda (RNF-03, spec 6.3): legge ogni riga in coda com'è adesso e la manda a
 * lotti, prima le righe di consenso da sole (senza consenso il server rifiuta i dati), poi le
 * altre dai genitori ai figli. Dopo la risposta toglie solo le voci con lo stesso `queued_at`:
 * una riga cambiata durante l'invio resta in coda e riparte.
 */

import { SCHEMA_VERSION } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import {
  type Change,
  pushChanges,
  type PushResult,
  type SyncApiOptions,
  type SyncFailure,
} from './syncApi';
import { applyRows, withApplying } from './syncApply';
import { SYNC_TABLES, syncKey } from './syncContract';
import { ackQueued, deviceId, markRejected, type QueuedEntry, queuedKeys } from './syncOutbox';
import { readWireRow } from './syncRows';

export type PushOutcome =
  | { kind: 'ok'; pushed: number; rejected: number; recipesTouched: boolean }
  | { kind: 'failed'; reason: SyncFailure };

/**
 * Il token e il timeout della prossima richiesta, chiesti subito prima di farla; null se
 * l'utente non c'è più (uscito, o un altro utente sul telefono): allora non si invia niente.
 */
export type RequestAuth = () => Promise<{ token: string; timeoutMs: number } | null>;

/** Un token fisso con il timeout delle opzioni, o `RequestAuth` per ogni richiesta. */
export type PushAuth = string | RequestAuth;

export interface PushOptions extends SyncApiOptions {
  /** Istante delle scritture del telefono nell'applicare le righe `stale`. */
  now?: Date;
}

const MAX_ROWS = 500;
/** Margine sotto il megabyte del server per corpo della richiesta. */
const MAX_BYTES = 900_000;
const ENVELOPE_BYTES = 200;

interface Totals {
  pushed: number;
  rejected: number;
  /** Righe `stale` di food, recipe o recipe_item applicate: le ricette vanno ricalcolate. */
  recipesTouched: boolean;
}

interface Pending {
  entry: QueuedEntry;
  change: Change;
}

/** Byte UTF-8 di una stringa, senza dipendere da TextEncoder. */
function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4; // coppia surrogata: un carattere da 4 byte
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

function matches(result: PushResult, change: Change): boolean {
  return (
    result.table === change.table &&
    syncKey(change.table).every((column) => result.key[column] === String(change.row[column]))
  );
}

/** Invia un lotto e ne registra l'esito; null se è andato, altrimenti il fallimento. */
async function sendBatch(
  db: SqlDatabase,
  userId: string,
  auth: PushAuth,
  opts: PushOptions,
  batch: readonly Pending[],
  totals: Totals,
): Promise<SyncFailure | null> {
  const slot =
    typeof auth === 'string' ? { token: auth, timeoutMs: opts.timeoutMs } : await auth();
  // Senza sessione il lotto resta in coda, intatto.
  if (slot === null) return 'unauthorized';
  const response = await pushChanges(
    slot.token,
    {
      device_id: await deviceId(db),
      schema_version: SCHEMA_VERSION,
      changes: batch.map((pending) => pending.change),
    },
    { ...opts, timeoutMs: slot.timeoutMs },
  );
  // Ogni fallimento (anche il 403 del consenso) lascia in coda tutte le righe del lotto.
  if (response.kind === 'failed') return response.reason;
  const { results } = response;
  if (
    results.length !== batch.length ||
    results.some((result, index) => !matches(result, batch[index]!.change))
  ) {
    return 'invalid';
  }

  const acked: QueuedEntry[] = [];
  const stale: { entry: QueuedEntry; row: Record<string, unknown> }[] = [];
  for (const [index, result] of results.entries()) {
    const { entry } = batch[index]!;
    if (result.status === 'applied' || (result.status === 'stale' && result.row === null)) {
      acked.push(entry);
    } else if (result.status === 'stale' && result.row !== null) {
      stale.push({ entry, row: result.row });
    } else {
      await markRejected(db, userId, entry, result.reason ?? result.status);
      totals.rejected += 1;
    }
  }
  await ackQueued(db, userId, acked);
  if (stale.length > 0) {
    // Vince il server, tranne quando la riga è cambiata qui durante l'invio: quella resta in
    // coda e la prossima richiesta la confronta di nuovo.
    await withApplying(db, async (txn) => {
      for (const { entry, row } of stale) {
        const current = await txn.getFirstAsync<{ queued_at: string }>(
          'SELECT queued_at FROM sync_outbox WHERE user_id = ? AND table_name = ? AND row_key = ?',
          userId,
          entry.table,
          entry.rowKey,
        );
        if (current?.queued_at !== entry.queuedAt) continue;
        const applied = await applyRows(txn, userId, [{ table: entry.table, row }], {
          now: opts.now,
          unconditional: true,
        });
        if (applied.recipesTouched) totals.recipesTouched = true;
        // La riga saltata (chiave naturale persa contro una locale) esce dalla coda ma non conta.
        totals.pushed += applied.applied;
        await txn.runAsync(
          `DELETE FROM sync_outbox
           WHERE user_id = ? AND table_name = ? AND row_key = ? AND queued_at = ?`,
          userId,
          entry.table,
          entry.rowKey,
          entry.queuedAt,
        );
      }
    });
  }
  totals.pushed += acked.length;
  return null;
}

/** Invia le righe in coda delle tabelle date, in quell'ordine, a lotti. */
async function pushTables(
  db: SqlDatabase,
  userId: string,
  auth: PushAuth,
  opts: PushOptions,
  tables: readonly string[],
): Promise<PushOutcome> {
  const totals: Totals = { pushed: 0, rejected: 0, recipesTouched: false };
  let batch: Pending[] = [];
  let bytes = ENVELOPE_BYTES;
  for (const table of tables) {
    for (const queued of await queuedKeys(db, userId, table)) {
      const entry: QueuedEntry = { table, ...queued };
      const row = await readWireRow(db, userId, table, entry.rowKey);
      if (!row) {
        // Riga sparita (cancellata davvero): non c'è niente da inviare.
        await db.runAsync(
          `DELETE FROM sync_outbox
           WHERE user_id = ? AND table_name = ? AND row_key = ? AND queued_at = ?`,
          userId,
          table,
          entry.rowKey,
          entry.queuedAt,
        );
        continue;
      }
      const change: Change = { table, row };
      const size = utf8Length(JSON.stringify(change)) + 1;
      if (ENVELOPE_BYTES + size > MAX_BYTES) {
        // Da sola supera il limite del server (413 a ogni giro): rifiutata qui, senza inviarla.
        await markRejected(db, userId, entry, 'too_large');
        totals.rejected += 1;
        continue;
      }
      if (batch.length > 0 && (batch.length >= MAX_ROWS || bytes + size > MAX_BYTES)) {
        const failure = await sendBatch(db, userId, auth, opts, batch, totals);
        if (failure) return { kind: 'failed', reason: failure };
        batch = [];
        bytes = ENVELOPE_BYTES;
      }
      batch.push({ entry, change });
      bytes += size;
    }
  }
  if (batch.length > 0) {
    const failure = await sendBatch(db, userId, auth, opts, batch, totals);
    if (failure) return { kind: 'failed', reason: failure };
  }
  return { kind: 'ok', ...totals };
}

/** Solo le righe di consenso, in una richiesta a sé: va prima di ogni altro dato (e del pull). */
export function pushConsent(
  db: SqlDatabase,
  userId: string,
  auth: PushAuth,
  opts: PushOptions,
): Promise<PushOutcome> {
  return pushTables(db, userId, auth, opts, ['consent_record']);
}

/** Tutta la coda dell'utente: prima il consenso, poi il resto in ordine genitori → figli. */
export async function pushOutbox(
  db: SqlDatabase,
  userId: string,
  auth: PushAuth,
  opts: PushOptions,
): Promise<PushOutcome> {
  const consent = await pushConsent(db, userId, auth, opts);
  if (consent.kind === 'failed') return consent;
  const rest = await pushTables(
    db,
    userId,
    auth,
    opts,
    SYNC_TABLES.filter((table) => table !== 'consent_record'),
  );
  if (rest.kind === 'failed') return rest;
  return {
    kind: 'ok',
    pushed: consent.pushed + rest.pushed,
    rejected: consent.rejected + rest.rejected,
    recipesTouched: consent.recipesTouched || rest.recipesTouched,
  };
}
