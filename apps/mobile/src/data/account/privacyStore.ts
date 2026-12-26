import { PERSONAL_TABLES, SYNC_BOOKKEEPING_TABLES } from '../database/schema';
import type { SqlDatabase } from '../database/sql';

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

interface ForeignKey {
  table: string;
  from: string;
  to: string;
}

async function hasDeletedAt(db: SqlDatabase, table: string): Promise<boolean> {
  const row = await db.getFirstAsync(
    "SELECT 1 FROM pragma_table_info(?) WHERE name = 'deleted_at'",
    table,
  );
  return row !== null;
}

/**
 * Condizione SQL "la riga `alias` di `table` è viva": non eliminata (`deleted_at`), e vivi
 * anche i genitori personali a cui punta, risalendo le chiavi esterne. Le funzioni di
 * eliminazione segnano solo il genitore (una ricetta eliminata è il suo `food`): i figli di un
 * genitore eliminato sono eliminati anche loro. Vuota se non c'è niente da controllare.
 */
async function aliveCondition(db: SqlDatabase, table: string, alias: string): Promise<string> {
  const conditions: string[] = [];
  if (await hasDeletedAt(db, table)) conditions.push(`${alias}.deleted_at IS NULL`);
  const keys = await db.getAllAsync<ForeignKey>(
    'SELECT "table", "from", "to" FROM pragma_foreign_key_list(?) ORDER BY id, seq',
    table,
  );
  for (const [index, key] of keys.entries()) {
    if (!PERSONAL_TABLES.includes(key.table)) continue;
    const parent = `${alias}_${index}`;
    const parentAlive = await aliveCondition(db, key.table, parent);
    if (parentAlive === '') continue;
    conditions.push(
      `EXISTS (SELECT 1 FROM ${key.table} ${parent}
        WHERE ${parent}.${key.to} = ${alias}.${key.from} AND ${parentAlive})`,
    );
  }
  return conditions.join(' AND ');
}

/** Le righe vive di `table` (`where` sceglie quelle dell'utente), in un ordine stabile. */
async function aliveRows(
  db: SqlDatabase,
  table: string,
  where: string,
  orderBy: string,
  userId: string,
): Promise<Record<string, unknown>[]> {
  const alive = await aliveCondition(db, table, 't');
  return db.getAllAsync<Record<string, unknown>>(
    `SELECT t.* FROM ${table} t WHERE ${where}${alive === '' ? '' : ` AND ${alive}`}
     ORDER BY ${orderBy}`,
    userId,
  );
}

/**
 * Tutte le righe dell'utente, tabella per tabella, senza quelle eliminate (`deleted_at`) né i
 * figli di un genitore eliminato.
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
    tables[table] = await aliveRows(db, table, 't.user_id = ?', 't.rowid', userId);
    if (table === 'food') {
      // Solo gli alimenti dell'utente, vivi (aliveCondition controlla il food a cui punta).
      tables.nutrient_value = await aliveRows(
        db,
        'nutrient_value',
        't.food_id IN (SELECT id FROM food WHERE user_id = ?)',
        't.food_id, t.nutrient_code',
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
 *
 * Con i dati se ne vanno la coda della sincronizzazione, l'origine delle righe e lo stato
 * della sync dell'utente (cursore, epoch, primo pull): al prossimo accesso il telefono
 * riscarica tutto da zero. La coda si svuota per ultima, perché togliere i valori
 * nutrizionali rimette in coda il loro alimento (trigger di `nutrient_value`). Il consenso se ne
 * va per primo: senza, un nome che si salva da solo mentre si pulisce non si scrive più
 * (`appearanceStore`).
 */
export async function wipePersonalData(db: SqlDatabase, userId: string): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    await txn.runAsync('DELETE FROM consent_record WHERE user_id = ?', userId);
    for (const table of PERSONAL_TABLES) {
      // I valori nutrizionali vanno prima del loro alimento (chiave esterna).
      if (table === 'food') {
        await txn.runAsync(`DELETE FROM nutrient_value WHERE food_id IN ${OWN_FOOD}`, userId);
      }
      await txn.runAsync(`DELETE FROM ${table} WHERE user_id = ?`, userId);
    }
    // Le chiavi della sync che finiscono con `:<userId>`; `device_id` è del telefono e resta.
    const suffix = `:${userId}`;
    await txn.runAsync(
      'DELETE FROM sync_state WHERE substr(key, -length(?)) = ?',
      suffix,
      suffix,
    );
    for (const table of SYNC_BOOKKEEPING_TABLES) {
      await txn.runAsync(`DELETE FROM ${table} WHERE user_id = ?`, userId);
    }
  });
}
