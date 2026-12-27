/**
 * Velocità di registrazione (RF-44): alimenti recenti, preferiti e copia di voci da un altro
 * giorno. Copiare conta più che digitare: chi mangia sempre le stesse cose registra in un tocco.
 */

import type { BaseUnit, FoodState } from '@/domain/food';
import { newId } from '@/domain/ids';
import { type Amount, piecesOf } from '@/domain/pieces';

import type { SqlDatabase } from './database/sql';

export interface QuickFood {
  foodId: string;
  foodName: string;
  foodState: FoodState;
}

export interface RecentFood extends QuickFood {
  /** L'ultima quantità registrata, in qualunque pasto. */
  last: Amount;
  unit: BaseUnit;
  isRecipe: boolean;
}

/** Gli ultimi alimenti registrati, uno per alimento, con l'ultima quantità usata. */
export async function recentFoods(
  db: SqlDatabase,
  userId: string,
  limit: number,
): Promise<RecentFood[]> {
  // Per ogni alimento la voce più recente; poi gli alimenti dal più recente.
  const rows = await db.getAllAsync<
    QuickFood & {
      quantity: number;
      pieces: number | null;
      piece_name: string | null;
      unit: BaseUnit;
      is_recipe: number;
    }
  >(
    `SELECT e.food_id AS foodId, e.food_name AS foodName, e.food_state AS foodState,
            e.quantity, e.pieces, e.piece_name, e.unit,
            EXISTS (SELECT 1 FROM food AS f WHERE f.id = e.food_id AND f.source = 'recipe') AS is_recipe
     FROM diary_entry AS e
       JOIN meal_slot AS s ON s.id = e.meal_slot_id AND s.user_id = e.user_id AND s.deleted_at IS NULL
     WHERE e.user_id = ? AND e.deleted_at IS NULL
       -- Un alimento personale eliminato non si propone più (il diario lo tiene com'era).
       AND NOT EXISTS (SELECT 1 FROM food AS f WHERE f.id = e.food_id AND f.deleted_at IS NOT NULL)
       AND e.id = (
         SELECT latest.id FROM diary_entry AS latest
         WHERE latest.user_id = e.user_id AND latest.food_id = e.food_id
           AND latest.deleted_at IS NULL
         ORDER BY latest.created_at DESC, latest.id DESC LIMIT 1
       )
     ORDER BY e.created_at DESC, e.id DESC
     LIMIT ?`,
    userId,
    limit,
  );
  return rows.map(({ quantity, pieces, piece_name: name, is_recipe: recipe, ...food }) => ({
    ...food,
    isRecipe: recipe === 1,
    last: { quantity, pieces: piecesOf(pieces, name) },
  }));
}

export async function isFavorite(
  db: SqlDatabase,
  userId: string,
  foodId: string,
): Promise<boolean> {
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM favorite_food WHERE user_id = ? AND food_id = ? AND deleted_at IS NULL',
    userId,
    foodId,
  );
  return row !== null;
}

export async function setFavorite(
  db: SqlDatabase,
  userId: string,
  food: { id: string; name: string; state: FoodState },
  favorite: boolean,
  now: Date,
): Promise<void> {
  const stamp = now.toISOString();
  if (!favorite) {
    await db.runAsync(
      `UPDATE favorite_food SET deleted_at = ?, updated_at = ?
       WHERE user_id = ? AND food_id = ? AND deleted_at IS NULL`,
      stamp,
      stamp,
      userId,
      food.id,
    );
    return;
  }
  // Una sola istruzione: due tocchi non creano due preferiti.
  await db.runAsync(
    `INSERT INTO favorite_food (id, user_id, food_id, food_name, food_state, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM favorite_food WHERE user_id = ? AND food_id = ? AND deleted_at IS NULL
     )`,
    newId(now.getTime()),
    userId,
    food.id,
    food.name,
    food.state,
    stamp,
    stamp,
    userId,
    food.id,
  );
}

/** I preferiti in ordine alfabetico, come si cercano a occhio. */
export async function favorites(db: SqlDatabase, userId: string): Promise<QuickFood[]> {
  return db.getAllAsync<QuickFood>(
    `SELECT food_id AS foodId, food_name AS foodName, food_state AS foodState
     FROM favorite_food WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY food_name COLLATE NOCASE, food_id`,
    userId,
  );
}

/** Che cosa copiare: un giorno, un suo pasto, o le voci scelte. */
type CopySource =
  | { fromDate: string; mealSlotId?: string; ids?: undefined }
  | { ids: readonly string[] };

/**
 * Copia delle voci in un altro giorno, come voci nuove nello stesso pasto con gli stessi pesi,
 * pezzi e valori. Le copie non confermano il piano: sono registrate a mano. Con `ids` copia tutte
 * quelle voci o nessuna, se una non c'è più; con `toMealSlotId` vanno tutte in quel pasto. Conta
 * che sia attivo il pasto di arrivo. Restituisce gli id creati, nell'ordine: servono ad annullare
 * la copia (`entryUndo.ts`).
 */
export async function copyEntries(
  db: SqlDatabase,
  input: { userId: string; toDate: string; toMealSlotId?: string; now: Date } & CopySource,
): Promise<string[]> {
  const toSlot = input.toMealSlotId ?? null;
  const [where, params] = input.ids
    ? ['e.id IN (SELECT value FROM json_each(?))', [JSON.stringify(input.ids)]]
    : [
        'e.date = ? AND (? IS NULL OR e.meal_slot_id = ?)',
        [input.fromDate, input.mealSlotId ?? null, input.mealSlotId ?? null],
      ];
  const source = await db.getAllAsync<{ id: string }>(
    `SELECT e.id FROM diary_entry AS e
       JOIN meal_slot AS s ON s.id = coalesce(?, e.meal_slot_id) AND s.user_id = e.user_id
         AND s.deleted_at IS NULL AND s.archived_at IS NULL
     WHERE e.user_id = ? AND e.deleted_at IS NULL AND ${where}
     ORDER BY s.position, e.created_at, e.id`,
    toSlot,
    input.userId,
    ...params,
  );
  if (source.length === 0 || (input.ids && source.length < input.ids.length)) return [];
  // Una sola istruzione, atomica: una copia riesce tutta o per niente, così "Riprova" dopo un
  // errore non duplica le voci già copiate. Un millisecondo in più per voce tiene l'ordine.
  const rows = source.map(({ id }, index) => ({
    id: newId(input.now.getTime() + index),
    source: id,
    stamp: new Date(input.now.getTime() + index).toISOString(),
  }));
  await db.runAsync(
    `INSERT INTO diary_entry (id, user_id, date, meal_slot_id, food_id, food_name, food_state,
       quantity, pieces, piece_name, unit, nutrients_snapshot, plan_item_id, created_at,
       updated_at)
     SELECT v.column1, e.user_id, ?, coalesce(?, e.meal_slot_id), e.food_id, e.food_name, e.food_state,
            e.quantity, e.pieces, e.piece_name, e.unit, e.nutrients_snapshot, NULL, v.column3, v.column3
     FROM (VALUES ${rows.map(() => '(?, ?, ?)').join(', ')}) AS v
       JOIN diary_entry AS e ON e.id = v.column2`,
    input.toDate,
    toSlot,
    ...rows.flatMap((row) => [row.id, row.source, row.stamp]),
  );
  return rows.map((row) => row.id);
}
