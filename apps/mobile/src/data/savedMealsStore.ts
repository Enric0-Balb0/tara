/**
 * Pasti salvati (RF-30, RF-31, RF-32, RF-33): un elenco con nome di alimenti e ricette, ognuno
 * con la sua quantità, da registrare nel diario in un tocco. Ogni riga è dell'utente e si
 * cancella solo logicamente. Le voci non tengono i valori nutrizionali: registrando si leggono
 * dall'alimento di adesso (snapshot).
 */

import type { BaseUnit, FoodState } from '@/domain/food';
import { newId } from '@/domain/ids';
import type { SavedMealContent } from '@/domain/pantry';
import { type Amount, type Pieces, piecesOf } from '@/domain/pieces';

import { getFood } from './catalogStore';
import { addEntry, entriesForDay } from './diaryStore';
import type { SqlDatabase } from './database/sql';

export interface SavedMealSummary extends SavedMealContent {
  id: string;
  name: string;
  /** Di tutto il pasto; null se manca il valore di una voce, che non vale zero (principio 2). */
  kcal: number | null;
}

export interface SavedMealItemInput {
  foodId: string;
  foodName: string;
  foodState: FoodState;
  quantity: number;
  /** Come si è inserita la quantità (RF-41); assente o null se in grammi. */
  pieces?: Pieces | null;
  unit: BaseUnit;
}

export interface SavedMealItem extends SavedMealItemInput {
  id: string;
  pieces: Pieces | null;
  position: number;
  /** La voce è una ricetta e non un singolo alimento. */
  isRecipe: boolean;
}

/** Il pasto salvato dalle voci non eliminate di un pasto del diario; null se non ce ne sono. */
export async function saveMealFromDiary(
  db: SqlDatabase,
  input: { userId: string; name: string; date: string; mealSlotId: string; now: Date },
): Promise<string | null> {
  const entries = (await entriesForDay(db, input.userId, input.date)).filter(
    (entry) => entry.mealSlotId === input.mealSlotId,
  );
  if (entries.length === 0) return null;
  return createSavedMeal(
    db,
    input.userId,
    input.name,
    entries.map((entry) => ({
      foodId: entry.foodId,
      foodName: entry.foodName,
      foodState: entry.foodState,
      quantity: entry.quantity,
      pieces: entry.pieces,
      unit: entry.unit,
    })),
    input.now,
  );
}

export async function createSavedMeal(
  db: SqlDatabase,
  userId: string,
  name: string,
  items: readonly SavedMealItemInput[],
  now: Date,
): Promise<string> {
  const id = newId(now.getTime());
  await db.withTransactionAsync(async (txn) => {
    await insertMeal(txn, userId, id, name, now);
    for (const [position, item] of items.entries()) {
      await insertItem(txn, userId, id, item, position, now);
    }
  });
  return id;
}

