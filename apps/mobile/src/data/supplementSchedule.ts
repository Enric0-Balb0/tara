/**
 * Il programma degli integratori (RF-81) per chi tocca pasti e tipi di giornata: gli id stanno
 * dentro il JSON di `supplement.schedule` e non sono una colonna, quindi il ripristino li cambia
 * e li cerca da qui. File a parte come `weekPlanSetting.ts`: `syncRestore` non può dipendere da
 * `supplementsStore`.
 */

import { mapSchedule, parseSchedule, scheduleTypes } from '@/domain/supplements';

import type { SqlDatabase } from './database/sql';
import { queueRow } from './sync/syncApply';
import { rowKeyOf } from './sync/syncRows';

interface StoredSchedule {
  id: string;
  schedule: string;
}

const storedSchedules = (db: SqlDatabase, userId: string) =>
  db.getAllAsync<StoredSchedule>(
    'SELECT id, schedule FROM supplement WHERE user_id = ? AND deleted_at IS NULL',
    userId,
  );

/**
 * Cambia gli id di pasti e tipi nei programmi (unione per nome al ripristino). `updated_at`
 * resta com'era: la riga non diventa più recente di quella del server. Accoda ciò che cambia,
 * perché dentro `withApplying` i trigger tacciono.
 */
export async function remapSupplements(
  txn: SqlDatabase,
  userId: string,
  ids: ReadonlyMap<string, string>,
): Promise<void> {
  if (ids.size === 0) return;
  for (const { id, schedule } of await storedSchedules(txn, userId)) {
    const parsed = parseSchedule(schedule);
    const value = JSON.stringify(mapSchedule(parsed, ids));
    if (value === JSON.stringify(parsed)) continue;
    await txn.runAsync('UPDATE supplement SET schedule = ? WHERE id = ?', value, id);
    await queueRow(txn, userId, 'supplement', rowKeyOf('supplement', { id }));
  }
}

/** I tipi di giornata a cui puntano gli integratori del telefono. */
export async function supplementDayTypes(
  db: SqlDatabase,
  userId: string,
): Promise<ReadonlySet<string>> {
  const rows = await storedSchedules(db, userId);
  return new Set(rows.flatMap(({ schedule }) => [...scheduleTypes(parseSchedule(schedule))]));
}
