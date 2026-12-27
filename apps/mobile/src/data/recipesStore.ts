/**
 * Ricette (RF-20, RF-21, RF-22): una ricetta è un alimento personale (`source = 'recipe'`),
 * così ricerca, scheda, diario, piano e preferiti la trattano come gli altri. I suoi valori
 * per 100 g sono materializzati in `nutrient_value` e ricalcolati quando cambia la ricetta o
 * un ingrediente; il diario ha la copia dei valori del momento e non si riscrive (principio 7).
 */

import type { BaseUnit, FoodState } from '@/domain/food';
import { newId } from '@/domain/ids';
import { type Pieces, piecesOf } from '@/domain/pieces';
import { recipeValues, type RecipeYield } from '@/domain/recipe';
import { searchKey } from '@/domain/search';

import type { SqlDatabase } from './database/sql';

export interface RecipeInput {
  name: string;
  yield: RecipeYield;
  /** Ingredienti in ordine, a crudo. */
  items: { foodId: string; gramsRaw: number; pieces?: Pieces | null }[];
}

export interface RecipeDetail {
  id: string;
  name: string;
  yield: RecipeYield;
  items: {
    id: string;
    foodId: string;
    foodName: string;
    foodState: FoodState;
    /** 'ml' per un liquido: nel totale della ricetta 1 ml vale 1 g. */
    foodBaseUnit: BaseUnit;
    gramsRaw: number;
    /** Come si è inserita la quantità (RF-41): "2 uova"; null se in grammi. */
    pieces: Pieces | null;
  }[];
  totalWeightG: number;
  servingG: number | null;
  /**
   * Gli ingredienti spariti dal catalogo: finché restano nella ricetta i valori non si
   * ricalcolano (restano quelli di prima), quindi la resa non si può cambiare.
   */
  missingIngredients: string[];
}

/** Com'è andato l'aggiornamento del peso da cotto. */
export type CookedWeightResult = 'updated' | 'not_found' | 'missing_ingredients';

export interface RecipeListItem {
  id: string;
  name: string;
  kcalPer100: number | null;
  totalWeightG: number;
  yield: RecipeYield;
}

interface RecipeRow {
  yield_mode: 'portions' | 'weight';
  portions: number | null;
  cooked_weight_g: number | null;
}

/**
 * Colonna SQL con il peso intero di una ricetta, quello cotto o la somma dei crudi; NULL per
 * ogni altro alimento. `foodId` è una colonna scritta nel codice, mai testo dell'utente.
 */
export function recipeWeightColumn(foodId: string): string {
  return `(SELECT CASE w.yield_mode WHEN 'weight' THEN w.cooked_weight_g ELSE
             (SELECT sum(grams_raw) FROM recipe_item
              WHERE recipe_id = w.food_id AND deleted_at IS NULL) END
           FROM recipe AS w WHERE w.food_id = ${foodId})`;
}

function yieldOf(row: RecipeRow): RecipeYield {
  return row.yield_mode === 'portions'
    ? { mode: 'portions', portions: row.portions ?? 0 }
    : { mode: 'weight', cookedWeightG: row.cooked_weight_g ?? 0 };
}

