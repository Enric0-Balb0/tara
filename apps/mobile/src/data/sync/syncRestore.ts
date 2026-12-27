/**
 * Ripristino al primo avvio e unione per nome (RNF-03, spec 6.8, decisione D2).
 *
 * Su un telefono che non ha ancora fatto il primo pull per l'utente i pasti e i tipi di
 * giornata predefiniti non si creano: prima arriva il ripristino dal server, e Oggi intanto
 * dice "Recupero i tuoi dati…". Se il primo pull non arriva entro l'attesa (niente rete, o il
 * server non risponde) i predefiniti si creano come prima; al primo pull riuscito l'unione
 * per nome li fa coincidere con quelli del server, senza doppioni e senza perdere voci. Il tipo
 * di giornata predefinito può chiamarsi in modo diverso da quelli del server ("Ogni giorno"
 * contro "Allenamento" e "Riposo"): se non è mai stato usato se ne va, senza partire mai
 * (`settleDayTypes`).
 */

import { DEFAULT_DAY_TYPES, LEGACY_DAY_TYPES } from '@/domain/targets';
import { parseWeekPlan, weekTypes } from '@/domain/weekPlan';

import type { SqlDatabase, SqlSyncReader } from '../database/sql';
import type { Change } from './syncApi';
import { NATURAL_KEYS, queueRow, stampAbove } from './syncApply';
import { syncKey } from './syncContract';
import type { SyncOutcome } from './syncEngine';
import { childLinks } from './syncLinks';
import { rowKeyOf } from './syncRows';
import { remapSupplements, supplementDayTypes } from '../supplementSchedule';
import { remapWeekPlan, WEEK_PLAN_KEY, weekPlanRow } from '../weekPlanSetting';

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

