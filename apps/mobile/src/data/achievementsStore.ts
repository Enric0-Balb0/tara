/**
 * Traguardi (RF-163), ricavati ogni volta dai dati sul telefono: niente tabelle, niente valori
 * salvati, niente server. Le giornate seguono le regole di Oggi, che le applica una alla volta
 * (`entriesForDay`, `dayTypeFor`, `targetOn`, `waterTarget`): un test le confronta.
 *
 * L'unica cosa ricordata è fin dove Oggi ha già detto (`newMilestones`), in `sync_state`: resta
 * su questo telefono, non si sincronizza e non si esporta.
 */

import {
  type AchievementDates,
  type Milestone,
  TRACK_KEYS,
  type TrackKey,
  trackProgress,
} from '@/domain/achievements';
import { addDays, toLocalDate } from '@/domain/diary';
import { roundedLeft } from '@/domain/targets';
import { waterLeft } from '@/domain/water';

import { firstAccessNeeded } from './firstAccess';
import type { SqlDatabase } from './database/sql';
import { initialPullDone } from './sync/syncRestore';
import { dayTypeFor } from './targetsStore';

type DayTrack = 'diary' | 'protein' | 'water';
const DAY_TRACKS: readonly DayTrack[] = ['diary', 'protein', 'water'];

/** Le voci vive di un pasto vivo: le stesse che contano nei totali di Oggi. */
const ENTRIES = `diary_entry AS e
  JOIN meal_slot AS s ON s.id = e.meal_slot_id AND s.user_id = e.user_id AND s.deleted_at IS NULL`;
/** Le proteine della voce; un valore non noto non si somma, e il totale è un minimo. */
const PROTEIN = `coalesce(json_extract(e.nutrients_snapshot, '$.protein_g.amount'), 0)
  * e.quantity / 100`;

/** Se la giornata, con quel tipo, raggiunge il target di quel giorno. */
type Reaches = (dayTypeId: string, date: string, amount: number) => boolean;

interface DayAmount {
  date: string;
  amount: number;
}

/**
 * Le giornate che raggiungono il target del loro tipo. È l'unico punto che decide il tipo di un
 * giorno: quello assegnato, se esiste ancora; altrimenti quello che dà `dayTypeFor`, chiesto
 * solo quando i tipi non sarebbero d'accordo tra loro.
 */
async function daysReached(
  db: SqlDatabase,
  userId: string,
  days: readonly DayAmount[],
  reaches: Reaches,
): Promise<string[]> {
  const types = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM day_type WHERE user_id = ? AND deleted_at IS NULL',
    userId,
  );
  const plans = await db.getAllAsync<{ date: string; day_type_id: string }>(
    'SELECT date, day_type_id FROM day_plan WHERE user_id = ? AND deleted_at IS NULL',
    userId,
  );
  const alive = new Set(types.map(({ id }) => id));
  const assigned = new Map(plans.map((plan) => [plan.date, plan.day_type_id]));
  const reached: string[] = [];
  for (const { date, amount } of days) {
    let type = assigned.get(date);
    if (type === undefined || !alive.has(type)) {
      const yes = types.filter(({ id }) => reaches(id, date, amount)).length;
      if (yes === 0) continue;
      type = yes === types.length ? types[0]?.id : await dayTypeFor(db, userId, date);
    }
    if (type !== undefined && reaches(type, date, amount)) reached.push(date);
  }
  return reached;
}

/** Il target di proteine valido quel giorno per il tipo (RF-53), raggiunto come lo dice Oggi. */
async function proteinGoal(db: SqlDatabase, userId: string): Promise<Reaches> {
  const rows = await db.getAllAsync<{ type: string; since: string; grams: number | null }>(
    `SELECT day_type_id AS type, valid_from AS since, protein_g AS grams FROM day_type_target
     WHERE user_id = ? AND deleted_at IS NULL ORDER BY valid_from DESC`,
    userId,
  );
  return (type, date, amount) => {
    const goal = rows.find((row) => row.type === type && row.since <= date)?.grams ?? 0;
    return goal > 0 && roundedLeft(goal, amount) <= 0;
  };
}

