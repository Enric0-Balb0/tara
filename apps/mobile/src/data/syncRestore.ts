/**
 * Ripristino al primo avvio e unione per nome (RNF-03, spec 6.8, decisione D2).
 *
 * Su un telefono che non ha ancora fatto il primo pull per l'utente i pasti e i tipi di
 * giornata predefiniti non si creano: prima arriva il ripristino dal server, e Oggi intanto
 * dice "Recupero i tuoi dati…". Se il primo pull non arriva entro l'attesa (niente rete, o il
 * server non risponde) i predefiniti si creano come prima; al primo pull riuscito l'unione
 * per nome li fa coincidere con quelli del server, senza doppioni e senza perdere voci.
 */

import type { SqlDatabase } from './sql';
import type { Change } from './syncApi';
import { NATURAL_KEYS, queueRow, stampAbove } from './syncApply';
import type { SyncOutcome } from './syncEngine';
import { childLinks } from './syncLinks';
import { rowKeyOf } from './syncRows';

/** Il primo pull riuscito per l'utente su questo telefono: '1'. */
export const initialPullKey = (userId: string) => `initial_pull_done:${userId}`;
/** L'attesa del primo pull è finita senza ripristino: i predefiniti si possono creare. */
const offlineKey = (userId: string) => `restore_offline:${userId}`;

/** Quanto si aspetta il primo pull: il risveglio del backend gratuito, come il catalogo. */
const RESTORE_WAIT_MS = 90_000;

/** Le tabelle che si uniscono per nome, con la condizione delle righe attive. */
const MERGED = [
  { table: 'meal_slot', active: 'deleted_at IS NULL AND archived_at IS NULL' },
  { table: 'day_type', active: 'deleted_at IS NULL' },
] as const;

async function stateIs(db: SqlDatabase, key: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_state WHERE key = ?',
    key,
  );
  return row?.value === '1';
}

/** Se il telefono ha già fatto il primo pull (il ripristino) per l'utente. */
export function initialPullDone(db: SqlDatabase, userId: string): Promise<boolean> {
  return stateIs(db, initialPullKey(userId));
}

/**
 * Se `ensureMealSlots` ed `ensureDayTypes` possono creare i predefiniti: dopo il primo pull,
 * o quando la sua attesa è finita senza (`restoreThenDefaults` → `offline`).
 */
export async function defaultsAllowed(db: SqlDatabase, userId: string): Promise<boolean> {
  return (await initialPullDone(db, userId)) || stateIs(db, offlineKey(userId));
}

/**
 * Che cosa fare se il giro finisce bene dopo che l'attesa si è arresa: `reload` rilegge la
 * schermata (Oggi), ma solo se `isCurrent` dice che c'è ancora (montata, stesso utente).
 */
export interface LateRestore {
  isCurrent: () => boolean;
  reload: () => void | Promise<void>;
}

/**
 * Aspetta il primo pull dell'utente, al massimo `timeoutMs`: `run` è un giro di sync (quello
 * in corso, se c'è). `restored` se il primo pull è fatto, anche da prima; `offline` se il giro
 * non riesce o non finisce in tempo, e allora i predefiniti si possono creare. Un giro che
 * finisce dopo l'attesa ripristina comunque, e l'unione per nome sistema i predefiniti: se
 * finisce bene, `late.reload` fa rileggere la schermata (una volta, senza errori non gestiti).
 */
