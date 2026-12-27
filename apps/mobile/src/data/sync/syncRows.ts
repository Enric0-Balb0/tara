/**
 * Righe sul filo della sincronizzazione (RNF-03): dalla tabella del telefono al JSON del
 * contratto e ritorno. Sul filo ci sono le colonne del telefono, tranne quelle solo locali
 * (`search_text` e `barcode` di un alimento); lo snapshot dei valori è un oggetto, i booleani sono `true`/`false` e un
 * alimento personale porta con sé i suoi `nutrients` (le ricette no: si ricalcolano qui).
 */

import { foodSearchText } from '../foodsStore';
import type { SqlDatabase, SqlValue } from '../database/sql';
import { localOnlyColumns, syncKey } from './syncContract';

/** Una riga come viaggia sul filo: nomi di colonna del telefono e valori JSON. */
export type WireRow = Record<string, unknown>;

/** Una versione di riga: vince l'istante più recente, a parità l'id del dispositivo più alto. */
export interface RowVersion {
  updated_at: string;
  origin_device: string;
}

const JSON_COLUMNS = new Set(['nutrients_snapshot', 'schedule', 'label_values']);
const BOOL_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  consent_record: ['age_confirmed'],
};

/** La stessa regola del server: prima l'istante, poi il dispositivo come testo minuscolo. */
export function versionWins(a: RowVersion, b: RowVersion): boolean {
  if (a.updated_at !== b.updated_at) return a.updated_at > b.updated_at;
  return a.origin_device.toLowerCase() > b.origin_device.toLowerCase();
}

/** La chiave della riga come la scrivono i trigger nella coda: `["<id>"]`. */
export function rowKeyOf(table: string, row: WireRow): string {
  return JSON.stringify(syncKey(table).map((column) => row[column]));
}

/** Colonne su cui una riga si riconosce in tabella: per `user_setting` anche l'utente. */
export function conflictColumns(table: string): readonly string[] {
  return table === 'user_setting' ? ['user_id', 'key'] : syncKey(table);
}

const columnsCache = new Map<string, readonly string[]>();

/** Le colonne della tabella sul telefono; lo schema non cambia mentre l'app gira. */
async function tableColumns(db: SqlDatabase, table: string): Promise<readonly string[]> {
  syncKey(table); // solo tabelle sincronizzate: il nome finisce nell'SQL
  const cached = columnsCache.get(table);
  if (cached) return cached;
  const info = await db.getAllAsync<{ name: string }>(
    'SELECT name FROM pragma_table_info(?)',
    table,
  );
  const columns = info.map((column) => column.name);
  if (columns.length > 0) columnsCache.set(table, columns);
  return columns;
}

/**
 * La riga com'è adesso sul telefono, pronta da inviare; null se non c'è (o è di un altro
 * utente). `rowKey` è la chiave della coda.
 */
export async function readWireRow(
  db: SqlDatabase,
  userId: string,
  table: string,
  rowKey: string,
): Promise<WireRow | null> {
  const keys = syncKey(table);
  const values = JSON.parse(rowKey) as unknown;
  if (!Array.isArray(values) || values.length !== keys.length) return null;
  const localOnly = localOnlyColumns(table);
  const columns = (await tableColumns(db, table)).filter((column) => !localOnly.includes(column));
  const row = await db.getFirstAsync<WireRow>(
    `SELECT ${columns.join(', ')} FROM ${table}
     WHERE user_id = ? AND ${keys.map((key) => `${key} = ?`).join(' AND ')}`,
    userId,
    ...(values as SqlValue[]),
  );
  if (!row) return null;
  for (const column of BOOL_COLUMNS[table] ?? []) row[column] = row[column] === 1;
  for (const column of columns) {
    if (JSON_COLUMNS.has(column) && typeof row[column] === 'string') {
      row[column] = JSON.parse(row[column]) as unknown;
    }
  }
  if (table === 'food' && row.source !== 'recipe') {
    row.nutrients = await db.getAllAsync(
      `SELECT nutrient_code AS code, amount_per_100, provenance, confidence
       FROM nutrient_value WHERE food_id = ? ORDER BY nutrient_code`,
      row.id as string,
    );
  }
  return row;
}

function toSql(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'object') return JSON.stringify(value);
  return value as SqlValue;
}

/**
 * Scrive (o sostituisce) una riga arrivata dal server. Le chiavi che la tabella non ha si
 * ignorano, e le colonne solo locali (il barcode) restano quelle del telefono. Per un `food`
 * ricava `search_text` e, se la riga porta `nutrients`, sostituisce i suoi valori; una ricetta
 * tiene i valori calcolati qui.
 */
export async function writeWireRow(db: SqlDatabase, table: string, row: WireRow): Promise<void> {
  const known = await tableColumns(db, table);
  const localOnly = localOnlyColumns(table);
  const values = new Map<string, SqlValue>();
  for (const column of known) {
    if (!localOnly.includes(column) && column in row) values.set(column, toSql(row[column]));
  }
  if (table === 'food') {
    values.set(
      'search_text',
      foodSearchText({
        name: String(row.name ?? ''),
        brand: typeof row.brand === 'string' ? row.brand : null,
      }),
    );
  }
  const columns = [...values.keys()];
  const target = conflictColumns(table);
  const updates = columns.filter((column) => !target.includes(column));
  await db.runAsync(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
     ON CONFLICT (${target.join(', ')}) DO ${
       updates.length === 0
         ? 'NOTHING'
         : `UPDATE SET ${updates.map((column) => `${column} = excluded.${column}`).join(', ')}`
     }`,
    ...values.values(),
  );
  if (table === 'food' && Array.isArray(row.nutrients)) {
    await db.runAsync('DELETE FROM nutrient_value WHERE food_id = ?', row.id as string);
    await db.runAsync(
      `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
       SELECT ?, json_extract(value, '$.code'), json_extract(value, '$.amount_per_100'),
              json_extract(value, '$.provenance'), json_extract(value, '$.confidence')
       FROM json_each(?)`,
      row.id as string,
      JSON.stringify(row.nutrients),
    );
  }
}
