import { PERSONAL_TABLES } from './schema';
import type { SqlDatabase } from './sql';

/** Export dei dati di un utente (RNF-09c): il formato è stabile, `version` cambia se cambia. */
export interface PersonalExport {
  format: 'tara-export';
  version: 1;
  exported_at: string;
  user_id: string;
  tables: Record<string, Record<string, unknown>[]>;
}

/** `nutrient_value` non ha `user_id`: sta con i `food` dell'utente, subito dopo `food`. */
const OWN_FOOD = '(SELECT id FROM food WHERE user_id = ?)';

/**
 * Tutte le righe dell'utente, tabella per tabella, senza quelle eliminate (`deleted_at`).
 * Il catalogo dei generici non è dell'utente e non c'è; i valori nutrizionali dei suoi
 * alimenti personali sì (`nutrient_value`).
 */
export async function exportPersonalData(
  db: SqlDatabase,
  userId: string,
  now: Date,
): Promise<PersonalExport> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const table of PERSONAL_TABLES) {
    const soft = await db.getFirstAsync(
      "SELECT 1 FROM pragma_table_info(?) WHERE name = 'deleted_at'",
      table,
    );
    tables[table] = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM ${table} WHERE user_id = ?${soft ? ' AND deleted_at IS NULL' : ''} ORDER BY rowid`,
      userId,
    );
    if (table === 'food') {
      tables.nutrient_value = await db.getAllAsync<Record<string, unknown>>(
        `SELECT * FROM nutrient_value WHERE food_id IN ${OWN_FOOD}
         ORDER BY food_id, nutrient_code`,
        userId,
      );
    }
  }
  return {
    format: 'tara-export',
    version: 1,
    exported_at: now.toISOString(),
    user_id: userId,
    tables,
  };
}

/**
 * Toglie dal telefono tutti i dati dell'utente, davvero (DELETE, non `deleted_at`), in una
 * transazione: o c'è tutto o non è cambiato niente. Il catalogo e le righe degli altri
 * utenti restano.
 */
export async function wipePersonalData(db: SqlDatabase, userId: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const table of PERSONAL_TABLES) {
      // I valori nutrizionali vanno prima del loro alimento (chiave esterna).
      if (table === 'food') {
        await db.runAsync(`DELETE FROM nutrient_value WHERE food_id IN ${OWN_FOOD}`, userId);
      }
      await db.runAsync(`DELETE FROM ${table} WHERE user_id = ?`, userId);
    }
  });
}