async function insertMeal(
  db: SqlDatabase,
  userId: string,
  id: string,
  name: string,
  now: Date,
): Promise<void> {
  const stamp = now.toISOString();
  await db.runAsync(
    `INSERT INTO saved_meal (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
    id,
    userId,
    name.trim(),
    stamp,
    stamp,
  );
}

async function insertItem(
  db: SqlDatabase,
  userId: string,
  savedMealId: string,
  item: SavedMealItemInput,
  position: number,
  now: Date,
): Promise<void> {
  const stamp = now.toISOString();
  await db.runAsync(
    `INSERT INTO saved_meal_item (id, user_id, saved_meal_id, food_id, food_name, food_state,
       quantity, pieces, piece_name, unit, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(now.getTime() + position),
    userId,
    savedMealId,
    item.foodId,
    item.foodName,
    item.foodState,
    item.quantity,
    item.pieces?.count ?? null,
    item.pieces?.name ?? null,
    item.unit,
    position,
    stamp,
    stamp,
  );
}

/**
 * Aggiunge una voce in fondo a un pasto salvato (RF-33). Un pasto creato da zero nasce qui, con
 * la sua prima voce e il nome `newName`: finché è vuoto non è nel database, quindi tornando
 * indietro non resta niente. `newName` non rinomina un pasto che c'è già. Tutto o niente; lancia
 * un errore se il pasto è eliminato, di un altro utente, o non c'è e manca il nome.
 */
export async function addToSavedMeal(
  db: SqlDatabase,
  input: {
    userId: string;
    savedMealId: string;
    newName?: string;
    item: SavedMealItemInput;
    now: Date;
  },
): Promise<void> {
  const { userId, savedMealId, newName, item, now } = input;
  await db.withTransactionAsync(async (txn) => {
    const meal = await txn.getFirstAsync<{ user_id: string; deleted_at: string | null }>(
      'SELECT user_id, deleted_at FROM saved_meal WHERE id = ?',
      savedMealId,
    );
    if (meal === null && newName !== undefined) {
      await insertMeal(txn, userId, savedMealId, newName, now);
    } else if (meal === null || meal.user_id !== userId || meal.deleted_at !== null) {
      throw new Error('Pasto salvato non trovato per questo utente');
    }
    const last = await txn.getFirstAsync<{ position: number | null }>(
      'SELECT max(position) AS position FROM saved_meal_item WHERE saved_meal_id = ?',
      savedMealId,
    );
    await insertItem(txn, userId, savedMealId, item, (last?.position ?? -1) + 1, now);
  });
}

/**
 * I pasti salvati in ordine alfabetico, con quanti alimenti e quante ricette hanno e le kcal
 * con i valori di adesso. Un alimento eliminato non si registra, quindi il totale manca.
 */
export async function savedMeals(db: SqlDatabase, userId: string): Promise<SavedMealSummary[]> {
  return db.getAllAsync<SavedMealSummary>(
    `SELECT m.id, m.name, COUNT(i.id) - COUNT(r.food_id) AS foodCount,
            COUNT(r.food_id) AS recipeCount,
            CASE WHEN COUNT(i.id) = COUNT(v.amount_per_100)
              THEN SUM(v.amount_per_100 * i.quantity / 100) END AS kcal
     FROM saved_meal AS m
       LEFT JOIN saved_meal_item AS i ON i.saved_meal_id = m.id AND i.user_id = m.user_id
         AND i.deleted_at IS NULL
       LEFT JOIN recipe AS r ON r.food_id = i.food_id
       LEFT JOIN food AS f ON f.id = i.food_id AND f.deleted_at IS NULL
       LEFT JOIN nutrient_value AS v ON v.food_id = f.id AND v.nutrient_code = 'energy_kcal'
     WHERE m.user_id = ? AND m.deleted_at IS NULL
     GROUP BY m.id
     ORDER BY m.name COLLATE NOCASE, m.id`,
    userId,
  );
}

/** Le voci di un pasto salvato, nell'ordine in cui si registrano. */
export async function savedMealItems(
  db: SqlDatabase,
  userId: string,
  savedMealId: string,
): Promise<SavedMealItem[]> {
  const rows = await db.getAllAsync<
    Omit<SavedMealItem, 'pieces' | 'isRecipe'> & {
      pieces: number | null;
      piece_name: string | null;
      is_recipe: number;
    }
  >(
    `SELECT i.id, i.food_id AS foodId, i.food_name AS foodName, i.food_state AS foodState,
            i.quantity, i.pieces, i.piece_name, i.unit, i.position,
            EXISTS (SELECT 1 FROM recipe AS r WHERE r.food_id = i.food_id) AS is_recipe
     FROM saved_meal_item AS i
       JOIN saved_meal AS m ON m.id = i.saved_meal_id AND m.user_id = i.user_id
         AND m.deleted_at IS NULL
     WHERE i.saved_meal_id = ? AND i.user_id = ? AND i.deleted_at IS NULL
     ORDER BY i.position, i.id`,
    savedMealId,
    userId,
  );
  return rows.map(({ piece_name: name, is_recipe: isRecipe, ...row }) => ({
    ...row,
    pieces: piecesOf(row.pieces, name),
    isRecipe: isRecipe === 1,
  }));
}

export async function renameSavedMeal(
  db: SqlDatabase,
  userId: string,
  id: string,
  name: string,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `UPDATE saved_meal SET name = ?, updated_at = ?
     WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    name.trim(),
    now.toISOString(),
    id,
    userId,
  );
}

/** Elimina il pasto e le sue voci (logicamente). */
export async function deleteSavedMeal(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<void> {
  const stamp = now.toISOString();
  await db.withTransactionAsync(async (txn) => {
    const result = await txn.runAsync(
      `UPDATE saved_meal SET deleted_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      stamp,
      stamp,
      id,
      userId,
    );
    if (result.changes === 0) return;
    await txn.runAsync(
      `UPDATE saved_meal_item SET deleted_at = ?, updated_at = ?
       WHERE saved_meal_id = ? AND user_id = ? AND deleted_at IS NULL`,
      stamp,
      stamp,
      id,
      userId,
    );
  });
}

