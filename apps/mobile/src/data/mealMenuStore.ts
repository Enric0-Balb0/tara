/**
 * Che cosa propone "Aggiungi" in ogni pasto di Oggi (RF-44): le voci dei giorni prima in una
 * lettura sola, poi i dettagli dei pochi alimenti scelti. Si legge insieme alla giornata, non al
 * tocco: così si sa già se il menù c'è. Che cosa scegliere lo decide `src/domain/mealMenu.ts`.
 */

import { addDays } from '@/domain/diary';
import {
  habitualFoods,
  HISTORY_DAYS,
  type HistoryEntry,
  type PastDay,
  pastDays,
} from '@/domain/mealMenu';
import { type PieceRule, piecesOf, reusableAmount } from '@/domain/pieces';

import { pieceRules } from './piecesStore';
import { ingredientValues } from './recipesStore';
import type { SqlDatabase } from './database/sql';
import { dayTypesFor } from './targetsStore';

export interface SlotEntry extends HistoryEntry {
  mealSlotId: string;
}

/** Un alimento abituale, pronto da registrare di nuovo o da aprire nel foglio della quantità. */
export interface Habit extends Omit<HistoryEntry, 'kcal' | 'available'> {
  /** I valori per 100 di adesso: è con questi che si registra. */
  per100: Readonly<Record<string, number>>;
  piece: PieceRule | undefined;
  /** Il peso intero, solo di una ricetta. */
  recipeWeightG: number | undefined;
}

export interface MealMenu {
  habits: Habit[];
  days: (PastDay & { typeId: string | undefined })[];
}

/** Le voci dei pasti attivi nei 14 giorni prima di `date`, dalla più vecchia. */
export async function mealHistory(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<SlotEntry[]> {
  const rows = await db.getAllAsync<
    Omit<SlotEntry, 'pieces' | 'available'> & {
      pieces: number | null;
      piece_name: string | null;
      available: number;
    }
  >(
    `SELECT e.id, e.date, e.meal_slot_id AS mealSlotId, e.food_id AS foodId,
            e.food_name AS foodName, e.food_state AS foodState, e.quantity, e.pieces,
            e.piece_name, e.unit,
            json_extract(e.nutrients_snapshot, '$.energy_kcal.amount') * e.quantity / 100 AS kcal,
            f.id IS NOT NULL AS available
     FROM diary_entry AS e
       JOIN meal_slot AS s ON s.id = e.meal_slot_id AND s.user_id = e.user_id
         AND s.deleted_at IS NULL AND s.archived_at IS NULL
       LEFT JOIN food AS f ON f.id = e.food_id AND f.deleted_at IS NULL
         AND (f.user_id IS NULL OR f.user_id = e.user_id)
     WHERE e.user_id = ? AND e.date >= ? AND e.date < ? AND e.deleted_at IS NULL
     ORDER BY e.date, e.created_at, e.id`,
    userId,
    addDays(date, -HISTORY_DAYS),
    date,
  );
  return rows.map(({ pieces, piece_name: name, available, ...entry }) => ({
    ...entry,
    pieces: piecesOf(pieces, name),
    available: available === 1,
  }));
}

/** Il menù di ogni pasto, per id; un pasto senza niente da proporre manca. */
export async function mealMenus(
  db: SqlDatabase,
  input: {
    userId: string;
    date: string;
    history: readonly SlotEntry[];
    /** Le voci registrate e quelle ancora previste quel giorno. */
    entries: readonly { mealSlotId: string; foodId: string }[];
    pending: readonly { mealSlotId: string; foodId: string }[];
    /** Il tipo di quel giorno; `withTypes`: ce n'è più di uno, quindi contano. */
    typeId: string | undefined;
    withTypes: boolean;
  },
): Promise<Record<string, MealMenu>> {
  const { userId, date, history, entries, pending, typeId, withTypes } = input;
  if (history.length === 0) return {};
  const types = withTypes
    ? await dayTypesFor(db, userId, [...new Set(history.map((entry) => entry.date))])
    : {};
  const meals = [...new Set(history.map((entry) => entry.mealSlotId))].map((slotId) => {
    const own = history.filter((entry) => entry.mealSlotId === slotId);
    const foodsIn = (list: typeof entries) =>
      list.filter((entry) => entry.mealSlotId === slotId).map((entry) => entry.foodId);
    const logged = foodsIn(entries);
    const planned = foodsIn(pending);
    return {
      slotId,
      foods: habitualFoods(own, new Set([...logged, ...planned])),
      // Con voci previste il pasto si registrerebbe due volte.
      days:
        planned.length > 0
          ? []
          : pastDays(own, { date, taken: new Set(logged), types, type: typeId }),
    };
  });
  const ids = [...new Set(meals.flatMap(({ foods }) => foods.map((food) => food.foodId)))];
  const [rules, { values, recipeWeights }] = await Promise.all([
    pieceRules(db, userId, ids),
    ingredientValues(db, ids),
  ]);

  const habit = ({ kcal, available, ...food }: HistoryEntry): Habit => {
    const piece = rules[food.foodId];
    return {
      ...food,
      ...reusableAmount(food, piece?.weight ?? null),
      per100: values[food.foodId] ?? {},
      piece,
      recipeWeightG: recipeWeights[food.foodId],
    };
  };
  return Object.fromEntries(
    meals
      .filter(({ foods, days }) => foods.length > 0 || days.length > 0)
      .map(({ slotId, foods, days }) => [
        slotId,
        {
          habits: foods.map(habit),
          days: days.map((day) => ({ ...day, typeId: types[day.date] })),
        },
      ]),
  );
}
