/**
 * Tipi di giornata, target e tipo assegnato a ogni giorno (RF-50, RF-51, RF-53) sul telefono.
 * Come il diario: righe dell'utente, cancellazioni logiche, pronte per la sincronizzazione.
 */

import {
  applyDayTypeChanges,
  type DayTypeValues,
  NO_TARGET,
  sameTarget,
} from '@/domain/dayTypeForm';
import { toLocalDate } from '@/domain/diary';
import { newId } from '@/domain/ids';
import { DEFAULT_DAY_TYPES, type MacroTargets, targetFor } from '@/domain/targets';
import { resolveWeek, weekDaysOn, weekdayOf, type WeekPlan } from '@/domain/weekPlan';

import { keepPlanFoods } from './planFoodsStore';
import type { SqlDatabase } from './database/sql';
import { defaultsAllowed } from './sync/syncRestore';
import { setWaterTarget, waterTarget } from './waterStore';
import { readWeekPlan } from './weekPlanSetting';

export interface DayType {
  id: string;
  name: string;
  position: number;
}

export interface DayTarget extends MacroTargets {
  id: string;
  dayTypeId: string;
  validFrom: string;
}

/** I tipi di giornata dell'utente, il primo per primo; non crea quello predefinito. */
export async function activeDayTypes(db: SqlDatabase, userId: string): Promise<DayType[]> {
  return db.getAllAsync<DayType>(
    `SELECT id, name, position FROM day_type
     WHERE user_id = ? AND deleted_at IS NULL ORDER BY position, id`,
    userId,
  );
}

/**
 * I tipi di giornata dell'utente; la prima volta crea "Ogni giorno", ma non prima del
 * ripristino (come `ensureMealSlots`): fino ad allora restituisce []. Chi ha già dei tipi li
 * tiene come sono.
 */
export async function ensureDayTypes(
  db: SqlDatabase,
  userId: string,
  now: Date,
): Promise<DayType[]> {
  const existing = await activeDayTypes(db, userId);
  if (existing.length > 0) return existing;
  if (!(await defaultsAllowed(db, userId))) return [];
  // Una sola istruzione atomica, come per i pasti (diaryStore): niente doppioni, e una
  // transazione non serve.
  const rows = DEFAULT_DAY_TYPES.map((name, position) => [
    newId(now.getTime()),
    userId,
    name,
    position,
    now.toISOString(),
  ]);
  await db.runAsync(
    `INSERT INTO day_type (id, user_id, name, position, updated_at)
     SELECT column1, column2, column3, column4, column5
     FROM (VALUES ${rows.map(() => '(?, ?, ?, ?, ?)').join(', ')})
     WHERE NOT EXISTS (SELECT 1 FROM day_type WHERE user_id = ? AND deleted_at IS NULL)`,
    ...rows.flat(),
    userId,
  );
  return activeDayTypes(db, userId);
}

export async function addDayType(
  db: SqlDatabase,
  userId: string,
  name: string,
  now: Date,
): Promise<DayType> {
  const last = await db.getFirstAsync<{ position: number | null }>(
    'SELECT max(position) AS position FROM day_type WHERE user_id = ? AND deleted_at IS NULL',
    userId,
  );
  const type = {
    id: newId(now.getTime()),
    name: name.trim(),
    position: (last?.position ?? -1) + 1,
  };
  await db.runAsync(
    'INSERT INTO day_type (id, user_id, name, position, updated_at) VALUES (?, ?, ?, ?, ?)',
    type.id,
    userId,
    type.name,
    type.position,
    now.toISOString(),
  );
  return type;
}