/** Il target dell'acqua del tipo: non ha storia (RF-61), vale quello di adesso. */
async function waterGoal(db: SqlDatabase, userId: string): Promise<Reaches> {
  const rows = await db.getAllAsync<{ type: string; ml: number }>(
    'SELECT day_type_id AS type, ml FROM day_type_water WHERE user_id = ? AND deleted_at IS NULL',
    userId,
  );
  const goals = new Map(rows.map(({ type, ml }) => [type, ml]));
  return (type, _date, amount) => {
    const goal = goals.get(type);
    return goal !== undefined && waterLeft(goal, amount) <= 0;
  };
}

/** Le giornate di una famiglia, fino a oggi: un giorno preparato in anticipo conta quando arriva. */
async function trackDays(
  db: SqlDatabase,
  userId: string,
  track: DayTrack,
  today: string,
): Promise<string[]> {
  if (track === 'water') {
    const days = await db.getAllAsync<DayAmount>(
      `SELECT date, sum(ml) AS amount FROM water_entry
       WHERE user_id = ? AND date <= ? AND deleted_at IS NULL GROUP BY date ORDER BY date`,
      userId,
      today,
    );
    return daysReached(db, userId, days, await waterGoal(db, userId));
  }
  const amount = track === 'protein' ? `sum(${PROTEIN})` : '0';
  const days = await db.getAllAsync<DayAmount>(
    `SELECT e.date, ${amount} AS amount FROM ${ENTRIES}
     WHERE e.user_id = ? AND e.date <= ? AND e.deleted_at IS NULL
     GROUP BY e.date ORDER BY e.date`,
    userId,
    today,
  );
  if (track === 'diary') return days.map(({ date }) => date);
  return daysReached(db, userId, days, await proteinGoal(db, userId));
}

type RowTrack = Exclude<TrackKey, DayTrack>;

/**
 * Le famiglie che contano righe: la tabella (con la sua chiave, `r`) e il giorno di ogni riga,
 * che per ricette e pasti è quello in cui sono nati.
 */
const ROW_TRACKS: Record<RowTrack, { table: string; join: string; date: string }> = {
  weight: { table: 'weight_entry', join: '', date: 'r.date' },
  recipes: { table: 'food', join: 'JOIN recipe AS x ON x.food_id = r.id', date: 'r.created_at' },
  meals: { table: 'saved_meal', join: '', date: 'r.created_at' },
};
const ROW_KEYS = Object.keys(ROW_TRACKS) as RowTrack[];

async function trackRows(
  db: SqlDatabase,
  userId: string,
  track: RowTrack,
  today: string,
): Promise<string[]> {
  const { table, join, date } = ROW_TRACKS[track];
  const rows = await db.getAllAsync<{ at: string }>(
    `SELECT ${date} AS at FROM ${table} AS r ${join}
     WHERE r.user_id = ? AND r.deleted_at IS NULL ORDER BY at`,
    userId,
  );
  // L'istante salvato è UTC: il giorno è quello del telefono.
  const dates = rows.map(({ at }) => (at.length > 10 ? toLocalDate(new Date(at)) : at));
  return track === 'weight' ? dates.filter((day) => day <= today) : dates;
}

const isDayTrack = (track: TrackKey): track is DayTrack =>
  (DAY_TRACKS as readonly TrackKey[]).includes(track);

const datesOf = (db: SqlDatabase, userId: string, track: TrackKey, today: string) =>
  isDayTrack(track) ? trackDays(db, userId, track, today) : trackRows(db, userId, track, today);

/** Le date di ciò che conta, per ogni famiglia: con `trackProgress` danno la schermata. */
export async function achievementDates(
  db: SqlDatabase,
  userId: string,
  today: string,
): Promise<AchievementDates> {
  return {
    diary: await datesOf(db, userId, 'diary', today),
    protein: await datesOf(db, userId, 'protein', today),
    water: await datesOf(db, userId, 'water', today),
    weight: await datesOf(db, userId, 'weight', today),
    recipes: await datesOf(db, userId, 'recipes', today),
    meals: await datesOf(db, userId, 'meals', today),
  };
}

/** I traguardi ancora raggiunti: "Annulla" o una voce eliminata possono toglierne uno. */
export async function stillReached(
  db: SqlDatabase,
  userId: string,
  milestones: readonly Milestone[],
  today: string,
): Promise<Milestone[]> {
  const kept: Milestone[] = [];
  for (const milestone of milestones) {
    const dates = await datesOf(db, userId, milestone.track, today);
    if (dates.length >= milestone.step) kept.push(milestone);
  }
  return kept;
}