/** Come `initialPullDone`, ma sincrona: serve alla guardia di `_layout.tsx`. */
export function initialPullDoneSync(db: SqlSyncReader, userId: string): boolean {
  const row = db.getFirstSync<{ value: string }>(
    'SELECT value FROM sync_state WHERE key = ?',
    initialPullKey(userId),
  );
  return row?.value === '1';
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

/** Le righe vive dell'utente che il server manda, per id: di ognuna l'ultima versione. */
function liveServerRows(
  incoming: readonly Change[],
  userId: string,
  table: string,
): Map<string, Change['row']> {
  const latest = new Map<string, Change['row']>();
  // Una riga può arrivare più volte.
  for (const change of incoming) {
    if (change.table === table && change.row.user_id === userId) {
      latest.set(String(change.row.id), change.row);
    }
  }
  for (const [id, row] of latest) {
    const live =
      (row.deleted_at ?? null) === null &&
      (table !== 'meal_slot' || (row.archived_at ?? null) === null);
    if (!live) latest.delete(id);
  }
  return latest;
}

interface LocalDayType {
  id: string;
  name: string;
  position: number;
  updated_at: string;
}

/**
 * I tipi del telefono che sono ancora i predefiniti (di questa versione o di una vecchia) così
 * come sono stati creati: stessi nomi e posizioni, scritti nello stesso istante.
 */
function pristineDefaults(locals: readonly LocalDayType[]): LocalDayType[] {
  for (const names of [DEFAULT_DAY_TYPES, LEGACY_DAY_TYPES]) {
    const found = names.flatMap((name, position) =>
      locals.filter((type) => type.name === name && type.position === position),
    );
    if (found.length === names.length && new Set(found.map((t) => t.updated_at)).size === 1) {
      return found;
    }
  }
  return [];
}

/**
 * I tipi nei giorni della settimana del telefono (RF-164), se la sua riga resterà: nessuno se
 * quella del server è più recente e la sostituirà.
 */
async function localWeekTypes(
  txn: SqlDatabase,
  userId: string,
  incoming: readonly Change[],
): Promise<ReadonlySet<string>> {
  const local = await weekPlanRow(txn, userId);
  const server = incoming.findLast(
    ({ table, row }) =>
      table === 'user_setting' && row.user_id === userId && row.key === WEEK_PLAN_KEY,
  );
  if (local === null || (server && String(server.row.updated_at) > local.updated_at)) {
    return new Set();
  }
  return weekTypes(parseWeekPlan(local.value));
}

/**
 * Se uno dei tipi è stato usato: un target, dell'acqua o una voce del piano. Un giorno assegnato
 * conta solo se il telefono aveva altri tipi tra cui scegliere: con un tipo solo il selettore
 * non c'è, e l'assegnazione l'ha scritta Oggi da sé, alla prima voce del giorno (`keepDayType`).
 */
async function dayTypesUsed(
  txn: SqlDatabase,
  userId: string,
  types: readonly LocalDayType[],
  onlyType: boolean,
): Promise<boolean> {
  for (const { table, column } of (await childLinks(txn)).get('day_type')!) {
    if (table === 'day_plan' && onlyType) continue;
    for (const type of types) {
      const child = await txn.getFirstAsync(
        `SELECT 1 FROM ${table} WHERE user_id = ? AND ${column} = ? AND deleted_at IS NULL`,
        userId,
        type.id,
      );
      if (child !== null) return true;
    }
  }
  return false;
}

/** Toglie del tutto, con la loro coda, i giorni assegnati del telefono che il server ha già. */
async function dropAutomaticDays(txn: SqlDatabase, userId: string, incoming: readonly Change[]) {
  const server = [...liveServerRows(incoming, userId, 'day_plan').values()];
  const dates = JSON.stringify(server.map((row) => row.date));
  await txn.runAsync(
    `DELETE FROM sync_outbox WHERE user_id = ? AND table_name = 'day_plan' AND row_key IN
       (SELECT json_array(id) FROM day_plan
        WHERE user_id = ? AND deleted_at IS NULL AND date IN (SELECT value FROM json_each(?)))`,
    userId,
    userId,
    dates,
  );
  await txn.runAsync(
    `DELETE FROM day_plan
     WHERE user_id = ? AND deleted_at IS NULL AND date IN (SELECT value FROM json_each(?))`,
    userId,
    dates,
  );
}

/**
 * I tipi di giornata al primo pull, prima di `mergeByName` e nella stessa transazione. Se il
 * server ne ha già:
 * - i predefiniti del telefono mai usati, neanche nei giorni della settimana (RF-164) o negli
 *   integratori (RF-81), si tolgono del tutto, con la loro coda: non sono mai partiti (prima del primo pull parte solo il
 *   consenso) e non devono comparire come un tipo in più. I giorni con voci che puntavano lì
 *   prendono il tipo del server, come ogni giorno senza assegnazione;
 * - quelli usati, e quelli aggiunti a mano, restano, ma dopo i tipi del server: il primo tipo
 *   vale per i giorni senza assegnazione, e deve restare quello ripristinato.
 * Con un tipo solo sul telefono le assegnazioni dei giorni le ha scritte Oggi da sé: per le date
 * che il server ha già vale la sua, che può essere una scelta dell'utente.
 * Restituisce quanti predefiniti ha tolto.
 */
export async function settleDayTypes(
  txn: SqlDatabase,
  userId: string,
  incoming: readonly Change[],
  now: Date,
): Promise<number> {
  const server = liveServerRows(incoming, userId, 'day_type');
  if (server.size === 0) return 0;
  const locals = await txn.getAllAsync<LocalDayType>(
    `SELECT id, name, position, updated_at FROM day_type
     WHERE user_id = ? AND deleted_at IS NULL ORDER BY position, id`,
    userId,
  );
  const defaults = pristineDefaults(locals);
  const inWeek = await localWeekTypes(txn, userId, incoming);
  const inSupplements = await supplementDayTypes(txn, userId);
  const unused =
    defaults.length > 0 &&
    !defaults.some((type) => inWeek.has(type.id) || inSupplements.has(type.id)) &&
    !(await dayTypesUsed(txn, userId, defaults, locals.length === 1))
      ? defaults
      : [];
  if (locals.length === 1) await dropAutomaticDays(txn, userId, incoming);
  const links = (await childLinks(txn)).get('day_type')!;
  for (const type of unused) {
    for (const { table, column } of [...links, { table: 'day_type', column: 'id' }]) {
      const [key] = syncKey(table);
      await txn.runAsync(
        `DELETE FROM sync_outbox WHERE user_id = ? AND table_name = ? AND row_key IN
           (SELECT json_array(${key}) FROM ${table} WHERE user_id = ? AND ${column} = ?)`,
        userId,
        table,
        userId,
        type.id,
      );
      await txn.runAsync(
        `DELETE FROM ${table} WHERE user_id = ? AND ${column} = ?`,
        userId,
        type.id,
      );
    }
  }

  const serverTypes = [...server.values()];
  const serverNames = new Set(serverTypes.map((row) => normalName(row.name)));
  const after = Math.max(...serverTypes.map((row) => Number(row.position))) + 1;
  const stamp = now.toISOString();
  for (const type of locals) {
    const known = server.has(type.id) || serverNames.has(normalName(type.name));
    if (known || unused.includes(type)) continue;
    await txn.runAsync(
      'UPDATE day_type SET position = ?, updated_at = max(updated_at, ?) WHERE id = ?',
      after + type.position,
      stamp,
      type.id,
    );
    await queueRow(txn, userId, 'day_type', rowKeyOf('day_type', { id: type.id }));
  }
  return unused.length;
}

/**
 * Unione per nome al primo pull (spec 6.8 punto 2), dentro la transazione di `withApplying`
 * e prima di applicare `incoming`, le righe del pull. Per ogni pasto attivo o tipo di giornata
 * del telefono con il nome (senza maiuscole né spazi ai bordi) di uno attivo del server:
 * - i figli (voci, piano, target, tipi assegnati, acqua) passano all'id del server; se due
 *   figli finiscono sulla stessa chiave naturale resta il più recente (`settleMovedChild`);
 * - gli id dentro i giorni della settimana (RF-164) e i programmi degli integratori (RF-81), che
 *   non sono una colonna, cambiano allo stesso modo, senza rendere la riga più recente: contro una più nuova del server perde ancora;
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
    const serverByName = new Map<string, string>();
    for (const [id, row] of liveServerRows(incoming, userId, table)) {
      serverByName.set(normalName(row.name), id);
    }
    const moved = new Map<string, string>();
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
        moved.set(local.id, serverId);
      }
    }
    await remapSupplements(txn, userId, moved);
    if (table === 'day_type' && (await remapWeekPlan(txn, userId, moved))) {
      await queueRow(txn, userId, 'user_setting', rowKeyOf('user_setting', { key: WEEK_PLAN_KEY }));
    }
    counts.push(moved.size);
  }
  return { slots: counts[0]!, dayTypes: counts[1]! };
}
