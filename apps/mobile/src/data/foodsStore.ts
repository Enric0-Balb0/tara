/**
 * Catalogo personale (RF-02, RF-18): i prodotti inseriti a mano stanno nella stessa tabella
 * dei generici con il loro `user_id`, così ricerca, scheda e diario li trattano allo stesso
 * modo. Pronti per la sincronizzazione: id UUIDv7, date e cancellazione logica.
 * Modificarne uno non riscrive il diario, che ha i valori del momento (principio 7).
 */

import { normalizeBarcode } from '@/domain/barcode';
import type { BaseUnit, FoodState } from '@/domain/food';
import { newId } from '@/domain/ids';
import { searchKey } from '@/domain/search';

import { refreshRecipesUsing } from './recipesStore';
import type { SqlDatabase } from './sql';

export interface PersonalFoodInput {
  name: string;
  brand: string | null;
  state: FoodState;
  baseUnit: BaseUnit;
  /** Per 100 g o 100 ml, per codice di nutriente; un nutriente assente manca. */
  values: Readonly<Record<string, number>>;
  /** I valori calcolati da altri (kcal dai kJ, sodio dal sale): provenienza `estimated`. */
  derived?: readonly string[];
  /** Porzione dichiarata (RF-02): grammi o ml e nome facoltativo; il nome senza grammi non c'è. */
  serving?: { grams: number; name: string | null } | null;
  /**
   * Da dove viene ogni valore scritto nel form (RF-11): `open_food_facts` se è ancora quello
   * della scheda, `manual` se l'utente l'ha scritto o corretto. Un codice assente è `manual`.
   */
  provenances?: Readonly<Record<string, 'open_food_facts' | 'manual'>>;
  /**
   * Il barcode (RF-10), normalizzato al salvataggio. In `updateFood` `undefined` lo lascia
   * com'è e `null` lo toglie.
   */
  barcode?: string | null;
}

/** I valori di Open Food Facts li trascrive un'altra persona: confidenza più bassa dell'etichetta. */
const OPEN_FOOD_FACTS_CONFIDENCE = 0.9;

/** Il barcode è già di un altro alimento dell'utente (`foodId`). */
export class BarcodeTakenError extends Error {
  override readonly name = 'BarcodeTakenError';
  constructor(readonly foodId: string) {
    super('Questo codice a barre è già di un altro alimento');
  }
}

export interface PersonalFood {
  id: string;
  name: string;
  brand: string | null;
  state: FoodState;
  baseUnit: BaseUnit;
  kcal: number | null;
}

/**
 * Nome e marca, ognuno su una riga: la ricerca trova il prodotto anche dalla marca. Lo usa
 * anche la sincronizzazione, perché `search_text` non viaggia sul filo.
 */
export function foodSearchText(input: { name: string; brand: string | null }): string {
  return [input.name, input.brand]
    .filter((text): text is string => text !== null && text.trim() !== '')
    .map(searchKey)
    .join('\n');
}

function servingOf(input: PersonalFoodInput): [number | null, string | null] {
  const grams = input.serving?.grams ?? null;
  const name = input.serving?.name?.trim() ?? '';
  return [grams, grams === null || name === '' ? null : name];
}

function brandOf(input: PersonalFoodInput): string | null {
  const brand = input.brand?.trim() ?? '';
  return brand === '' ? null : brand;
}

// Calcolati da altri valori (`estimated`, così in modifica si ricalcolano), della scheda di Open
// Food Facts non toccata, o scritti a mano dall'etichetta (`manual`). Confidenza piena tranne
// per Open Food Facts: la conversione dei calcolati è esatta.
async function insertValues(db: SqlDatabase, foodId: string, input: PersonalFoodInput) {
  const derived = input.derived ?? [];
  const rows = Object.entries(input.values).map(([code, amount]) => {
    const provenance = derived.includes(code)
      ? 'estimated'
      : (input.provenances?.[code] ?? 'manual');
    return [code, amount, provenance, provenance === 'open_food_facts' ? OPEN_FOOD_FACTS_CONFIDENCE : 1];
  });
  await db.runAsync(
    `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
     SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'),
       json_extract(value, '$[3]')
     FROM json_each(?)`,
    foodId,
    JSON.stringify(rows),
  );
}

function barcodeOf(input: PersonalFoodInput): string | null {
  if (input.barcode === undefined || input.barcode === null) return null;
  const barcode = normalizeBarcode(input.barcode);
  if (barcode === null) throw new Error('Barcode non valido: servono da 8 a 14 cifre');
  return barcode;
}

/** L'alimento dell'utente con questo barcode (anche scritto come UPC-A o con gli spazi), se c'è. */
export async function foodByBarcode(
  db: SqlDatabase,
  userId: string,
  raw: string,
): Promise<{ id: string; name: string } | null> {
  const barcode = normalizeBarcode(raw);
  if (barcode === null) return null;
  return db.getFirstAsync<{ id: string; name: string }>(
    `SELECT id, name FROM food
     WHERE user_id = ? AND barcode = ? AND deleted_at IS NULL`,
    userId,
    barcode,
  );
}