/** Fin dove si è già detto: l'istante dell'ultimo controllo e la soglia per famiglia. */
interface Told {
  /** L'ultimo controllo che ha trovato righe nuove. */
  at: string;
  /** Il giorno sul telefono in quel momento: ricavato dopo da `at`, cambierebbe con il fuso. */
  day: string;
  steps: Partial<Record<TrackKey, number>>;
}

const toldKey = (userId: string) => `achievements:${userId}`;

async function readTold(db: SqlDatabase, userId: string): Promise<Told | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_state WHERE key = ?',
    toldKey(userId),
  );
  if (!row) return null;
  try {
    const told = JSON.parse(row.value) as Partial<Told> | null;
    const valid =
      typeof told?.at === 'string' &&
      typeof told.day === 'string' &&
      typeof told.steps === 'object' &&
      told.steps !== null;
    return valid ? (told as Told) : null;
  } catch {
    return null;
  }
}

const writeTold = (db: SqlDatabase, userId: string, told: Told) =>
  db.runAsync(
    `INSERT INTO sync_state (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    toldKey(userId),
    JSON.stringify(told),
  );

const passed = (track: TrackKey, dates: readonly string[]): number =>
  trackProgress(track, dates).reached[0]?.step ?? 0;

/**
 * Se la riga è di questo telefono: l'ultima scrittura nota è sua, oppure non è mai partita ed è
 * ancora in coda. Quelle arrivate con la sincronizzazione hanno l'origine vuota (`applyRows`), e
 * correggerle qui non le rende nuove finché la correzione non è partita: poi l'origine è questa.
 */
const ownRow = (table: string, alias: string) => `coalesce(
  (SELECT o.origin_device IS (SELECT value FROM sync_state WHERE key = 'device_id')
   FROM sync_row_origin AS o WHERE o.user_id = ${alias}.user_id
     AND o.table_name = '${table}' AND o.row_key = json_array(${alias}.id)),
  EXISTS (SELECT 1 FROM sync_outbox AS q WHERE q.user_id = ${alias}.user_id
            AND q.table_name = '${table}' AND q.row_key = json_array(${alias}.id)))`;

/** Una riga delle giornate, e se Oggi la guarda per la prima volta. */
interface CheckedRow extends DayAmount {
  /** Scritta dopo l'ultimo controllo, o di un giorno che allora doveva ancora arrivare. */
  unseen: number;
  own: number;
}

/** Che cosa c'è di nuovo dall'ultimo controllo. */
interface News {
  /** Quante unità di ogni famiglia si devono a righe nuove di questo telefono. */
  units: Partial<Record<TrackKey, number>>;
  /** C'è una riga nuova, di chiunque: da adesso è vista, anche se non ha fatto contare niente. */
  any: boolean;
}

/**
 * Le novità dopo l'ultimo controllo. Per le giornate guarda solo `dates`: una giornata conta se
 * senza le righe nuove di qui non ci sarebbe.
 */
async function newsSince(
  db: SqlDatabase,
  userId: string,
  dates: readonly string[],
  { at: since, day: lastDay }: Told,
): Promise<News> {
  const units: News['units'] = {};
  const days = JSON.stringify(dates);
  const isNew = (row: CheckedRow) => row.unseen !== 0 && row.own !== 0;
  const entries = await db.getAllAsync<CheckedRow & { born: number }>(
    `SELECT e.date, ${PROTEIN} AS amount, ${ownRow('diary_entry', 'e')} AS own,
            e.updated_at > ? OR e.date > ? AS unseen, e.created_at > ? OR e.date > ? AS born
     FROM ${ENTRIES}
     WHERE e.user_id = ? AND e.date IN (SELECT value FROM json_each(?)) AND e.deleted_at IS NULL`,
    since,
    lastDay,
    since,
    lastDay,
    userId,
    days,
  );
  if (entries.some(isNew)) {
    const before = entries.filter((row) => !isNew(row));
    // Una quantità corretta può portare al target, ma la giornata era già registrata.
    const known = entries.filter((row) => !isNew(row) || row.born === 0);
    units.diary = byDay(entries).length - byDay(known).length;
    const goal = await proteinGoal(db, userId);
    units.protein =
      (await daysReached(db, userId, byDay(entries), goal)).length -
      (await daysReached(db, userId, byDay(before), goal)).length;
  }
  const water = await db.getAllAsync<CheckedRow>(
    `SELECT w.date, w.ml AS amount, ${ownRow('water_entry', 'w')} AS own,
            w.updated_at > ? OR w.date > ? AS unseen
     FROM water_entry AS w
     WHERE w.user_id = ? AND w.date IN (SELECT value FROM json_each(?)) AND w.deleted_at IS NULL`,
    since,
    lastDay,
    userId,
    days,
  );
  if (water.some(isNew)) {
    const before = water.filter((row) => !isNew(row));
    const goal = await waterGoal(db, userId);
    units.water =
      (await daysReached(db, userId, byDay(water), goal)).length -
      (await daysReached(db, userId, byDay(before), goal)).length;
  }
  let any = [...entries, ...water].some((row) => row.unseen !== 0);
  for (const track of ROW_KEYS) {
    const { table, join } = ROW_TRACKS[track];
    const row = await db.getFirstAsync<{ unseen: number; own: number }>(
      `SELECT count(*) AS unseen, total(${ownRow(table, 'r')}) AS own FROM ${table} AS r ${join}
       WHERE r.user_id = ? AND r.created_at > ? AND r.deleted_at IS NULL`,
      userId,
      since,
    );
    units[track] = row?.own ?? 0;
    any ||= (row?.unseen ?? 0) > 0;
  }
  return { units, any };
}

function byDay(rows: readonly DayAmount[]): DayAmount[] {
  const sums = new Map<string, number>();
  for (const { date, amount } of rows) sums.set(date, (sums.get(date) ?? 0) + amount);
  return [...sums].map(([date, amount]) => ({ date, amount }));
}

/**
 * I traguardi raggiunti con un gesto appena fatto su questo telefono, da dire in Oggi una volta
 * sola; `dates` sono i giorni che Oggi sta mostrando, e si guardano anche quelli arrivati
 * dall'ultima volta, che possono essere stati preparati prima. Tace su ciò che c'era già la prima
 * volta, che arriva dal ripristino o da un altro telefono, o che dipende da un target cambiato: la
 * soglia deve stare tra quelle passate grazie alle righe nuove di qui.
 */
export async function newMilestones(
  db: SqlDatabase,
  userId: string,
  dates: readonly string[],
  now: Date,
): Promise<Milestone[]> {
  // Prima del ripristino non si sa cosa c'era.
  if (!(await initialPullDone(db, userId))) return [];
  const today = toLocalDate(now);
  const told = await readTold(db, userId);
  const at = now.toISOString();
  // Si parte in silenzio anche se l'ultimo controllo è nel futuro: l'orologio era avanti, e fino
  // ad allora niente risulterebbe nuovo. Un giorno in più può venire da un viaggio verso ovest.
  if (told === null || told.day > addDays(today, 1)) {
    // Si comincia dopo il primo accesso guidato: la pesata che scrive non è un traguardo da dire.
    if (firstAccessNeeded(db, userId)) return [];
    const all = await achievementDates(db, userId, today);
    const steps = Object.fromEntries(
      TRACK_KEYS.map((track) => [
        track,
        Math.max(told?.steps[track] ?? 0, passed(track, all[track])),
      ]),
    );
    await writeTold(db, userId, { at, day: today, steps });
    return [];
  }
  const days = new Set(dates.filter((date) => date <= today));
  let next = addDays(told.day, 1);
  for (; next <= today; next = addDays(next, 1)) days.add(next);
  const news = await newsSince(db, userId, [...days], told);
  const found: Milestone[] = [];
  const steps = { ...told.steps };
  for (const track of TRACK_KEYS) {
    const units = news.units[track] ?? 0;
    if (units === 0) continue;
    const dated = await datesOf(db, userId, track, today);
    const step = passed(track, dated);
    if (step <= (steps[track] ?? 0)) continue;
    steps[track] = step;
    if (dated.length - units < step) found.push({ track, step });
  }
  if (news.any) await writeTold(db, userId, { at, day: today, steps });
  return found;
}
