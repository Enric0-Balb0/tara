/**
 * Integratori (RF-80, RF-81, RF-82): che cosa si prende e la spunta di ogni giorno. Righe
 * dell'utente con cancellazione logica, come il diario. Le regole stanno in
 * `src/domain/supplements.ts`; qui ogni modifica rilegge la riga nella sua transazione, perché
 * intanto può essere arrivata una versione da un altro telefono.
 */

import { addDays } from '@/domain/diary';
import { newId } from '@/domain/ids';
import type { ReminderDay } from '@/domain/reminders';
import { type LabelValues, parseLabelValues } from '@/domain/supplementKinds';
import {
  type DayDose,
  dayDoses,
  type DayGroup,
  type DoseTime,
  editSchedule,
  type Intake,
  type IntakeStatus,
  keepTimeIds,
  type Mark,
  NO_SCHEDULE,
  parseSchedule,
  readSchedule,
  resumeSchedule,
  type Schedule,
  startIsOpen,
  suspendSchedule,
} from '@/domain/supplements';

import type { SqlDatabase } from './database/sql';
import { stampAbove } from './sync/syncApply';
import { dayTypesFor } from './targetsStore';

export interface Supplement {
  id: string;
  name: string;
  brand: string | null;
  /** Il codice in `SUPPLEMENT_KINDS`; null per un nome libero. */
  kind: string | null;
  note: string | null;
  schedule: Schedule;
  labelValues: LabelValues | null;
}

/** Scritto da un'app più recente: riscriverlo ne perderebbe la storia, qui e sugli altri telefoni. */
export class SupplementUnreadableError extends Error {
  constructor() {
    super(
      'Il programma viene da una versione più recente di Tara. Aggiorna l’app per modificarlo.',
    );
    this.name = 'SupplementUnreadableError';
  }
}

function scheduleOf(row: SupplementRow): Schedule {
  const schedule = readSchedule(row.schedule);
  if (schedule === null) throw new SupplementUnreadableError();
  return schedule;
}

/** L'integratore non c'è più: eliminato qui o su un altro telefono mentre lo si modificava. */
export class SupplementMissingError extends Error {
  constructor() {
    super('L’integratore non è più disponibile.');
    this.name = 'SupplementMissingError';
  }
}

interface SupplementRow {
  id: string;
  name: string;
  brand: string | null;
  kind: string | null;
  note: string | null;
  schedule: string;
  label_values: string | null;
  updated_at: string;
}

const COLUMNS = 'id, name, brand, kind, note, schedule, label_values, updated_at';

const fromRow = (row: SupplementRow): Supplement => ({
  id: row.id,
  name: row.name,
  brand: row.brand,
  kind: row.kind,
  note: row.note,
  schedule: parseSchedule(row.schedule),
  labelValues: parseLabelValues(row.label_values),
});

/** Gli integratori dell'utente per nome, anche quelli sospesi o finiti. */
export async function supplements(db: SqlDatabase, userId: string): Promise<Supplement[]> {
  const rows = await db.getAllAsync<SupplementRow>(
    `SELECT ${COLUMNS} FROM supplement WHERE user_id = ? AND deleted_at IS NULL`,
    userId,
  );
  return rows.map(fromRow).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

const rowOf = (db: SqlDatabase, userId: string, id: string) =>
  db.getFirstAsync<SupplementRow>(
    `SELECT ${COLUMNS} FROM supplement WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    id,
    userId,
  );

export async function supplement(
  db: SqlDatabase,
  userId: string,
  id: string,
): Promise<Supplement | null> {
  const row = await rowOf(db, userId, id);
  return row && fromRow(row);
}

/** Gli integratori con almeno una dose segnata quel giorno, presa o no. */
export async function markedSupplements(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<ReadonlySet<string>> {
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT DISTINCT supplement_id AS id FROM supplement_intake
     WHERE user_id = ? AND date = ? AND deleted_at IS NULL`,
    userId,
    date,
  );
  return new Set(rows.map((row) => row.id));
}

/**
 * Da quando vale una modifica: oggi, o domani se oggi una dose di quell'integratore è già
 * segnata. Così un giorno segnato non cambia sotto la spunta.
 */
export async function effectiveDay(
  db: SqlDatabase,
  userId: string,
  id: string,
  today: string,
): Promise<string> {
  return (await markedSupplements(db, userId, today)).has(id) ? addDays(today, 1) : today;
}