async function insertRecipeRows(
  db: SqlDatabase,
  userId: string,
  id: string,
  input: RecipeInput,
  now: Date,
  insertRecipe: boolean,
) {
  const at = now.toISOString();
  const { yield: recipeYield } = input;
  // Un ingrediente è un generico condiviso o un alimento dell'utente (anche eliminato, se era
  // già nella ricetta): mai quello di un altro, che la sincronizzazione non gli darebbe.
  const foreign = await db.getAllAsync<{ id: string }>(
    `SELECT DISTINCT value AS id FROM json_each(?)
     WHERE NOT EXISTS (
       SELECT 1 FROM food WHERE id = value AND (user_id IS NULL OR user_id = ?))`,
    JSON.stringify(input.items.map((item) => item.foodId)),
    userId,
  );
  if (foreign.length > 0) {
    throw new Error(
      `Ingrediente non nel catalogo dell'utente: ${foreign.map((row) => row.id).join(', ')}`,
    );
  }
  if (insertRecipe) {
    await db.runAsync(
      `INSERT INTO recipe (food_id, user_id, yield_mode, portions, cooked_weight_g, created_at,
         updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      userId,
      recipeYield.mode,
      recipeYield.mode === 'portions' ? recipeYield.portions : null,
      recipeYield.mode === 'weight' ? recipeYield.cookedWeightG : null,
      at,
      at,
    );
  } else {
    await db.runAsync(
      `UPDATE recipe SET yield_mode = ?, portions = ?, cooked_weight_g = ?, updated_at = ?
       WHERE food_id = ?`,
      recipeYield.mode,
      recipeYield.mode === 'portions' ? recipeYield.portions : null,
      recipeYield.mode === 'weight' ? recipeYield.cookedWeightG : null,
      at,
      id,
    );
  }
  for (const [position, item] of input.items.entries()) {
    await db.runAsync(
      `INSERT INTO recipe_item (id, user_id, recipe_id, ingredient_food_id, grams_raw, pieces,
         piece_name, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(now.getTime()),
      userId,
      id,
      item.foodId,
      item.gramsRaw,
      item.pieces?.count ?? null,
      item.pieces?.name ?? null,
      position,
      at,
      at,
    );
  }
}

/** Un ingrediente della ricetta non c'è più in `food` (sparito con un catalogo nuovo). */
async function hasMissingIngredient(db: SqlDatabase, recipeId: string): Promise<boolean> {
  const missing = await db.getFirstAsync(
    `SELECT 1 FROM recipe_item AS i
     WHERE i.recipe_id = ? AND i.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM food WHERE id = i.ingredient_food_id)`,
    recipeId,
  );
  return missing !== null;
}

/** Ricalcola e riscrive i valori di una ricetta; la transazione è di chi chiama. */
async function writeValues(db: SqlDatabase, recipeId: string): Promise<void> {
  const recipe = await db.getFirstAsync<RecipeRow>(
    `SELECT r.yield_mode, r.portions, r.cooked_weight_g
     FROM recipe AS r JOIN food AS f ON f.id = r.food_id
     WHERE r.food_id = ? AND f.deleted_at IS NULL`,
    recipeId,
  );
  if (recipe === null) return;
  // Un ingrediente sparito dal catalogo: i valori di prima restano, non si azzerano.
  if (await hasMissingIngredient(db, recipeId)) return;
  // Gli ingredienti si leggono anche se eliminati: la ricetta non perde i valori.
  const rows = await db.getAllAsync<{
    item_id: string;
    grams_raw: number;
    code: string | null;
    amount: number | null;
    confidence: number | null;
  }>(
    `SELECT i.id AS item_id, i.grams_raw, v.nutrient_code AS code, v.amount_per_100 AS amount,
            v.confidence
     FROM recipe_item AS i
     LEFT JOIN nutrient_value AS v ON v.food_id = i.ingredient_food_id
     WHERE i.recipe_id = ? AND i.deleted_at IS NULL
     ORDER BY i.position`,
    recipeId,
  );
  const items = new Map<string, { grams: number; per100: Record<string, number> }>();
  const confidence = new Map<string, number>();
  for (const row of rows) {
    const item = items.get(row.item_id) ?? { grams: row.grams_raw, per100: {} };
    items.set(row.item_id, item);
    if (row.code === null || row.amount === null) continue;
    item.per100[row.code] = row.amount;
    confidence.set(row.code, Math.min(confidence.get(row.code) ?? 1, row.confidence ?? 1));
  }
  const { per100 } = recipeValues([...items.values()], yieldOf(recipe));
  const values = Object.entries(per100).map(([code, amount]) => [
    code,
    amount,
    confidence.get(code) ?? 1,
  ]);
  await db.runAsync('DELETE FROM nutrient_value WHERE food_id = ?', recipeId);
  await db.runAsync(
    `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
     SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), 'estimated',
            json_extract(value, '$[2]')
     FROM json_each(?)`,
    recipeId,
    JSON.stringify(values),
  );
}

async function recipesUsing(db: SqlDatabase, foodIds: readonly string[]): Promise<string[]> {
  const rows = await db.getAllAsync<{ recipe_id: string }>(
    `SELECT DISTINCT recipe_id FROM recipe_item
     WHERE deleted_at IS NULL AND ingredient_food_id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(foodIds),
  );
  return rows.map((row) => row.recipe_id);
}

// Una ricetta dentro un'altra: il ricalcolo risale di livello in livello. Il limite ferma
// anche un eventuale giro (A in B e B in A), che il database non vieta.
const MAX_NESTING = 5;

async function refreshAll(db: SqlDatabase, recipeIds: readonly string[]): Promise<void> {
  let frontier = [...recipeIds];
  for (let depth = 0; depth < MAX_NESTING && frontier.length > 0; depth++) {
    for (const id of frontier) await writeValues(db, id);
    frontier = await recipesUsing(db, frontier);
  }
}

/**
 * Ricalcola le ricette che usano uno di questi alimenti (RF-22), a catena. Dentro la
 * transazione di chi chiama: la usa `updateFood`.
 */
export async function refreshRecipesUsing(
  db: SqlDatabase,
  foodIds: readonly string[],
): Promise<void> {
  await refreshAll(db, await recipesUsing(db, foodIds));
}

/**
 * Ricalcola e riscrive i valori delle ricette indicate, o di tutte quelle non eliminate:
 * provenienza `estimated`, confidenza la minima tra gli ingredienti per quel nutriente.
 */
export async function refreshRecipeValues(
  db: SqlDatabase,
  recipeIds?: readonly string[],
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    await refreshAll(txn, recipeIds ?? (await liveRecipeIds(txn)));
  });
}

async function liveRecipeIds(db: SqlDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ food_id: string }>(
    `SELECT r.food_id FROM recipe AS r JOIN food AS f ON f.id = r.food_id
     WHERE f.deleted_at IS NULL`,
  );
  return rows.map((row) => row.food_id);
}

const RECIPES_STALE = 'recipes_stale';

/**
 * Segna le ricette da ricalcolare (spec 6.12): un catalogo nuovo o righe arrivate dalla
 * sincronizzazione. Il segno resta finché un ricalcolo non riesce.
 */
export async function markRecipesStale(db: SqlDatabase): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_state (key, value) VALUES (?, '1')
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    RECIPES_STALE,
  );
}

/**
 * Se le ricette sono segnate, le ricalcola tutte e toglie il segno nella stessa transazione:
 * un segno messo durante il ricalcolo non va perso. Se il ricalcolo fallisce il segno resta e
 * il prossimo avvio (o giro di sincronizzazione) riprova; l'errore non risale.
 */
export async function refreshStaleRecipes(db: SqlDatabase): Promise<void> {
  try {
    await db.withTransactionAsync(async (txn) => {
      const flag = await txn.getFirstAsync<{ value: string }>(
        'SELECT value FROM sync_state WHERE key = ?',
        RECIPES_STALE,
      );
      if (flag?.value !== '1') return;
      await refreshAll(txn, await liveRecipeIds(txn));
      await txn.runAsync("UPDATE sync_state SET value = '0' WHERE key = ?", RECIPES_STALE);
    });
  } catch (error) {
    // Il segno resta: si riprova al prossimo giro.
    console.error('Ricalcolo delle ricette non riuscito', error);
  }
}

/**
 * Le ricette che contengono questa, direttamente o dentro altre ricette: non si possono
 * offrire come suoi ingredienti, o si chiuderebbe un giro. UNION ferma anche un giro già
 * presente nei dati.
 */
export async function recipesContaining(db: SqlDatabase, recipeId: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ id: string }>(
    `WITH RECURSIVE parents(id) AS (
       SELECT recipe_id FROM recipe_item WHERE ingredient_food_id = ? AND deleted_at IS NULL
       UNION
       SELECT i.recipe_id FROM recipe_item AS i JOIN parents AS p ON i.ingredient_food_id = p.id
       WHERE i.deleted_at IS NULL
     )
     SELECT id FROM parents`,
    recipeId,
  );
  return rows.map((row) => row.id);
}

export async function createRecipe(
  db: SqlDatabase,
  userId: string,
  input: RecipeInput,
  now: Date,
): Promise<string> {
  const id = newId(now.getTime());
  const at = now.toISOString();
  await db.withTransactionAsync(async (txn) => {
    await txn.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at,
         updated_at)
       VALUES (?, ?, ?, 'not_applicable', 'g', ?, 'recipe', ?, ?)`,
      id,
      userId,
      input.name.trim(),
      searchKey(input.name.trim()),
      at,
      at,
    );
    await insertRecipeRows(txn, userId, id, input, now, true);
    await refreshAll(txn, [id]);
  });
  return id;
}

