/**
 * La categoria che Open Food Facts dà a un prodotto (RF-05), letta dal server insieme alla scheda
 * quando si cerca il suo codice a barre. Sta nelle impostazioni (`user_setting`, chiave
 * `product_group:<food_id>`), quindi si sincronizza, si esporta e si cancella con gli altri dati;
 * mai insieme al codice a barre, che resta sul telefono. La chiave è diversa da quella della scelta
 * a mano (`food_group:<food_id>`, `pantryStore`), che vince sempre: da qui non si può sovrascrivere.
 *
 * Il valore è JSON: `"sweets"`, o `null` se il codice a barre è cambiato e la categoria non vale più.
 */

import type { FoodGroup } from '@/domain/foodGroup';

import type { SqlDatabase } from './database/sql';

export const PRODUCT_GROUP_PREFIX = 'product_group:';
const keyOf = (foodId: string) => `${PRODUCT_GROUP_PREFIX}${foodId}`;

/** Salva la categoria del prodotto; una risposta senza categoria lascia quella già nota. */
export async function saveProductGroup(
  db: SqlDatabase,
  userId: string,
  foodId: string,
  group: FoodGroup | null,
  now: Date,
): Promise<void> {
  if (group === null) return;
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

/**
 * Prima di cambiare o togliere il codice a barre di un alimento: la categoria era dell'altro
 * prodotto. Se qui il codice non c'era ancora non cambia niente: il codice non si sincronizza, e la
 * categoria può venire dal telefono che lo ha. La riga resta, con `null`, perché le impostazioni non
 * si eliminano e la modifica deve sincronizzarsi.
 */
export async function forgetProductGroup(
  db: SqlDatabase,
  userId: string,
  foodId: string,
  nextBarcode: string | null,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `UPDATE user_setting SET value = 'null', updated_at = ?
     WHERE user_id = ? AND key = ? AND value IS NOT 'null'
       AND EXISTS (SELECT 1 FROM food
                   WHERE id = ? AND user_id = ? AND barcode IS NOT NULL AND barcode IS NOT ?)`,
    now.toISOString(),
    userId,
    keyOf(foodId),
    foodId,
    userId,
    nextBarcode,
  );
}