export interface SupplementInput {
  /** null per uno nuovo. */
  id: string | null;
  name: string;
  brand: string | null;
  kind: string | null;
  note: string | null;
  labelValues: LabelValues | null;
  dose: number;
  unit: string;
  /** I posti scelti: gli id delle dosi li decide l'archivio. */
  places: readonly Pick<DoseTime, 'moment' | 'meal'>[];
  days: Intake['days'];
  /** Il giorno d'inizio; conta solo se l'integratore non è ancora iniziato. */
  start: string;
  /** L'ultimo giorno; null = sempre. */
  end: string | null;
}

const clean = (text: string | null) => text?.trim() || null;

/**
 * Salva l'integratore e restituisce il suo id. In uno già iniziato la configurazione nuova vale
 * da `effectiveDay` e i giorni prima restano; una fine già passata lo ferma soltanto.
 */
export async function saveSupplement(
  db: SqlDatabase,
  userId: string,
  input: SupplementInput,
  today: string,
  now: Date,
): Promise<string> {
  let saved = input.id;
  await db.withTransactionAsync(async (txn) => {
    const row = input.id === null ? null : await rowOf(txn, userId, input.id);
    if (input.id !== null && row === null) throw new SupplementMissingError();
    const schedule = row === null ? NO_SCHEDULE : scheduleOf(row);
    const effective = row === null ? today : await effectiveDay(txn, userId, row.id, today);
    const intake: Intake = {
      dose: input.dose,
      unit: input.unit,
      times: keepTimeIds(schedule, input.places, () => newId(now.getTime())),
      days: input.days,
    };
    const start = startIsOpen(schedule, today) ? input.start : effective;
    const next = editSchedule(
      schedule,
      start < effective ? start : effective,
      intake,
      input.end,
      start,
    );
    const fields = [
      input.name.trim(),
      clean(input.brand),
      input.kind,
      clean(input.note),
      JSON.stringify(next),
      input.labelValues && JSON.stringify(input.labelValues),
    ];
    if (row === null) {
      saved = newId(now.getTime());
      const stamp = now.toISOString();
      await txn.runAsync(
        `INSERT INTO supplement (id, user_id, name, brand, kind, note, schedule, label_values,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        saved,
        userId,
        ...fields,
        stamp,
        stamp,
      );
      return;
    }
    await txn.runAsync(
      `UPDATE supplement SET name = ?, brand = ?, kind = ?, note = ?, schedule = ?,
         label_values = ?, updated_at = ? WHERE id = ?`,
      ...fields,
      stampAbove(now.toISOString(), row.updated_at),
      row.id,
    );
  });
  return saved!;
}

async function changeSchedule(
  db: SqlDatabase,
  userId: string,
  id: string,
  today: string,
  now: Date,
  change: (schedule: Schedule, from: string) => Schedule,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    const row = await rowOf(txn, userId, id);
    if (row === null) throw new SupplementMissingError();
    const from = await effectiveDay(txn, userId, id, today);
    await txn.runAsync(
      'UPDATE supplement SET schedule = ?, updated_at = ? WHERE id = ?',
      JSON.stringify(change(scheduleOf(row), from)),
      stampAbove(now.toISOString(), row.updated_at),
      id,
    );
  });
}

/** Lo ferma da oggi, o da domani se oggi è già segnato; la configurazione resta. */
export function suspendSupplement(
  db: SqlDatabase,
  userId: string,
  id: string,
  today: string,
  now: Date,
): Promise<void> {
  return changeSchedule(db, userId, id, today, now, suspendSchedule);
}

/** Lo riprende con l'ultima configurazione, senza fine. */
export function resumeSupplement(
  db: SqlDatabase,
  userId: string,
  id: string,
  today: string,
  now: Date,
): Promise<void> {
  return changeSchedule(db, userId, id, today, now, resumeSchedule);
}

/** Lo toglie; i giorni già segnati restano, con la loro copia. */
export async function deleteSupplement(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    const row = await rowOf(txn, userId, id);
    if (row === null) return;
    const stamp = stampAbove(now.toISOString(), row.updated_at);
    await txn.runAsync(
      'UPDATE supplement SET deleted_at = ?, updated_at = ? WHERE id = ?',
      stamp,
      stamp,
      id,
    );
  });
}

export interface SupplementDay {
  groups: DayGroup[];
  /** Se la riga di Oggi serve: c'è un integratore, o una dose segnata quel giorno. */
  visible: boolean;
}

/** Ciò da cui `dayDoses` ricava le dosi, per più giorni con le stesse letture di uno solo. */
export async function supplementInputs(
  db: SqlDatabase,
  userId: string,
  dates: readonly string[],
): Promise<ReminderDay[]> {
  const [list, dayTypes, meals, marks] = await Promise.all([
    supplements(db, userId),
    dayTypesFor(db, userId, dates),
    db.getAllAsync<ReminderDay['meals'][number]>(
      `SELECT id, name, expected_time AS expectedTime FROM meal_slot
       WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY position, id`,
      userId,
    ),
    db.getAllAsync<Mark & { date: string }>(
      `SELECT date, id, supplement_id AS supplementId, dose_id AS doseId, status,
         supplement_name AS name, place, dose, unit
       FROM supplement_intake
       WHERE user_id = ? AND date IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL
       ORDER BY created_at, id`,
      userId,
      JSON.stringify(dates),
    ),
  ]);
  return dates.map((date) => ({
    date,
    dayTypeId: dayTypes[date],
    meals,
    supplements: list,
    marks: marks.filter((mark) => mark.date === date),
  }));
}

/** Le dosi di un giorno, con ciò che è già segnato. */
export async function supplementDay(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<SupplementDay> {
  const [day] = await supplementInputs(db, userId, [date]);
  return {
    groups: dayDoses(day!),
    visible: day!.supplements.length > 0 || day!.marks.length > 0,
  };
}

/** Scrive o cambia la spunta di una dose; se è nuova restituisce l'id della riga. */
async function mark(
  txn: SqlDatabase,
  userId: string,
  date: string,
  dose: DayDose,
  status: IntakeStatus,
  now: Date,
): Promise<string | null> {
  const row = await txn.getFirstAsync<{ id: string; updated_at: string }>(
    `SELECT id, updated_at FROM supplement_intake
     WHERE user_id = ? AND date = ? AND dose_id = ? AND deleted_at IS NULL`,
    userId,
    date,
    dose.doseId,
  );
  if (row !== null) {
    await txn.runAsync(
      'UPDATE supplement_intake SET status = ?, updated_at = ? WHERE id = ?',
      status,
      stampAbove(now.toISOString(), row.updated_at),
      row.id,
    );
    return null;
  }
  const id = newId(now.getTime());
  const stamp = now.toISOString();
  await txn.runAsync(
    `INSERT INTO supplement_intake (id, user_id, date, supplement_id, dose_id, status,
       supplement_name, place, dose, unit, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    date,
    dose.supplementId,
    dose.doseId,
    status,
    dose.name,
    dose.place,
    dose.dose,
    dose.unit,
    stamp,
    stamp,
  );
  return id;
}

/** Segna una dose come presa o non presa. */
export async function setIntake(
  db: SqlDatabase,
  userId: string,
  date: string,
  dose: DayDose,
  status: IntakeStatus,
  now: Date,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    await mark(txn, userId, date, dose, status, now);
  });
}

/**
 * La spunta unica: segna come prese le dosi del giorno non ancora segnate, e lascia stare quelle
 * segnate come non prese. Rilegge il giorno nella transazione: la schermata può essere rimasta
 * indietro. Restituisce gli id delle righe nuove, per "Annulla".
 */
export async function takeAll(
  db: SqlDatabase,
  userId: string,
  date: string,
  now: Date,
): Promise<string[]> {
  const created: string[] = [];
  await db.withTransactionAsync(async (txn) => {
    const { groups } = await supplementDay(txn, userId, date);
    for (const dose of groups.flatMap((group) => group.doses)) {
      if (dose.status !== null) continue;
      const id = await mark(txn, userId, date, dose, 'taken', now);
      if (id !== null) created.push(id);
    }
  });
  return created;
}

/** Toglie le spunte appena messe da `takeAll`; quelle cambiate nel frattempo restano. */
export async function undoTakeAll(
  db: SqlDatabase,
  userId: string,
  ids: readonly string[],
  now: Date,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    const rows = await txn.getAllAsync<{ id: string; updated_at: string }>(
      `SELECT id, updated_at FROM supplement_intake
       WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))
         AND status = 'taken' AND deleted_at IS NULL`,
      userId,
      JSON.stringify(ids),
    );
    for (const row of rows) {
      const stamp = stampAbove(now.toISOString(), row.updated_at);
      await txn.runAsync(
        'UPDATE supplement_intake SET deleted_at = ?, updated_at = ? WHERE id = ?',
        stamp,
        stamp,
        row.id,
      );
    }
  });
}