/** Sostituisce nome, resa e ingredienti; false se la ricetta non è dell'utente o è eliminata. */
export async function updateRecipe(
  db: SqlDatabase,
  userId: string,
  id: string,
  input: RecipeInput,
  now: Date,
): Promise<boolean> {
  let changed = false;
  const at = now.toISOString();
  await db.withTransactionAsync(async (txn) => {
    const name = input.name.trim();
    const { changes } = await txn.runAsync(
      `UPDATE food SET name = ?, search_text = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND source = 'recipe' AND deleted_at IS NULL`,
      name,
      searchKey(name),
      at,
      id,
      userId,
    );
    if (changes === 0) return;
    await txn.runAsync(
      `UPDATE recipe_item SET deleted_at = ?, updated_at = ?
       WHERE recipe_id = ? AND user_id = ? AND deleted_at IS NULL`,
      at,
      at,
      id,
      userId,
    );
    await insertRecipeRows(txn, userId, id, input, now, false);
    // Il preferito è un rimando, non storia: segue il nome nuovo (il diario no, principio 7).
    await txn.runAsync(
      `UPDATE favorite_food SET food_name = ?, updated_at = ?
       WHERE user_id = ? AND food_id = ? AND deleted_at IS NULL`,
      name,
      at,
      userId,
      id,
    );
    await refreshAll(txn, [id]);
    changed = true;
  });
  return changed;
}

