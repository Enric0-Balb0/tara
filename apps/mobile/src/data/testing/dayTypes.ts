import { LEGACY_DAY_TYPES } from '@/domain/targets';

import type { SqlDatabase } from '../database/sql';
import { addDayType, type DayType, ensureDayTypes, renameDayType } from '../targetsStore';

/**
 * Due tipi di giornata, Allenamento e Riposo, come li fa l'utente dal Piano: rinomina quello
 * predefinito e ne aggiunge uno. Richiamata, restituisce quelli che ci sono.
 */
export async function trainingAndRest(
  db: SqlDatabase,
  userId: string,
  now: Date,
): Promise<DayType[]> {
  const types = await ensureDayTypes(db, userId, now);
  const [first] = types;
  if (types.length !== 1 || first?.name !== 'Ogni giorno') return types;
  await renameDayType(db, userId, first.id, 'Allenamento', now);
  await addDayType(db, userId, 'Riposo', now);
  return ensureDayTypes(db, userId, now);
}

/** Allenamento e Riposo come li creavano le versioni fino al 20/12/2026: insieme, in un colpo. */
export async function legacyDayTypes(
  db: SqlDatabase,
  userId: string,
  now: Date,
): Promise<DayType[]> {
  for (const [position, name] of LEGACY_DAY_TYPES.entries()) {
    await db.runAsync(
      'INSERT INTO day_type (id, user_id, name, position, updated_at) VALUES (?, ?, ?, ?, ?)',
      `old-${userId}-${position}`,
      userId,
      name,
      position,
      now.toISOString(),
    );
  }
  return ensureDayTypes(db, userId, now);
}
