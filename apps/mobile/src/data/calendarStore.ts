/**
 * Calendario di Oggi (RF-48): tutti i giorni di un mese con le calorie registrate, i pasti con
 * voci e il target in vigore. Una lettura sola per mese (più quella dei giorni della settimana),
 * con le stesse regole di Oggi, che le applica giorno per giorno: `entriesForDay`, `dayTypeFor`
 * e `targetOn` (un test le confronta).
 */

import { type CalendarDay, monthRange } from '@/domain/calendar';

import type { SqlDatabase } from './database/sql';
import { readWeekPlan } from './weekPlanSetting';

interface DayRow {
  date: string;
  kcal: number | null;
  missing: number | null;
  meals: number | null;
  target_kcal: number | null;
}

export async function monthSummary(
  db: SqlDatabase,
  userId: string,
  month: string,
): Promise<CalendarDay[]> {
  const { first, last } = monthRange(month);
  // Già letta e controllata in TypeScript: un'impostazione rovinata non ferma il calendario.
  const { versions } = await readWeekPlan(db, userId);
  const rows = await db.getAllAsync<DayRow>(
    `WITH RECURSIVE
       input(user_id, first, last) AS (VALUES (?, ?, ?)),
       -- La storia dei giorni della settimana (RF-164): days è null dove era spenta.
       week(start, days) AS (
         SELECT json_extract(value, '$.from'), json_extract(value, '$.days') FROM json_each(?)
       ),
       -- date() su "AAAA-MM-GG" è aritmetica di calendario: niente fusi né ora legale.
       day(date) AS (
         SELECT first FROM input
         UNION ALL SELECT date(date, '+1 day') FROM day WHERE date < (SELECT last FROM input)
       ),
       -- Una voce di un pasto eliminato non conta, come nei totali di Oggi.
       logged AS (
         SELECT e.date, count(DISTINCT e.meal_slot_id) AS meals,
                sum(json_extract(e.nutrients_snapshot, '$.energy_kcal.amount') * e.quantity / 100)
                  AS kcal,
                sum(json_extract(e.nutrients_snapshot, '$.energy_kcal.amount') IS NULL) AS missing
         FROM diary_entry AS e
           JOIN meal_slot AS s
             ON s.id = e.meal_slot_id AND s.user_id = e.user_id AND s.deleted_at IS NULL
         WHERE e.user_id = (SELECT user_id FROM input) AND e.deleted_at IS NULL
           AND e.date BETWEEN (SELECT first FROM input) AND (SELECT last FROM input)
         GROUP BY e.date
       ),
       -- Il tipo del giorno: quello assegnato, se esiste ancora; altrimenti quello del suo giorno
       -- della settimana, nella versione in vigore; altrimenti il primo.
       typed AS (
         SELECT day.date, coalesce(
           (SELECT p.day_type_id FROM day_plan AS p
              JOIN day_type AS t ON t.id = p.day_type_id AND t.deleted_at IS NULL
            WHERE p.user_id = (SELECT user_id FROM input) AND p.date = day.date
              AND p.deleted_at IS NULL),
           (SELECT t.id FROM day_type AS t
            WHERE t.user_id = (SELECT user_id FROM input) AND t.deleted_at IS NULL
              -- strftime conta da domenica, l'elenco da lunedì.
              AND t.id = (SELECT json_extract(week.days,
                            '$[' || ((strftime('%w', day.date) + 6) % 7) || ']')
                          FROM week WHERE week.start <= day.date
                          ORDER BY week.start DESC LIMIT 1)),
           (SELECT id FROM day_type
            WHERE user_id = (SELECT user_id FROM input) AND deleted_at IS NULL
            ORDER BY position, id LIMIT 1)
         ) AS day_type_id
         FROM day
       )
     SELECT typed.date, logged.kcal, logged.missing, logged.meals,
            -- Il target più recente già in vigore quel giorno (RF-53), anche se è senza calorie.
            (SELECT g.kcal FROM day_type_target AS g
             WHERE g.user_id = (SELECT user_id FROM input) AND g.day_type_id = typed.day_type_id
               AND g.valid_from <= typed.date AND g.deleted_at IS NULL
             ORDER BY g.valid_from DESC LIMIT 1) AS target_kcal
     FROM typed LEFT JOIN logged ON logged.date = typed.date
     ORDER BY typed.date`,
    userId,
    first,
    last,
    JSON.stringify(versions),
  );
  return rows.map((row) => ({
    date: row.date,
    kcal: { amount: row.kcal ?? 0, incomplete: (row.missing ?? 0) > 0 },
    meals: row.meals ?? 0,
    targetKcal: row.target_kcal,
  }));
}