/**
 * Il peso da cotto di oggi (RF-23): cambia solo la resa e ricalcola i valori per 100 g; gli
 * ingredienti restano com'erano e le voci già nel diario hanno i loro valori (principio 7).
 * Con un ingrediente sparito dal catalogo non cambia nulla: i valori non si ricalcolerebbero.
 */
export async function setCookedWeight(
  db: SqlDatabase,
  userId: string,
  id: string,
  grams: number,
  now: Date,
): Promise<CookedWeightResult> {
  let result: CookedWeightResult = 'not_found';
  const at = now.toISOString();
  await db.withTransactionAsync(async (txn) => {
    const recipe = await txn.getFirstAsync(
      `SELECT 1 FROM recipe AS r JOIN food AS f ON f.id = r.food_id
       WHERE r.food_id = ? AND f.user_id = ? AND f.deleted_at IS NULL
         AND r.yield_mode = 'weight'`,
      id,
      userId,
    );
    if (recipe === null) return;
    if (await hasMissingIngredient(txn, id)) {
      result = 'missing_ingredients';
      return;
    }
    await txn.runAsync(
      'UPDATE recipe SET cooked_weight_g = ?, updated_at = ? WHERE food_id = ?',
      grams,
      at,
      id,
    );
    await txn.runAsync('UPDATE food SET updated_at = ? WHERE id = ?', at, id);
    await refreshAll(txn, [id]);
    result = 'updated';
  });
  return result;
}

/**
 * I valori per 100 degli ingredienti per l'anteprima dell'editor, letti come li legge il
 * calcolo salvato: anche di un alimento eliminato. `missing`: quelli spariti dal catalogo;
 * `recipeWeights`: il peso intero di quelli che sono ricette.
 */
