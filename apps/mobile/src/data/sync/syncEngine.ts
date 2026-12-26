/**
 * Giro di sincronizzazione (RNF-03, spec 6.3, 6.7, 6.11): invia la coda, scarica tutte le
 * pagine del pull e le applica in una transazione sola insieme al cursore, poi toglie i
 * tombstone vecchi e ricalcola le ricette se qualcosa le ha toccate. Un errore in qualunque
 * punto del pull lascia dati e cursore come prima.
 *
 * Prima di ogni richiesta, e prima di applicare, chiede di nuovo il token: se l'utente non
 * c'è più (uscito, o un altro utente sul telefono) si ferma senza scrivere niente.
 */

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';

import { latestConsent } from '../account/consentStore';
import { markRecipesStale, refreshStaleRecipes } from '../recipesStore';
import { PERSONAL_TABLES } from '../database/schema';
import type { SqlDatabase, SqlValue } from '../database/sql';
import {
  type Change,
  pullChanges,
  type RequestFailure,
  type SyncApiOptions,
  type SyncFailure,
} from './syncApi';
import { applyRows, withApplying } from './syncApply';
import { SYNC_TABLES, syncKey } from './syncContract';
import {
  deviceId,
  outboxMark,
  pendingCount,
  rejectedCount,
  requeueAll,
  resyncKey,
} from './syncOutbox';
import { childLinks } from './syncLinks';
import { pushConsent, pushOutbox, type RequestAuth } from './syncPush';
import { initialPullDone, initialPullKey, mergeByName, settleDayTypes } from './syncRestore';
import { rowKeyOf } from './syncRows';

export type SyncOutcome =
  | { kind: 'ok'; at: string; pending: number; rejected: number }
  | { kind: 'failed'; reason: SyncFailure };

export interface SyncContext {
  userId: string;
  /** Il token della sessione di `userId`; null se l'utente è uscito o è cambiato. */
  getToken: () => Promise<string | null>;
  apiUrl: string;
  now: () => Date;
  fetch?: typeof globalThis.fetch;
}

/** La prima richiesta di un giro aspetta il risveglio del backend gratuito, come il catalogo. */
const FIRST_TIMEOUT_MS = 90_000;
const TIMEOUT_MS = 30_000;
const PAGE_LIMIT = 500;
/** Nel pull da zero dopo un reset il server deve mandare anche le righe di questo telefono. */
const NIL_DEVICE = '00000000-0000-0000-0000-000000000000';
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const cursorKey = (userId: string) => `cursor:${userId}`;
const epochKey = (userId: string) => `epoch:${userId}`;
const lastSuccessKey = (userId: string) => `last_success_at:${userId}`;

/**
 * Colonne che puntano a un alimento senza chiave esterna sul telefono, come `FOOD_REFS` del
 * server: un alimento a cui punta ancora una di queste righe vive non si cancella. Una ricetta
 * legge i suoi ingredienti anche se eliminati, e senza di loro non si modifica più.
 */
const FOOD_REFS: Readonly<Record<string, string>> = {
  favorite_food: 'food_id',
  saved_meal_item: 'food_id',
  recipe_item: 'ingredient_food_id',
};

/** Nessuna riga viva dell'utente punta all'alimento `<alias>.id`. */
const noLiveFoodRefs = (alias: string) =>
  Object.entries(FOOD_REFS)
    .map(
      ([table, column]) =>
        `NOT EXISTS (SELECT 1 FROM ${table} AS r WHERE r.user_id = ${alias}.user_id
           AND r.${column} = ${alias}.id AND r.deleted_at IS NULL)`,
    )
    .join(' AND ');

/** Le tabelle sincronizzate dai figli ai genitori: l'ordine di ogni cancellazione. */
const CHILDREN_FIRST = PERSONAL_TABLES.filter((table) => SYNC_TABLES.includes(table));

const failed = (reason: SyncFailure): SyncOutcome => ({ kind: 'failed', reason });

