/**
 * Promemoria (RF-150, RF-157) sul telefono. Le scelte sono un'impostazione (`user_setting`,
 * chiave `reminders`): sincronizzazione, export ed eliminazione le coprono già. Se sono accesi
 * vale invece solo per questo telefono (`sync_state`): due telefoni non suonano insieme senza che
 * l'utente l'abbia chiesto su tutti e due. Le regole stanno in `src/domain/reminders.ts`.
 */

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';
import { isTimeOfDay } from '@/domain/mealTime';
import {
  NO_TIME,
  parseReminderSettings,
  type ReminderDay,
  reminderDates,
  type ReminderSettings,
} from '@/domain/reminders';

import { latestConsent } from './account/consentStore';
import { changeSetting } from './changeSetting';
import type { SqlDatabase } from './database/sql';
import { supplementInputs } from './supplementsStore';

export const REMINDERS_KEY = 'reminders';

export async function reminderSettings(
  db: SqlDatabase,
  userId: string,
): Promise<ReminderSettings> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM user_setting WHERE user_id = ? AND key = ?',
    userId,
    REMINDERS_KEY,
  );
  return parseReminderSettings(row?.value ?? null);
}

/**
 * Salva le sole scelte cambiate; null toglie l'orario di un momento. Un orario non valido si
 * rifiuta: partirebbe anche per gli altri telefoni, e in lettura tornerebbe quello proposto.
 */
export async function changeReminderSettings(
  db: SqlDatabase,
  userId: string,
  change: Partial<ReminderSettings>,
  now: Date,
): Promise<void> {
  const given = Object.entries(change).filter(([, value]) => value !== undefined);
  if (given.some(([, value]) => typeof value === 'string' && !isTimeOfDay(value))) {
    throw new Error('Orario non valido');
  }
  // `changeSetting` con null toglierebbe il campo, e tornerebbe l'orario proposto.
  const saved = given.map(([key, value]) => [key, value ?? NO_TIME]);
  await changeSetting(db, userId, REMINDERS_KEY, Object.fromEntries(saved), now);
}

/** Finisce con l'utente: `wipePersonalData` la toglie con le altre sue chiavi. */
const onKey = (userId: string) => `reminders_supplements:${userId}`;

/** Se i promemoria degli integratori sono accesi su questo telefono. */
export async function supplementRemindersOn(db: SqlDatabase, userId: string): Promise<boolean> {
  const row = await db.getFirstAsync('SELECT 1 FROM sync_state WHERE key = ?', onKey(userId));
  return row !== null;
}

/** Li accende o li spegne qui. Come `changeSetting`, a dati cancellati non scrive. */
export async function setSupplementReminders(
  db: SqlDatabase,
  userId: string,
  on: boolean,
): Promise<void> {
  if (!on) {
    await db.runAsync('DELETE FROM sync_state WHERE key = ?', onKey(userId));
    return;
  }
  await db.runAsync(
    `INSERT INTO sync_state (key, value)
     SELECT ?, '1' WHERE EXISTS (SELECT 1 FROM consent_record WHERE user_id = ?)
     ON CONFLICT (key) DO NOTHING`,
    onKey(userId),
    userId,
  );
}

/**
 * Ciò da cui si ricavano i promemoria, da ieri in avanti; null se non se ne deve programmare
 * nessuno: su questo telefono sono spenti, o manca un consenso valido (RNF-09a).
 */
export async function activeReminders(
  db: SqlDatabase,
  userId: string,
  now: Date,
): Promise<{ settings: ReminderSettings; days: ReminderDay[] } | null> {
  if (needsConsent(latestConsent(db, userId), CURRENT_POLICY_VERSION)) return null;
  if (!(await supplementRemindersOn(db, userId))) return null;
  const [settings, days] = await Promise.all([
    reminderSettings(db, userId),
    supplementInputs(db, userId, reminderDates(now)),
  ]);
  return { settings, days };
}