async function assertBarcodeFree(
  db: SqlDatabase,
  userId: string,
  barcode: string,
  exceptId: string | null,
) {
  const taken = await foodByBarcode(db, userId, barcode);
  if (taken !== null && taken.id !== exceptId) throw new BarcodeTakenError(taken.id);
}

/** Il source di un alimento nuovo: quello di Open Food Facts se almeno un valore ne è ancora. */
function sourceOf(input: PersonalFoodInput): 'manual' | 'open_food_facts' {
  const derived = input.derived ?? [];
  return Object.entries(input.provenances ?? {}).some(
    ([code, provenance]) =>
      provenance === 'open_food_facts' && code in input.values && !derived.includes(code),
  )
    ? 'open_food_facts'
    : 'manual';
}

export async function createFood(
  db: SqlDatabase,
  userId: string,
  input: PersonalFoodInput,
  now: Date,
): Promise<string> {
  const id = newId(now.getTime());
  const at = now.toISOString();
  const barcode = barcodeOf(input);
  // Alimento e valori insieme: un valore rifiutato non lascia un alimento senza valori.
  await db.withTransactionAsync(async (txn) => {
    if (barcode !== null) await assertBarcodeFree(txn, userId, barcode, null);
    await txn.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, brand,
         serving_g, serving_name, barcode, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      userId,
      input.name.trim(),
      input.state,
      input.baseUnit,
      foodSearchText(input),
      sourceOf(input),
      brandOf(input),
      ...servingOf(input),
      barcode,
      at,
      at,
    );
    await insertValues(txn, id, input);
  });
  return id;
}

/** Sostituisce nome, marca, stato, unità, porzione, valori e (se indicato) barcode; false se l'alimento non è dell'utente. */
export async function updateFood(
  db: SqlDatabase,
  userId: string,
  id: string,
  input: PersonalFoodInput,
  now: Date,
): Promise<boolean> {
  let changed = false;
  const barcode = barcodeOf(input);
  await db.withTransactionAsync(async (txn) => {
    if (barcode !== null) await assertBarcodeFree(txn, userId, barcode, id);
    const { changes } = await txn.runAsync(
      `UPDATE food SET name = ?, state = ?, base_unit = ?, search_text = ?, brand = ?,
         serving_g = ?, serving_name = ?, barcode = CASE WHEN ? THEN ? ELSE barcode END,
         updated_at = ?
       WHERE id = ? AND user_id = ? AND source IS NOT 'recipe' AND deleted_at IS NULL`,
      input.name.trim(),
      input.state,
      input.baseUnit,
      foodSearchText(input),
      brandOf(input),
      ...servingOf(input),
      input.barcode === undefined ? 0 : 1,
      barcode,
      now.toISOString(),
      id,
      userId,
    );
    if (changes === 0) return;
    await txn.runAsync('DELETE FROM nutrient_value WHERE food_id = ?', id);
    await insertValues(txn, id, input);
    // Il preferito è un rimando, non storia: segue il nome nuovo (il diario no, principio 7).
    await txn.runAsync(
      `UPDATE favorite_food SET food_name = ?, food_state = ?, updated_at = ?
       WHERE user_id = ? AND food_id = ? AND deleted_at IS NULL`,
      input.name.trim(),
      input.state,
      now.toISOString(),
      userId,
      id,
    );
    // Le ricette che lo usano si ricalcolano (RF-22); il diario no.
    await refreshRecipesUsing(txn, [id]);
    changed = true;
  });
  return changed;
}

/** Cancellazione logica, preferito compreso: il diario resta com'era, con i suoi valori. */
export async function deleteFood(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  await db.withTransactionAsync(async (txn) => {
    const { changes } = await txn.runAsync(
      `UPDATE food SET deleted_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND source IS NOT 'recipe' AND deleted_at IS NULL`,
      at,
      at,
      id,
      userId,
    );
    if (changes === 0) return;
    await txn.runAsync(
      `UPDATE favorite_food SET deleted_at = ?, updated_at = ?
       WHERE user_id = ? AND food_id = ? AND deleted_at IS NULL`,
      at,
      at,
      userId,
      id,
    );
  });
}

/** Il catalogo personale per la Dispensa, in ordine alfabetico; le ricette hanno il loro elenco. */
export async function personalFoods(db: SqlDatabase, userId: string): Promise<PersonalFood[]> {
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    brand: string | null;
    state: FoodState;
    base_unit: BaseUnit;
    kcal: number | null;
  }>(
    `SELECT f.id, f.name, f.brand, f.state, f.base_unit,
            (SELECT amount_per_100 FROM nutrient_value
             WHERE food_id = f.id AND nutrient_code = 'energy_kcal') AS kcal
     FROM food AS f
     WHERE f.user_id = ? AND f.deleted_at IS NULL AND f.source IS NOT 'recipe'
     ORDER BY f.name COLLATE NOCASE, f.brand COLLATE NOCASE`,
    userId,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    brand: row.brand,
    state: row.state,
    baseUnit: row.base_unit,
    kcal: row.kcal,
  }));
}