export async function restoreThenDefaults(
  db: SqlDatabase,
  userId: string,
  run: () => Promise<SyncOutcome>,
  timeoutMs = RESTORE_WAIT_MS,
  late?: LateRestore,
): Promise<'restored' | 'offline'> {
  if (await initialPullDone(db, userId)) return 'restored';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gaveUp = false;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      gaveUp = true;
      resolve();
    }, timeoutMs);
  });
  // Un giro che fallisce subito (senza rete) non fa aspettare tutto il tempo.
  const round = run().catch(() => undefined);
  try {
    await Promise.race([round, timeout]);
  } finally {
    clearTimeout(timer);
  }
  if (await initialPullDone(db, userId)) return 'restored';
  await db.runAsync(
    `INSERT INTO sync_state (key, value) VALUES (?, '1')
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    offlineKey(userId),
  );
  if (late && gaveUp) {
    // Il giro può ancora finire bene: i dati arrivano dopo che la schermata è stata mostrata.
    void round.then(async (outcome) => {
      if (outcome?.kind !== 'ok' || !late.isCurrent()) return;
      try {
        await late.reload();
      } catch {
        // Niente da fare: la prossima lettura della schermata ricarica comunque.
      }
    });
  }
  return 'offline';
}

const normalName = (name: unknown) => String(name).trim().toLowerCase();

type Row = Record<string, string | number | null>;

/**
 * Un figlio che passa al pasto o tipo del server può trovare lì una riga viva con la stessa
 * chiave naturale (due tipi locali con lo stesso nome, ognuno con il suo target d'acqua): resta
 * la più recente, l'altra diventa un tombstone. Si accodano entrambe.
 */
async function settleMovedChild(
  txn: SqlDatabase,
  userId: string,
  table: string,
  column: string,
  row: Row,
  serverId: string,
  stamp: string,
): Promise<void> {
  const natural = NATURAL_KEYS[table];
  if (!natural?.includes(column) || row.deleted_at !== null) return;
  // Le altre colonne della chiave (valid_from dei target) non sono mai nulle.
  const others = natural.filter((key) => key !== column);
  const rival = await txn.getFirstAsync<Row>(
    `SELECT * FROM ${table}
     WHERE user_id = ? AND deleted_at IS NULL AND id <> ? AND ${column} = ?
       ${others.map((key) => `AND ${key} = ?`).join(' ')}`,
    userId,
    String(row.id),
    serverId,
    ...others.map((key) => row[key]!),
  );
  if (rival === null) return;
  // A parità vince quella già al suo posto.
  const loser = String(row.updated_at) > String(rival.updated_at) ? rival : row;
  const tombstone = stampAbove(stamp, row.updated_at, rival.updated_at);
  await txn.runAsync(
    `UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ?`,
    tombstone,
    tombstone,
    String(loser.id),
  );
  await queueRow(txn, userId, table, rowKeyOf(table, rival));
}

/**
 * Unione per nome al primo pull (spec 6.8 punto 2), dentro la transazione di `withApplying`
 * e prima di applicare `incoming`, le righe del pull. Per ogni pasto attivo o tipo di giornata
 * del telefono con il nome (senza maiuscole né spazi ai bordi) di uno attivo del server:
 * - i figli (voci, piano, target, tipi assegnati, acqua) passano all'id del server; se due
 *   figli finiscono sulla stessa chiave naturale resta il più recente (`settleMovedChild`);
 * - quello del telefono diventa un tombstone;
 * - tutto si accoda a mano, perché dentro `withApplying` i trigger tacciono.
 * Quelli senza corrispettivo restano e partono come nuovi. Va prima dell'applicazione perché
 * un pasto del server con il nome di uno locale verrebbe rinominato "Colazione (2)", e il
 * server rifiuterebbe i predefiniti del telefono per `meal_slot_name_once`.
 */
export async function mergeByName(
  txn: SqlDatabase,
  userId: string,
  incoming: readonly Change[],
  now: Date,
): Promise<{ slots: number; dayTypes: number }> {
  const stamp = now.toISOString();
  const links = await childLinks(txn);
  const counts: number[] = [];
  for (const { table, active } of MERGED) {
    // L'ultima versione di ogni riga del server: una riga può arrivare più volte.
    const latest = new Map<string, Change['row']>();
    for (const change of incoming) {
      if (change.table === table && change.row.user_id === userId) {
        latest.set(String(change.row.id), change.row);
      }
    }
    const serverByName = new Map<string, string>();
    for (const [id, row] of latest) {
      const live =
        (row.deleted_at ?? null) === null &&
        (table !== 'meal_slot' || (row.archived_at ?? null) === null);
      if (live) serverByName.set(normalName(row.name), id);
    }
    let merged = 0;
    if (serverByName.size > 0) {
      // Pasti e tipi hanno sempre figli: voci, piano, target, acqua.
      const children = links.get(table)!;
      const locals = await txn.getAllAsync<{ id: string; name: string }>(
        `SELECT id, name FROM ${table} WHERE user_id = ? AND ${active}`,
        userId,
      );
      for (const local of locals) {
        const serverId = serverByName.get(normalName(local.name));
        if (serverId === undefined || serverId === local.id) continue;
        for (const { table: child, column } of children) {
          const rows = await txn.getAllAsync<Row>(
            `SELECT * FROM ${child} WHERE user_id = ? AND ${column} = ?`,
            userId,
            local.id,
          );
          for (const row of rows) {
            await settleMovedChild(txn, userId, child, column, row, serverId, stamp);
            await txn.runAsync(`UPDATE ${child} SET ${column} = ? WHERE id = ?`, serverId, String(row.id));
            await queueRow(txn, userId, child, rowKeyOf(child, row));
          }
        }
        // Il tombstone è più recente della riga: vince anche se il server l'avesse già.
        await txn.runAsync(
          `UPDATE ${table} SET deleted_at = ?, updated_at = max(updated_at, ?) WHERE id = ?`,
          stamp,
          stamp,
          local.id,
        );
        await queueRow(txn, userId, table, rowKeyOf(table, local));
        merged += 1;
      }
    }
    counts.push(merged);
  }
  return { slots: counts[0]!, dayTypes: counts[1]! };
}
