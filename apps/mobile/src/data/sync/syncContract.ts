/**
 * Tabelle sincronizzate e loro chiavi sul filo. Rispecchia il contratto condiviso con il
 * backend (`services/api/tests/fixtures/sync/contract.json`): Metro non legge file fuori da
 * `apps/mobile`, quindi i valori stanno qui e `syncContract.test.ts` li confronta con il JSON
 * e con lo schema del telefono. Se una colonna cambia, il test dice quale file aggiornare.
 */

export const CONTRACT_VERSION = 1;

/** Genitori prima dei figli: l'ordine in cui si inviano le righe. */
export const SYNC_TABLES: readonly string[] = [
  'meal_slot',
  'day_type',
  'day_type_target',
  'day_plan',
  'day_type_water',
  'plan_item',
  'diary_entry',
  'food',
  'favorite_food',
  'recipe',
  'recipe_item',
  'saved_meal',
  'saved_meal_item',
  'water_entry',
  'weight_entry',
  'supplement',
  'supplement_intake',
  'user_setting',
  'consent_record',
];

const SPECIAL_KEYS: Readonly<Record<string, readonly string[]>> = {
  recipe: ['food_id'],
  user_setting: ['key'],
};

/**
 * Colonne che restano sul telefono e non viaggiano sul filo. `search_text` si ricava dal nome;
 * il barcode di un alimento personale per ora resta locale, perché il server lo tiene come
 * colonna del solo catalogo e lo rifiuterebbe. `search_visibility` riguarda solo i generici.
 */
const LOCAL_ONLY_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  food: ['search_text', 'barcode', 'search_visibility'],
};

/** Le colonne solo locali di una tabella sincronizzata (vuoto se non ne ha). */
export function localOnlyColumns(table: string): readonly string[] {
  syncKey(table);
  return LOCAL_ONLY_COLUMNS[table] ?? [];
}

/** Le colonne che identificano una riga: `["id"]`, tranne `recipe` e `user_setting`. */
export function syncKey(table: string): readonly string[] {
  if (!SYNC_TABLES.includes(table)) {
    throw new Error(`Tabella non sincronizzata: ${table}`);
  }
  return SPECIAL_KEYS[table] ?? ['id'];
}