export async function ingredientValues(
  db: SqlDatabase,
  foodIds: readonly string[],
): Promise<{
  values: Record<string, Record<string, number>>;
  missing: string[];
  recipeWeights: Record<string, number>;
}> {
  const rows = await db.getAllAsync<{
    id: string;
    code: string | null;
    amount: number | null;
    recipe_weight_g: number | null;
  }>(
    `SELECT f.id, v.nutrient_code AS code, v.amount_per_100 AS amount,
            ${recipeWeightColumn('f.id')} AS recipe_weight_g
     FROM food AS f LEFT JOIN nutrient_value AS v ON v.food_id = f.id
     WHERE f.id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(foodIds),
  );
  const values: Record<string, Record<string, number>> = {};
  const recipeWeights: Record<string, number> = {};
  for (const row of rows) {
    const per100 = (values[row.id] ??= {});
    if (row.code !== null && row.amount !== null) per100[row.code] = row.amount;
    if (row.recipe_weight_g !== null) recipeWeights[row.id] = row.recipe_weight_g;
  }
  return {
    values,
    missing: [...new Set(foodIds)].filter((id) => values[id] === undefined),
    recipeWeights,
  };
}

export async function duplicateRecipe(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<string | null> {
  const detail = await recipeDetail(db, userId, id);
  if (detail === null) return null;
  return createRecipe(
    db,
    userId,
    {
      name: `${detail.name} (copia)`,
      yield: detail.yield,
      items: detail.items.map(({ foodId, gramsRaw, pieces }) => ({ foodId, gramsRaw, pieces })),
    },
    now,
  );
}

/** Cancellazione logica, preferito compreso: il diario resta com'era, con i suoi valori. */
export async function deleteRecipe(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  await db.withTransactionAsync(async (txn) => {
    const { changes } = await txn.runAsync(
      `UPDATE food SET deleted_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND source = 'recipe' AND deleted_at IS NULL`,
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

export async function recipeDetail(
  db: SqlDatabase,
  userId: string,
  id: string,
): Promise<RecipeDetail | null> {
  const recipe = await db.getFirstAsync<RecipeRow & { name: string }>(
    `SELECT f.name, r.yield_mode, r.portions, r.cooked_weight_g
     FROM recipe AS r JOIN food AS f ON f.id = r.food_id
     WHERE r.food_id = ? AND r.user_id = ? AND f.deleted_at IS NULL`,
    id,
    userId,
  );
  if (recipe === null) return null;
  // Gli ingredienti eliminati restano nella scheda, con il loro nome.
  const rows = await db.getAllAsync<{
    id: string;
    food_id: string;
    food_name: string;
    food_state: FoodState;
    food_base_unit: BaseUnit;
    grams_raw: number;
    pieces: number | null;
    piece_name: string | null;
    missing: number;
  }>(
    `SELECT i.id, i.ingredient_food_id AS food_id,
            coalesce(f.name, 'Alimento non disponibile') AS food_name,
            coalesce(f.state, 'not_applicable') AS food_state,
            coalesce(f.base_unit, 'g') AS food_base_unit, i.grams_raw, i.pieces, i.piece_name,
            f.id IS NULL AS missing
     FROM recipe_item AS i LEFT JOIN food AS f ON f.id = i.ingredient_food_id
     WHERE i.recipe_id = ? AND i.user_id = ? AND i.deleted_at IS NULL
     ORDER BY i.position`,
    id,
    userId,
  );
  const recipeYield = yieldOf(recipe);
  const { totalWeightG, servingG } = recipeValues(
    rows.map((row) => ({ grams: row.grams_raw, per100: {} })),
    recipeYield,
  );
  return {
    id,
    name: recipe.name,
    yield: recipeYield,
    items: rows.map((row) => ({
      id: row.id,
      foodId: row.food_id,
      foodName: row.food_name,
      foodState: row.food_state,
      foodBaseUnit: row.food_base_unit,
      gramsRaw: row.grams_raw,
      pieces: piecesOf(row.pieces, row.piece_name),
    })),
    totalWeightG,
    servingG,
    missingIngredients: [
      ...new Set(rows.filter((row) => row.missing === 1).map((row) => row.food_id)),
    ],
  };
}

/** Le ricette dell'utente per la Dispensa, in ordine alfabetico. */
export async function recipes(db: SqlDatabase, userId: string): Promise<RecipeListItem[]> {
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    kcal: number | null;
    yield_mode: 'portions' | 'weight';
    portions: number | null;
    cooked_weight_g: number | null;
    total_weight_g: number | null;
  }>(
    `SELECT f.id, f.name, r.yield_mode, r.portions, r.cooked_weight_g,
            (SELECT amount_per_100 FROM nutrient_value
             WHERE food_id = f.id AND nutrient_code = 'energy_kcal') AS kcal,
            ${recipeWeightColumn('f.id')} AS total_weight_g
     FROM food AS f JOIN recipe AS r ON r.food_id = f.id
     WHERE f.user_id = ? AND f.deleted_at IS NULL
     ORDER BY f.name COLLATE NOCASE`,
    userId,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kcalPer100: row.kcal,
    totalWeightG: row.total_weight_g ?? 0,
    yield: yieldOf(row),
  }));
}
