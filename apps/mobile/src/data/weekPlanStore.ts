/**
 * I tipi di giornata nei giorni della settimana (RF-164), come li mostra e li cambia il Piano.
 * La regola del tipo di un giorno è una sola, in `dayTypeFor`: qui si scrive solo la settimana.
 */

import { toLocalDate } from '@/domain/diary';
import { changeWeek, resolveWeek, type WeekDays, weekDaysOn } from '@/domain/weekPlan';

import { entriesForDay } from './diaryStore';
import type { SqlDatabase } from './database/sql';
import { activeDayTypes, assignedDayType, writeKeptDayType, usualDayType } from './targetsStore';
import { readWeekPlan, writeWeekPlan } from './weekPlanSetting';

export interface WeekPlanView {
  enabled: boolean;
  /** Accesa adesso o in passato: qualche giorno la segue. */
  used: boolean;
  /** Il tipo di ogni giorno, da lunedì a domenica; spenta, quelli con cui si riaccende. */
  days: string[];
  /** Oggi ha un tipo suo, diverso da quello che gli darebbe la settimana; null se lo segue. */
  today: { typeId: string; hasEntries: boolean } | null;
}

const hasEntries = async (db: SqlDatabase, userId: string, date: string) =>
  (await entriesForDay(db, userId, date)).length > 0;

export async function weekPlan(db: SqlDatabase, userId: string, now: Date): Promise<WeekPlanView> {
  const date = toLocalDate(now);
  const types = await activeDayTypes(db, userId);
  const plan = await readWeekPlan(db, userId);
  const current = weekDaysOn(plan, date);
  const assigned = await assignedDayType(db, userId, date);
  const kept = assigned !== undefined && assigned !== (await usualDayType(db, userId, date));
  return {
    enabled: current !== null,
    used: plan.versions.some((version) => version.days !== null),
    days:
      types.length === 0
        ? []
        : resolveWeek(
            current ?? plan.last,
            types.map((type) => type.id),
          ),
    today: kept ? { typeId: assigned, hasEntries: await hasEntries(db, userId, date) } : null,
  };
}

/** Cambia la settimana da oggi in poi; `next` riceve i giorni di adesso, null se è spenta. */
async function change(
  db: SqlDatabase,
  userId: string,
  now: Date,
  next: (view: WeekPlanView) => WeekDays | null,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    const view = await weekPlan(txn, userId, now);
    if (view.days.length === 0) return;
    const date = toLocalDate(now);
    const plan = await readWeekPlan(txn, userId);
    const changed = changeWeek(plan, date, next(view));
    if (JSON.stringify(changed) === JSON.stringify(plan)) return;
    // Un giorno già iniziato tiene il suo tipo: di solito l'ha già fissato Oggi, ma le voci
    // possono essere appena arrivate da un altro telefono.
    if (await hasEntries(txn, userId, date)) await writeKeptDayType(txn, userId, date, now);
    await writeWeekPlan(txn, userId, changed, now);
  });
}

/** Accende o spegne la settimana; accesa, riparte dai giorni che c'erano prima. */
export function setWeekEnabled(
  db: SqlDatabase,
  userId: string,
  enabled: boolean,
  now: Date,
): Promise<void> {
  return change(db, userId, now, (view) => (enabled ? view.days : null));
}

/** Il tipo di un giorno della settimana, da 0 (lunedì) a 6. A settimana spenta non fa niente. */
export async function setWeekDay(
  db: SqlDatabase,
  userId: string,
  weekday: number,
  dayTypeId: string,
  now: Date,
): Promise<void> {
  const types = await activeDayTypes(db, userId);
  if (!types.some((type) => type.id === dayTypeId)) return;
  await change(db, userId, now, (view) =>
    view.enabled ? view.days.map((id, index) => (index === weekday ? dayTypeId : id)) : null,
  );
}
