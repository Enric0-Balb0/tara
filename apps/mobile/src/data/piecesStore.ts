/**
 * Peso di un pezzo ricordato per alimento (RF-41). Di un alimento personale è la sua porzione
 * (`serving_g`, `serving_name`); un generico del catalogo non si modifica, quindi sta nelle
 * impostazioni (`user_setting`, chiave `piece:<food_id>`, JSON `{"g":60,"name":"uovo"}`): si
 * sincronizza come le altre. Di una ricetta a porzioni lo dà la resa.
 */

import {
  type Amount,
  parsePieceWeight,
  type PieceRule,
  piecesOf,
  type PieceWeight,
} from '@/domain/pieces';

import { recipeWeightColumn } from './recipesStore';
import type { SqlDatabase } from './database/sql';

const keyOf = (foodId: string) => `piece:${foodId}`;

interface RuleRow {
  id: string;
  serving_g: number | null;
  serving_name: string | null;
  yield_mode: 'portions' | 'weight' | null;
  portions: number | null;
  total_g: number | null;
  setting: string | null;
}

function ruleOf(row: RuleRow): PieceRule {
  if (row.yield_mode !== null) {
    const { portions, total_g: total } = row;
    return row.yield_mode === 'portions' && portions !== null && total !== null && total > 0
      ? { kind: 'fixed', weight: { grams: total / portions, name: 'porzione' } }
      : { kind: 'none', weight: null };
  }
  return {
    kind: 'free',
    weight:
      row.serving_g !== null
        ? { grams: row.serving_g, name: row.serving_name }
        : parsePieceWeight(row.setting),
  };
}

/** Come si conta a pezzi ognuno di questi alimenti, per id; anche di uno che non c'è più. */
export async function pieceRules(
  db: SqlDatabase,
  userId: string,
  foodIds: readonly string[],
): Promise<Record<string, PieceRule>> {
  if (foodIds.length === 0) return {};
  const rows = await db.getAllAsync<RuleRow>(
    `SELECT w.id, f.serving_g, f.serving_name, r.yield_mode, r.portions,
            ${recipeWeightColumn('f.id')} AS total_g,
            (SELECT value FROM user_setting
             WHERE user_id = ? AND key = 'piece:' || w.id) AS setting
     FROM (SELECT DISTINCT value AS id FROM json_each(?)) AS w
       LEFT JOIN food AS f ON f.id = w.id AND (f.user_id IS NULL OR f.user_id = ?)
       LEFT JOIN recipe AS r ON r.food_id = f.id`,
    userId,
    JSON.stringify(foodIds),
    userId,
  );
  return Object.fromEntries(rows.map((row) => [row.id, ruleOf(row)]));
}

/**
 * Ricorda quanto pesa un pezzo. Vale da adesso in poi: le voci già registrate tengono grammi e
 * pezzi com'erano. Una ricetta o un alimento eliminato non cambiano, e riscrivere lo stesso peso
 * non scrive niente, così non parte nessun invio.
 */
export async function savePieceWeight(
  db: SqlDatabase,
  userId: string,
  foodId: string,
  weight: PieceWeight,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  const { changes } = await db.runAsync(
    `UPDATE food SET serving_g = ?, serving_name = ?, updated_at = ?
     WHERE id = ? AND user_id = ? AND source IS NOT 'recipe' AND deleted_at IS NULL
       AND (serving_g IS NOT ? OR serving_name IS NOT ?)`,
    weight.grams,
    weight.name,
    at,
    foodId,
    userId,
    weight.grams,
    weight.name,
  );
  if (changes > 0) return;
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at)
     SELECT ?, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM food WHERE id = ? AND user_id IS NOT NULL)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE value IS NOT excluded.value`,
    userId,
    keyOf(foodId),
    JSON.stringify({ g: weight.grams, name: weight.name }),
    at,
    foodId,
  );
}

/**
 * L'ultima quantità scritta per un alimento, in qualunque pasto o nel piano: dice in quale
 * unità aprire il foglio. Gli ingredienti contano solo in mancanza d'altro, perché salvare una
 * ricetta li riscrive tutti, anche quelli non toccati.
 */
export async function lastUse(
  db: SqlDatabase,
  userId: string,
  foodId: string,
): Promise<Amount | null> {
  const uses = (table: string, food: string, quantity: string, fallback: 0 | 1) =>
    `SELECT t.${quantity} AS quantity, t.pieces, t.piece_name, t.updated_at, t.id,
            ${fallback} AS fallback
     FROM ${table} AS t JOIN input ON t.user_id = input.user_id AND t.${food} = input.food_id
     WHERE t.deleted_at IS NULL`;
  const row = await db.getFirstAsync<{
    quantity: number;
    pieces: number | null;
    piece_name: string | null;
  }>(
    `WITH input(user_id, food_id) AS (VALUES (?, ?))
     SELECT quantity, pieces, piece_name FROM (
       ${uses('diary_entry', 'food_id', 'quantity', 0)}
       UNION ALL ${uses('plan_item', 'food_id', 'quantity', 0)}
       UNION ALL ${uses('saved_meal_item', 'food_id', 'quantity', 0)}
       UNION ALL ${uses('recipe_item', 'ingredient_food_id', 'grams_raw', 1)}
     ) ORDER BY fallback, updated_at DESC, id DESC LIMIT 1`,
    userId,
    foodId,
  );
  return row && { quantity: row.quantity, pieces: piecesOf(row.pieces, row.piece_name) };
}
