/**
 * La riga dei giorni della settimana (RF-164) nelle impostazioni (`user_setting`, chiave
 * `week_plan`, JSON di `WeekPlan`): sincronizzazione, export, pulizia ed eliminazione la coprono
 * come ogni altra impostazione. Gli id dei tipi stanno dentro il JSON, quindi il ripristino li
 * cambia da qui (`remapWeekPlan`).
 */

import { mapWeekTypes, parseWeekPlan, type WeekPlan } from '@/domain/weekPlan';

import type { SqlDatabase } from './database/sql';

export const WEEK_PLAN_KEY = 'week_plan';

export interface StoredWeekPlan {
  value: string;
  updated_at: string;
}

export function weekPlanRow(db: SqlDatabase, userId: string): Promise<StoredWeekPlan | null> {
  return db.getFirstAsync<StoredWeekPlan>(
    'SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = ?',
    userId,
    WEEK_PLAN_KEY,
  );
}

export async function readWeekPlan(db: SqlDatabase, userId: string): Promise<WeekPlan> {
  return parseWeekPlan((await weekPlanRow(db, userId))?.value ?? null);
}

export async function writeWeekPlan(
  db: SqlDatabase,
  userId: string,
  plan: WeekPlan,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    userId,
    WEEK_PLAN_KEY,
    JSON.stringify(plan),
    now.toISOString(),
  );
}

/**
 * Cambia gli id dei tipi di giornata nella settimana salvata (unione per nome al ripristino).
 * `updated_at` resta com'era: la riga non diventa più recente di quella del server. Restituisce
 * se ha scritto.
 */
export async function remapWeekPlan(
  txn: SqlDatabase,
  userId: string,
  ids: ReadonlyMap<string, string>,
): Promise<boolean> {
  const plan = await readWeekPlan(txn, userId);
  const value = JSON.stringify(mapWeekTypes(plan, ids));
  if (value === JSON.stringify(plan)) return false;
  await txn.runAsync(
    'UPDATE user_setting SET value = ? WHERE user_id = ? AND key = ?',
    value,
    userId,
    WEEK_PLAN_KEY,
  );
  return true;
}