/** Cambia la quantità; senza `pieces` la voce è in grammi, mai con i pezzi di prima. */
export async function updateSavedMealItem(
  db: SqlDatabase,
  userId: string,
  itemId: string,
  { quantity, pieces = null }: { quantity: number; pieces?: Pieces | null },
  now: Date,
): Promise<void> {
  await db.runAsync(
    `UPDATE saved_meal_item SET quantity = ?, pieces = ?, piece_name = ?, updated_at = ?
     WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    quantity,
    pieces?.count ?? null,
    pieces?.name ?? null,
    now.toISOString(),
    itemId,
    userId,
  );
}

export async function removeSavedMealItem(
  db: SqlDatabase,
  userId: string,
  itemId: string,
  now: Date,
): Promise<void> {
  const stamp = now.toISOString();
  await db.runAsync(
    `UPDATE saved_meal_item SET deleted_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    stamp,
    stamp,
    itemId,
    userId,
  );
}

/**
 * Gli id tra `foodIds` il cui alimento non c'è o è eliminato: gli stessi che `logSavedMeal`
 * salta (`getFood` restituisce null), nell'ordine dato.
 */
export async function unavailableFoodIds(
  db: SqlDatabase,
  foodIds: readonly string[],
): Promise<string[]> {
  if (foodIds.length === 0) return [];
  const present = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM food WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(foodIds),
  );
  const alive = new Set(present.map((row) => row.id));
  return [...new Set(foodIds)].filter((id) => !alive.has(id));
}

/**
 * Registra il pasto nel diario con i valori di adesso di ogni alimento. `amounts` può
 * sostituire la quantità di singole voci (per id) solo per questa registrazione. Le voci il cui
 * alimento non c'è più si saltano. Tutto o niente; un millisecondo in più per voce tiene
 * l'ordine del pasto. Un pasto salvato non dell'utente (o senza voci) registra 0. Lancia un
 * errore, senza scrivere niente, se il pasto del diario non è dell'utente o è eliminato, o se
 * una quantità non è un numero finito > 0 o non è di una voce del pasto salvato.
 * Restituisce quante voci ha registrato (le saltate sono le altre).
 */
export async function logSavedMeal(
  db: SqlDatabase,
  input: {
    userId: string;
    savedMealId: string;
    date: string;
    mealSlotId: string;
    amounts: Record<string, Amount>;
    now: Date;
  },
): Promise<number> {
  const items = await savedMealItems(db, input.userId, input.savedMealId);
  if (items.length === 0) return 0;
  const known = new Set(items.map((item) => item.id));
  for (const [itemId, { quantity }] of Object.entries(input.amounts)) {
    if (!known.has(itemId)) throw new Error(`Voce non nel pasto salvato: ${itemId}`);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error(`Quantità non valida per la voce ${itemId}`);
    }
  }
  let logged = 0;
  await db.withTransactionAsync(async (txn) => {
    const slot = await txn.getFirstAsync<{ id: string }>(
      'SELECT id FROM meal_slot WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND archived_at IS NULL',
      input.mealSlotId,
      input.userId,
    );
    if (slot === null) throw new Error('Pasto non trovato per questo utente');
    for (const item of items) {
      const food = await getFood(txn, item.foodId);
      if (food === null) continue;
      const { quantity, pieces } = input.amounts[item.id] ?? item;
      await addEntry(txn, {
        userId: input.userId,
        date: input.date,
        mealSlotId: input.mealSlotId,
        food,
        quantity,
        pieces,
        now: new Date(input.now.getTime() + logged),
      });
      logged += 1;
    }
  });
  return logged;
}