async function readState(db: SqlDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_state WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

async function writeState(db: SqlDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_state (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

const hasTombstones = async (db: SqlDatabase, table: string) =>
  (await db.getFirstAsync(
    "SELECT 1 FROM pragma_table_info(?) WHERE name = 'deleted_at'",
    table,
  )) !== null;

/**
 * Cancella davvero le righe dell'utente che soddisfano `condition`, tranne quelle in coda
 * (anche rifiutate) e quelle a cui punta ancora una riga figlia. Va chiamata dentro
 * `withApplying`: i valori di un alimento se ne vanno con lui senza rimetterlo in coda.
 */
async function dropRows(
  txn: SqlDatabase,
  userId: string,
  table: string,
  condition: string,
  params: readonly SqlValue[],
): Promise<void> {
  const [key] = syncKey(table);
  const children = (await childLinks(txn)).get(table) ?? [];
  const where = [
    `${table}.user_id = ?`,
    `(${condition})`,
    `NOT EXISTS (SELECT 1 FROM sync_outbox AS o WHERE o.user_id = ${table}.user_id
       AND o.table_name = '${table}' AND o.row_key = json_array(${table}.${key}))`,
    ...children.map(
      (link) =>
        `NOT EXISTS (SELECT 1 FROM ${link.table} AS c
           WHERE c.${link.column} = ${table}.${link.parentColumn})`,
    ),
    ...(table === 'food' ? [noLiveFoodRefs('food')] : []),
  ].join(' AND ');
  const args = [userId, ...params];
  if (table === 'food') {
    await txn.runAsync(
      `DELETE FROM nutrient_value WHERE food_id IN (SELECT id FROM food WHERE ${where})`,
      ...args,
    );
  }
  await txn.runAsync(`DELETE FROM ${table} WHERE ${where}`, ...args);
}

/**
 * Toglie i tombstone dell'utente più vecchi di 30 giorni che non sono in coda (spec 6.7),
 * dai figli ai genitori; un genitore a cui punta ancora un figlio resta, e così un alimento
 * a cui punta ancora un preferito, un ingrediente o un pasto salvato vivo. Una ricetta non ha
 * tombstone suo: se ne va con quello del suo alimento, se non ha più ingredienti.
 */
export async function purgeLocalTombstones(
  db: SqlDatabase,
  userId: string,
  now: Date,
): Promise<void> {
  const cutoff = new Date(now.getTime() - TOMBSTONE_TTL_MS).toISOString();
  await withApplying(db, async (txn) => {
    for (const table of CHILDREN_FIRST) {
      if (table === 'recipe') {
        await dropRows(
          txn,
          userId,
          table,
          `EXISTS (SELECT 1 FROM food AS f WHERE f.id = recipe.food_id AND f.deleted_at < ?
             AND NOT EXISTS (SELECT 1 FROM sync_outbox AS o WHERE o.user_id = f.user_id
               AND o.table_name = 'food' AND o.row_key = json_array(f.id))
             AND ${noLiveFoodRefs('f')})`,
          [cutoff],
        );
      } else if (await hasTombstones(txn, table)) {
        await dropRows(txn, userId, table, `${table}.deleted_at < ?`, [cutoff]);
      }
    }
  });
}

/**
 * Dopo un pull da zero per un reset: toglie le righe dell'utente che il server non ha
 * mandato e che non sono in coda, così un'eliminazione fatta altrove e già purgata sul
 * server non resuscita qui.
 */
async function removeUnsent(txn: SqlDatabase, userId: string, changes: readonly Change[]) {
  const sent = new Map<string, string[]>();
  for (const { table, row } of changes) {
    if (!SYNC_TABLES.includes(table) || row.user_id !== userId) continue;
    const keys = sent.get(table) ?? [];
    keys.push(rowKeyOf(table, row));
    sent.set(table, keys);
  }
  for (const table of CHILDREN_FIRST) {
    const [key] = syncKey(table);
    await dropRows(
      txn,
      userId,
      table,
      `json_array(${table}.${key}) NOT IN (SELECT value FROM json_each(?))`,
      [JSON.stringify(sent.get(table) ?? [])],
    );
  }
}

type Pulled =
  | { kind: 'ok'; epoch: string; changes: Change[]; next: number }
  | { kind: 'reset'; epoch: string; newEpoch: boolean }
  | RequestFailure;

/** Tutte le pagine del pull, in memoria: si applicano dopo, insieme. */
async function pullAll(
  auth: RequestAuth,
  api: SyncApiOptions,
  start: { since: number; deviceId: string; epoch: string },
): Promise<Pulled> {
  const changes: Change[] = [];
  let { since, epoch } = start;
  for (;;) {
    const slot = await auth();
    if (slot === null) return { kind: 'failed', reason: 'unauthorized' };
    const response = await pullChanges(
      slot.token,
      { since, limit: PAGE_LIMIT, deviceId: start.deviceId, epoch },
      { ...api, timeoutMs: slot.timeoutMs },
    );
    if (response.kind === 'failed') return response;
    const { page } = response;
    if (page.reset) {
      // Epoch diverso da quello chiesto: il server è stato ripristinato da un backup.
      return { kind: 'reset', epoch: page.epoch, newEpoch: epoch !== '' && page.epoch !== epoch };
    }
    changes.push(...page.changes);
    if (!page.has_more) return { kind: 'ok', epoch: page.epoch, changes, next: page.next };
    // Un cursore che non avanza farebbe girare il pull per sempre.
    if (page.next <= since) return { kind: 'failed', reason: 'invalid' };
    since = page.next;
    epoch = page.epoch;
  }
}

async function push(
  db: SqlDatabase,
  userId: string,
  auth: RequestAuth,
  api: SyncApiOptions,
  now: Date,
  consentOnly = false,
): Promise<SyncFailure | null> {
  const outcome = await (consentOnly ? pushConsent : pushOutbox)(db, userId, auth, { ...api, now });
  if (outcome.kind === 'failed') return outcome.reason;
  if (outcome.recipesTouched) await markRecipesStale(db);
  return null;
}

/** Token fresco prima di ogni richiesta del giro: 90 s per la prima, 30 s per le altre. */
function roundAuth(ctx: SyncContext): RequestAuth {
  let first = true;
  return async () => {
    const token = await ctx.getToken();
    if (token === null) return null;
    const timeoutMs = first ? FIRST_TIMEOUT_MS : TIMEOUT_MS;
    first = false;
    return { token, timeoutMs };
  };
}

const apiOptions = (ctx: SyncContext): SyncApiOptions => ({
  apiUrl: ctx.apiUrl,
  fetch: ctx.fetch,
  timeoutMs: TIMEOUT_MS,
});

/**
 * Il server ha rifiutato un invio per il consenso: chiede le righe di consenso, che viaggiano
 * con il 403 del pull. Con modifiche in coda il giro si ferma all'invio, prima del pull, e senza
 * questa richiesta il telefono non saprebbe mai di una revoca fatta altrove. Se intanto un
 * consenso è tornato attivo arriva una pagina normale: non si usa, ci pensa il prossimo giro.
 */
async function askConsent(auth: RequestAuth, api: SyncApiOptions): Promise<Change[]> {
  const slot = await auth();
  if (slot === null) return [];
  const response = await pullChanges(
    slot.token,
    { since: 0, limit: 1, deviceId: NIL_DEVICE, epoch: '' },
    { ...api, timeoutMs: slot.timeoutMs },
  );
  return response.kind === 'failed' ? (response.consent ?? []) : [];
}

/**
 * Applica le righe di consenso di un 403, e solo quelle: non è una pagina del pull, quindi
 * cursore, epoch e segno del primo pull restano come sono e non si cancella niente.
 */
async function applyConsent(db: SqlDatabase, ctx: SyncContext, rows: Change[]): Promise<void> {
  if (rows.length === 0 || (await ctx.getToken()) === null) return;
  try {
    await withApplying(db, async (txn) => {
      await applyRows(txn, ctx.userId, rows, { now: ctx.now() });
    });
  } catch (error) {
    // Il giro si ferma comunque per il consenso; le righe tornano con il prossimo 403.
    console.error('Righe di consenso non applicate', error);
  }
}

async function round(
  db: SqlDatabase,
  ctx: SyncContext,
  consentMissing: () => boolean,
): Promise<SyncOutcome> {
  const { userId } = ctx;
  const now = ctx.now();
  const auth = roundAuth(ctx);
  const api = apiOptions(ctx);
  const pushFailed = async (reason: SyncFailure): Promise<SyncOutcome> => {
    if (reason === 'consent') await applyConsent(db, ctx, await askConsent(auth, api));
    return failed(reason);
  };

  // Primo giro per l'utente su questo telefono (R14, spec 6.8): prima del pull parte solo il
  // consenso, senza il quale il server risponde 403; il resto parte dopo l'unione per nome,
  // altrimenti i predefiniti del telefono sarebbero rifiutati per il nome.
  const restored = await initialPullDone(db, userId);
  const pushFailure = await push(db, userId, auth, api, now, !restored);
  if (pushFailure) return pushFailed(pushFailure);

  // Il primo pull vuole anche le righe che questo telefono aveva inviato prima di una pulizia:
  // il server toglie l'eco solo per il device_id della richiesta.
  const device = restored ? await deviceId(db) : NIL_DEVICE;
  const storedEpoch = (await readState(db, epochKey(userId))) ?? '';
  // Finché il primo pull non è fatto (R14) si riparte da zero anche con un cursore salvato.
  const cursor = Number(await readState(db, cursorKey(userId)));
  // Una modifica rifiutata e scartata (`discardRejected`): pull completo, come dopo un reset
  // per tombstone purgati, così la riga torna com'è sul server o se ne va.
  const resync = await readState(db, resyncKey(userId));
  let pulled = await pullAll(
    auth,
    api,
    resync === null
      ? {
          since: restored && Number.isInteger(cursor) && cursor > 0 ? cursor : 0,
          deviceId: device,
          epoch: storedEpoch,
        }
      : { since: 0, deviceId: NIL_DEVICE, epoch: storedEpoch },
  );
  let removeMissing = resync !== null;
  if (pulled.kind === 'reset') {
    removeMissing = !pulled.newEpoch;
    if (pulled.newEpoch) {
      // Ripristino da backup: il server può non avere le ultime modifiche, che questo
      // telefono invece ha. Si reinvia tutto e non si cancella niente.
      await requeueAll(db, userId);
      // Prima del primo pull il resto aspetta comunque l'unione per nome.
      const again = await push(db, userId, auth, api, now, !restored);
      if (again) return pushFailed(again);
      pulled = await pullAll(auth, api, { since: 0, deviceId: device, epoch: pulled.epoch });
    } else {
      // Cursore sotto i tombstone purgati: si riscarica tutto, anche l'eco di questo telefono.
      pulled = await pullAll(auth, api, { since: 0, deviceId: NIL_DEVICE, epoch: pulled.epoch });
    }
    // Un altro reset dopo un pull da zero: il server non è coerente, meglio fermarsi.
    if (pulled.kind === 'reset') return failed('invalid');
  }
  if (pulled.kind === 'failed') {
    await applyConsent(db, ctx, pulled.consent ?? []);
    return failed(pulled.reason);
  }

  if ((await ctx.getToken()) === null) return failed('unauthorized');
  const { changes, next, epoch } = pulled;
  try {
    await withApplying(db, async (txn) => {
      // Prima di applicare: un pasto del server con il nome di uno locale va unito, non
      // rinominato. I tipi di giornata predefiniti mai usati se ne vanno ancora prima.
      if (!restored) {
        await settleDayTypes(txn, userId, changes, now);
        await mergeByName(txn, userId, changes, now);
      }
      const applied = await applyRows(txn, userId, changes, { now });
      if (removeMissing) await removeUnsent(txn, userId, changes);
      if (applied.recipesTouched) await markRecipesStale(txn);
      await writeState(txn, cursorKey(userId), String(next));
      await writeState(txn, epochKey(userId), epoch);
      if (!restored) await writeState(txn, initialPullKey(userId), '1');
      // Solo il segno letto: uno scarto fatto durante il giro chiede un altro pull completo.
      if (removeMissing && resync !== null) {
        await txn.runAsync(
          'DELETE FROM sync_state WHERE key = ? AND value = ?',
          resyncKey(userId),
          resync,
        );
      }
    });
  } catch {
    // Una riga che il telefono non sa salvare: tutto torna com'era, cursore compreso.
    return failed('invalid');
  }
  if (!restored) {
    // Dopo l'unione: i dati del telefono, consenso escluso, partono adesso. Non se il pull ha
    // appena portato una revoca: restano in coda finché non si acconsente di nuovo.
    if (consentMissing()) return failed('consent');
    const rest = await push(db, userId, auth, api, now);
    if (rest) return pushFailed(rest);
  }

  try {
    await purgeLocalTombstones(db, userId, now);
  } catch (error) {
    // Dati e cursore sono già salvati: la pulizia riprova al prossimo giro.
    console.error('Pulizia dei tombstone non riuscita', error);
  }
  const at = ctx.now().toISOString();
  await writeState(db, lastSuccessKey(userId), at);
  return {
    kind: 'ok',
    at,
    pending: await pendingCount(db, userId),
    rejected: await rejectedCount(db, userId),
  };
}

/**
 * Un giro completo per `ctx.userId`: invio, pull con eventuale reset, applicazione, pulizia
 * dei tombstone. Alla fine, riuscito o no, riprova il ricalcolo delle ricette se segnato. Un
 * `gone` non cancella niente qui: la pulizia spetta a chi chiama.
 *
 * Il primo giro dell'utente su questo telefono (il ripristino, `syncRestore`) va in un altro
 * ordine: solo il consenso, poi il pull da zero con l'eco compresa, l'unione per nome e il
 * segno `initial_pull_done` nella stessa transazione, e solo dopo l'invio del resto, se
 * `consentMissing` dice che il consenso c'è ancora: il pull può aver portato una revoca.
 */
export async function runSync(
  db: SqlDatabase,
  ctx: SyncContext,
  consentMissing: () => boolean = () => false,
): Promise<SyncOutcome> {
  try {
    return await round(db, ctx, consentMissing);
  } finally {
    await refreshStaleRecipes(db);
  }
}

/**
 * Il giro dell'app (RNF-09a, spec 6.9): senza un consenso valido su questo telefono (mai dato,
 * revocato, o per un'informativa vecchia) non scarica e non invia dati di salute, anche se il
 * server ha il consenso di un altro telefono. Invia solo le righe di consenso, così una revoca
 * arriva comunque al server, e si ferma con `consent`. Altrimenti è `runSync`: se il consenso
 * manca al server, il giro si ferma lo stesso e porta qui la revoca fatta altrove.
 */
export async function syncWithConsent(
  db: SqlDatabase,
  ctx: SyncContext,
  policyVersion: string = CURRENT_POLICY_VERSION,
): Promise<SyncOutcome> {
  const missing = () => needsConsent(latestConsent(db, ctx.userId, policyVersion), policyVersion);
  if (!missing()) return runSync(db, ctx, missing);
  const pushed = await pushConsent(db, ctx.userId, roundAuth(ctx), {
    ...apiOptions(ctx),
    now: ctx.now(),
  });
  return failed(pushed.kind === 'failed' ? pushed.reason : 'consent');
}

/** Lo stato della sincronizzazione dell'utente, per il Profilo e per lo scheduler. */
export async function syncStatus(
  db: SqlDatabase,
  userId: string,
): Promise<{ pending: number; rejected: number; lastSuccessAt: string | null; mark: string }> {
  return {
    pending: await pendingCount(db, userId),
    rejected: await rejectedCount(db, userId),
    lastSuccessAt: await readState(db, lastSuccessKey(userId)),
    mark: await outboxMark(db, userId),
  };
}