export async function renameDayType(
  db: SqlDatabase,
  userId: string,
  id: string,
  name: string,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `UPDATE day_type SET name = ?, updated_at = ?
     WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    name.trim(),
    now.toISOString(),
    id,
    userId,
  );
}

/**
 * Elimina un tipo; i giorni assegnati a lui tornano a quello della settimana (RF-164) o al primo,
 * e i giorni della settimana con lui al primo. L'ultimo non si elimina.
 */
export async function deleteDayType(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<void> {
  const types = await activeDayTypes(db, userId);
  if (!types.some((type) => type.id === id)) return;
  if (types.length <= 1) throw new Error("Non si può eliminare l'ultimo tipo di giornata");
  await keepPlanFoods(db, userId);
  await db.runAsync(
    'UPDATE day_type SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    now.toISOString(),
    now.toISOString(),
    id,
    userId,
  );
}

/** Il tipo assegnato a una data (a mano, o fissato da `keepDayType`), se esiste ancora. */
export async function assignedDayType(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<string | undefined> {
  const assigned = await db.getFirstAsync<{ day_type_id: string }>(
    `SELECT p.day_type_id FROM day_plan AS p
       JOIN day_type AS t ON t.id = p.day_type_id AND t.deleted_at IS NULL
     WHERE p.user_id = ? AND p.date = ? AND p.deleted_at IS NULL`,
    userId,
    date,
  );
  return assigned?.day_type_id;
}

/**
 * Il tipo di una data senza assegnazione: quello del suo giorno della settimana, se quel giorno
 * la settimana era accesa (RF-164) e il tipo c'è ancora, altrimenti il primo.
 */
export async function usualDayType(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<string | undefined> {
  const types = await activeDayTypes(db, userId);
  if (types.length === 0) return undefined;
  return weekDayType(await readWeekPlan(db, userId), types, date);
}

const weekDayType = (plan: WeekPlan, types: readonly DayType[], date: string) =>
  resolveWeek(
    weekDaysOn(plan, date),
    types.map((type) => type.id),
  )[weekdayOf(date)];

/**
 * Il tipo del giorno, la regola unica dell'app: quello assegnato, altrimenti quello della
 * settimana, altrimenti il primo. `monthSummary` la ripete in SQL (un test le confronta).
 */
export async function dayTypeFor(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<string | undefined> {
  return (await assignedDayType(db, userId, date)) ?? (await usualDayType(db, userId, date));
}

/** Come `dayTypeFor`, per più giorni con tre letture in tutto. */
export async function dayTypesFor(
  db: SqlDatabase,
  userId: string,
  dates: readonly string[],
): Promise<Record<string, string | undefined>> {
  const [assigned, types, plan] = await Promise.all([
    db.getAllAsync<{ date: string; day_type_id: string }>(
      `SELECT p.date, p.day_type_id FROM day_plan AS p
         JOIN day_type AS t ON t.id = p.day_type_id AND t.deleted_at IS NULL
       WHERE p.user_id = ? AND p.date IN (SELECT value FROM json_each(?))
         AND p.deleted_at IS NULL`,
      userId,
      JSON.stringify(dates),
    ),
    activeDayTypes(db, userId),
    readWeekPlan(db, userId),
  ]);
  const byDate = new Map(assigned.map((row) => [row.date, row.day_type_id]));
  return Object.fromEntries(
    dates.map((date) => [date, byDate.get(date) ?? weekDayType(plan, types, date)]),
  );
}

async function ownsType(db: SqlDatabase, userId: string, dayTypeId: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM day_type WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    dayTypeId,
    userId,
  );
  return row !== null;
}

/**
 * Fissa il tipo di un giorno che ancora non ne ha uno, con quello che vale adesso. Si chiama
 * per i giorni con voci registrate: così eliminare o riordinare i tipi dopo non cambia il
 * target con cui quei giorni sono stati confrontati (RF-53).
 */
export async function keepDayType(
  db: SqlDatabase,
  userId: string,
  date: string,
  now: Date,
): Promise<void> {
  // Di solito il tipo c'è già: si controlla prima, senza mettersi in coda per scrivere.
  if ((await assignedDayType(db, userId, date)) !== undefined) return;
  await db.withTransactionAsync((txn) => writeKeptDayType(txn, userId, date, now));
}

/**
 * Come `keepDayType`, dentro la transazione di chi la chiama. Ricontrolla: un pull può aver
 * appena portato il tipo scelto su un altro telefono, che resta.
 */
export async function writeKeptDayType(
  db: SqlDatabase,
  userId: string,
  date: string,
  now: Date,
): Promise<void> {
  if ((await assignedDayType(db, userId, date)) !== undefined) return;
  const current = await usualDayType(db, userId, date);
  if (current !== undefined) await writeDayType(db, userId, date, current, now);
}

/** Assegna un tipo a una data, al posto di quello che c'è. Un tipo altrui non si assegna. */
export async function setDayType(
  db: SqlDatabase,
  userId: string,
  date: string,
  dayTypeId: string,
  now: Date,
): Promise<void> {
  await db.withTransactionAsync((txn) => writeDayType(txn, userId, date, dayTypeId, now));
}

/** Come `setDayType`, dentro la transazione di chi la chiama. */
export async function writeDayType(
  db: SqlDatabase,
  userId: string,
  date: string,
  dayTypeId: string,
  now: Date,
): Promise<void> {
  if (!(await ownsType(db, userId, dayTypeId))) return;
  const stamp = now.toISOString();
  const existing = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM day_plan WHERE user_id = ? AND date = ? AND deleted_at IS NULL',
    userId,
    date,
  );
  if (existing) {
    await db.runAsync(
      'UPDATE day_plan SET day_type_id = ?, updated_at = ? WHERE id = ?',
      dayTypeId,
      stamp,
      existing.id,
    );
    return;
  }
  await db.runAsync(
    'INSERT INTO day_plan (id, user_id, date, day_type_id, updated_at) VALUES (?, ?, ?, ?, ?)',
    newId(now.getTime()),
    userId,
    date,
    dayTypeId,
    stamp,
  );
}

interface TargetRow {
  id: string;
  day_type_id: string;
  valid_from: string;
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
}

/**
 * Imposta il target di un tipo da un giorno in poi; se quel giorno ne ha già uno lo corregge,
 * così più modifiche nello stesso giorno non lasciano una storia di tentativi. Legge e poi
 * scrive: va chiamata in una transazione, o un pull può portare la stessa riga nel mezzo.
 */
export async function setTarget(
  db: SqlDatabase,
  userId: string,
  dayTypeId: string,
  validFrom: string,
  values: MacroTargets,
  now: Date,
): Promise<void> {
  if (!(await ownsType(db, userId, dayTypeId))) return;
  const stamp = now.toISOString();
  const existing = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM day_type_target
     WHERE user_id = ? AND day_type_id = ? AND valid_from = ? AND deleted_at IS NULL`,
    userId,
    dayTypeId,
    validFrom,
  );
  if (existing) {
    await db.runAsync(
      `UPDATE day_type_target SET kcal = ?, protein_g = ?, carbs_g = ?, fat_g = ?, updated_at = ?
       WHERE id = ?`,
      values.kcal,
      values.protein_g,
      values.carbs_g,
      values.fat_g,
      stamp,
      existing.id,
    );
    return;
  }
  await db.runAsync(
    `INSERT INTO day_type_target
       (id, user_id, day_type_id, valid_from, kcal, protein_g, carbs_g, fat_g, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(now.getTime()),
    userId,
    dayTypeId,
    validFrom,
    values.kcal,
    values.protein_g,
    values.carbs_g,
    values.fat_g,
    stamp,
  );
}

/** Il target del tipo in vigore in quella data (RF-53); undefined se non ce n'è uno. */
export async function targetOn(
  db: SqlDatabase,
  userId: string,
  dayTypeId: string,
  date: string,
): Promise<DayTarget | undefined> {
  const rows = await db.getAllAsync<TargetRow>(
    `SELECT id, day_type_id, valid_from, kcal, protein_g, carbs_g, fat_g FROM day_type_target
     WHERE user_id = ? AND day_type_id = ? AND valid_from <= ? AND deleted_at IS NULL`,
    userId,
    dayTypeId,
    date,
  );
  const row = targetFor(
    rows.map((r) => ({ ...r, validFrom: r.valid_from })),
    date,
  );
  return row
    ? {
        id: row.id,
        dayTypeId: row.day_type_id,
        validFrom: row.valid_from,
        kcal: row.kcal,
        protein_g: row.protein_g,
        carbs_g: row.carbs_g,
        fat_g: row.fat_g,
      }
    : undefined;
}

/**
 * Salva la scheda di un tipo: nome, target e acqua insieme, tutto o niente. Scrive solo ciò che
 * l'utente ha cambiato rispetto a `shown`, i valori che la scheda mostrava: rinominare non
 * aggiunge un target alla storia (RF-53) né riscrive quello arrivato intanto da un altro
 * telefono. Un target cambiato vale da oggi; l'acqua non ha storia (RF-61). False, senza scrivere, se il tipo non c'è più (tolto
 * dal ripristino o su un altro telefono).
 */
export async function saveDayType(
  db: SqlDatabase,
  userId: string,
  id: string,
  values: DayTypeValues,
  shown: DayTypeValues,
  now: Date,
): Promise<boolean> {
  let saved = false;
  await db.withTransactionAsync(async (txn) => {
    const type = (await activeDayTypes(txn, userId)).find((candidate) => candidate.id === id);
    if (type === undefined) return;
    const today = toLocalDate(now);
    const current: DayTypeValues = {
      name: type.name,
      target: (await targetOn(txn, userId, id, today)) ?? NO_TARGET,
      waterMl: await waterTarget(txn, userId, id),
    };
    const next = applyDayTypeChanges(current, shown, values);
    if (next.name !== current.name) await renameDayType(txn, userId, id, next.name, now);
    if (!sameTarget(next.target, current.target)) {
      await setTarget(txn, userId, id, today, next.target, now);
    }
    if (next.waterMl !== current.waterMl) {
      await setWaterTarget(txn, userId, id, next.waterMl, now);
    }
    saved = true;
  });
  return saved;
}
