/**
 * La categoria che Open Food Facts dà a un prodotto (RF-05), letta dal server insieme alla scheda.
 * Sta nelle impostazioni (`user_setting`, chiave `product_group:<food_id>`), quindi si sincronizza,
 * si esporta e si cancella con gli altri dati; mai insieme al codice a barre, che resta sul
 * telefono. La chiave è diversa da quella della scelta a mano (`food_group:<food_id>`,
 * `pantryStore`), che vince sempre: da qui non si può sovrascrivere.
 *
 * Il valore è JSON: `"sweets"`, `null` se la risposta c'è stata ma senza categoria, `false` se il
 * codice a barre è cambiato e va chiesta di nuovo. Senza riga non si è mai chiesto.
 */

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';
import type { FoodGroup } from '@/domain/foodGroup';

import { latestConsent } from './account/consentStore';
import type { SqlDatabase } from './database/sql';
import type { LookupResult } from './productLookup';

export const PRODUCT_GROUP_PREFIX = 'product_group:';
const keyOf = (foodId: string) => `${PRODUCT_GROUP_PREFIX}${foodId}`;

/** Quanti alimenti al massimo in un giro, uno alla volta, e quanto si aspetta tra due. */
export const REFRESH_LIMIT = 40;
const PAUSE_MS = 1_000;
/** Un giro al giorno: chi non ha avuto risposta aspetta il prossimo. */
const EVERY_MS = 24 * 3_600_000;

/**
 * Salva la categoria del prodotto. Solo se l'alimento c'è ancora e ha ancora quel codice: una
 * risposta può arrivare dopo una pulizia o una modifica.
 */
export async function saveProductGroup(
  db: SqlDatabase,
  userId: string,
  food: { id: string; barcode: string },
  group: FoodGroup | null,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at)
     SELECT ?, ?, ?, ?
     WHERE EXISTS (
       SELECT 1 FROM food WHERE id = ? AND user_id = ? AND barcode = ? AND deleted_at IS NULL)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE value IS NOT excluded.value`,
    userId,
    keyOf(food.id),
    JSON.stringify(group),
    now.toISOString(),
    food.id,
    userId,
    food.barcode,
  );
}

/** Prima di cambiare il codice a barre di un alimento: la categoria era dell'altro prodotto. */
export async function forgetProductGroup(
  db: SqlDatabase,
  userId: string,
  foodId: string,
  nextBarcode: string | null,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `UPDATE user_setting SET value = 'false', updated_at = ?
     WHERE user_id = ? AND key = ? AND value IS NOT 'false'
       AND EXISTS (SELECT 1 FROM food WHERE id = ? AND user_id = ? AND barcode IS NOT ?)`,
    now.toISOString(),
    userId,
    keyOf(foodId),
    foodId,
    userId,
    nextBarcode,
  );
}

export interface RefreshDeps {
  find: (barcode: string, signal: AbortSignal) => Promise<LookupResult>;
  now: () => Date;
  signal: AbortSignal;
  pauseMs?: number;
}

/** Vero se tocca a questo giro, e da adesso non più per un giorno. Una domanda sola al database. */
async function claimRound(db: SqlDatabase, userId: string, now: Date): Promise<boolean> {
  const { changes } = await db.runAsync(
    `INSERT INTO sync_state (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value
       WHERE value <= ? OR value > excluded.value`,
    `product_groups_at:${userId}`,
    now.toISOString(),
    new Date(now.getTime() - EVERY_MS).toISOString(),
  );
  return changes > 0;
}

/**
 * Chiede la categoria degli alimenti con un codice a barre inseriti prima che esistesse. Cambia
 * solo quella, mai nome, marca o valori. Va chiamata dopo una sincronizzazione riuscita, quando il
 * server è sveglio; al primo segno che non risponde si ferma, senza dire niente.
 */
export async function refreshProductGroups(
  db: SqlDatabase,
  userId: string,
  { find, now, signal, pauseMs = PAUSE_MS }: RefreshDeps,
): Promise<void> {
  if (signal.aborted || needsConsent(latestConsent(db, userId), CURRENT_POLICY_VERSION)) return;
  const foods = await db.getAllAsync<{ id: string; barcode: string }>(
    `SELECT f.id, f.barcode FROM food AS f
       LEFT JOIN user_setting AS s ON s.user_id = f.user_id AND s.key = '${PRODUCT_GROUP_PREFIX}' || f.id
     WHERE f.user_id = ? AND f.barcode IS NOT NULL AND f.deleted_at IS NULL
       AND (s.value IS NULL OR s.value = 'false')
       AND NOT EXISTS (
         SELECT 1 FROM user_setting WHERE user_id = f.user_id AND key = 'food_group:' || f.id)
     ORDER BY f.updated_at DESC, f.id LIMIT ?`,
    userId,
    REFRESH_LIMIT,
  );
  if (foods.length === 0 || !(await claimRound(db, userId, now()))) return;
  for (const [index, food] of foods.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    if (signal.aborted) return;
    const result = await find(food.barcode, signal);
    if (signal.aborted) return;
    if (result.kind === 'not_found') await saveProductGroup(db, userId, food, null, now());
    else if (result.kind !== 'found' || result.product.group === undefined) return;
    else await saveProductGroup(db, userId, food, result.product.group, now());
  }
}
