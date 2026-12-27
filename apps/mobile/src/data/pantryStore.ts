/**
 * Gli alimenti della Dispensa: quelli inseriti dall'utente (RF-18) e quelli del catalogo che ha
 * aggiunto, cioè i preferiti (RF-44), ognuno con la sua categoria (RF-05). La categoria si ricava
 * dal nome; se l'utente ne sceglie un'altra sta nelle impostazioni (`user_setting`, chiave
 * `food_group:<food_id>`, JSON `"eggs"`), quindi si sincronizza e vale anche per il catalogo.
 */

import type { BaseUnit, FoodState } from '@/domain/food';
import { type FoodGroup, guessFoodGroup, isFoodGroup } from '@/domain/foodGroup';

import type { SqlDatabase } from './database/sql';

export interface PantryFood {
  id: string;
  name: string;
  brand: string | null;
  state: FoodState;
  /** Distingue due varianti cotte dello stesso alimento ("al vapore", "al forno"). */
  cooking: string | null;
  baseUnit: BaseUnit;
  /** null se manca il valore, o se il catalogo non è ancora sul telefono. */
  kcal: number | null;
  group: FoodGroup;
}

const PREFIX = 'food_group:';
const keyOf = (foodId: string) => `${PREFIX}${foodId}`;

/** La scelta salvata, o la categoria che il nome suggerisce se non c'è o non si legge. */
function groupOf(name: string, setting: string | null): FoodGroup {
  if (setting !== null) {
    try {
      const chosen: unknown = JSON.parse(setting);
      if (isFoodGroup(chosen)) return chosen;
    } catch {
      // Un valore che non è JSON vale come nessuna scelta.
    }
  }
  return guessFoodGroup(name);
}

/** In ordine alfabetico; le ricette hanno il loro elenco. */
export async function pantryFoods(db: SqlDatabase, userId: string): Promise<PantryFood[]> {
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    brand: string | null;
    state: FoodState;
    cooking: string | null;
    base_unit: BaseUnit;
    kcal: number | null;
    setting: string | null;
  }>(
    `WITH mine AS (
       SELECT id, name, brand, state, cooking, base_unit FROM food
       WHERE user_id = ? AND deleted_at IS NULL AND source IS NOT 'recipe'
       UNION ALL
       -- Il preferito ha nome e stato suoi: si mostra anche se il catalogo non è ancora sceso.
       SELECT v.food_id, coalesce(f.name, v.food_name), f.brand, coalesce(f.state, v.food_state),
              f.cooking, coalesce(f.base_unit, 'g')
       FROM favorite_food AS v LEFT JOIN food AS f ON f.id = v.food_id
       WHERE v.user_id = ? AND v.deleted_at IS NULL AND f.user_id IS NULL AND f.deleted_at IS NULL
     )
     SELECT mine.*,
            (SELECT amount_per_100 FROM nutrient_value
             WHERE food_id = mine.id AND nutrient_code = 'energy_kcal') AS kcal,
            (SELECT value FROM user_setting
             WHERE user_id = ? AND key = '${PREFIX}' || mine.id) AS setting
     FROM mine ORDER BY name COLLATE NOCASE, brand COLLATE NOCASE, cooking, id`,
    userId,
    userId,
    userId,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    brand: row.brand,
    state: row.state,
    cooking: row.cooking,
    baseUnit: row.base_unit,
    kcal: row.kcal,
    group: groupOf(row.name, row.setting),
  }));
}

export async function foodGroup(
  db: SqlDatabase,
  userId: string,
  food: { id: string; name: string },
): Promise<FoodGroup> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM user_setting WHERE user_id = ? AND key = ?',
    userId,
    keyOf(food.id),
  );
  return groupOf(food.name, row?.value ?? null);
}

/** La categoria scelta a mano; riscrivere la stessa non scrive niente, così non parte un invio. */
export async function setFoodGroup(
  db: SqlDatabase,
  userId: string,
  foodId: string,
  group: FoodGroup,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE value IS NOT excluded.value`,
    userId,
    keyOf(foodId),
    JSON.stringify(group),
    now.toISOString(),
  );
}
