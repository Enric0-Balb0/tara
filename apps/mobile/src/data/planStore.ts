/**
 * Piano alimentare per tipo di giornata (RF-130): per ogni tipo e pasto gli alimenti con i
 * grammi. In Oggi le voci del piano non ancora confermate quel giorno sono "previste"; una
 * conferma crea la voce del diario con plan_item_id. Se il piano ha gli alimenti lo decide
 * l'utente (`planFoodsStore`): queste letture non lo guardano, lo fa chi le mostra.
 */

import type { BaseUnit, FoodState } from "@/domain/food";
import { type NutrientSnapshot, snapshotFrom } from "@/domain/diary";
import { newId } from "@/domain/ids";
import { type Amount, type Pieces, piecesOf } from "@/domain/pieces";

import { addEntry, type DiaryEntry, type EntryFood } from "./diaryStore";
import { keepPlanFoods } from "./planFoodsStore";
import type { SqlDatabase } from "./database/sql";
import { stampAbove } from "./sync/syncApply";

export interface PlanItem {
  id: string;
  dayTypeId: string;
  mealSlotId: string;
  foodId: string;
  foodName: string;
  foodState: FoodState;
  quantity: number;
  /** Come si è inserita la quantità (RF-41): "2 uova"; null se in grammi. */
  pieces: Pieces | null;
  unit: BaseUnit;
  snapshot: NutrientSnapshot;
}

interface PlanRow {
  id: string;
  day_type_id: string;
  meal_slot_id: string;
  food_id: string;
  food_name: string;
  food_state: FoodState;
  quantity: number;
  pieces: number | null;
  piece_name: string | null;
  unit: BaseUnit;
  nutrients_snapshot: string;
}

const COLUMNS = `p.id, p.day_type_id, p.meal_slot_id, p.food_id, p.food_name, p.food_state,
  p.quantity, p.pieces, p.piece_name, p.unit, p.nutrients_snapshot`;

function toItem(row: PlanRow): PlanItem {
  return {
    id: row.id,
    dayTypeId: row.day_type_id,
    mealSlotId: row.meal_slot_id,
    foodId: row.food_id,
    foodName: row.food_name,
    foodState: row.food_state,
    quantity: row.quantity,
    pieces: piecesOf(row.pieces, row.piece_name),
    unit: row.unit,
    snapshot: JSON.parse(row.nutrients_snapshot) as NutrientSnapshot,
  };
}

export async function addPlanItem(
  db: SqlDatabase,
  input: {
    userId: string;
    dayTypeId: string;
    mealSlotId: string;
    food: EntryFood;
    quantity: number;
    pieces?: Pieces | null;
    now: Date;
  },
): Promise<PlanItem> {
  // Tipo e pasto devono essere dell'utente: il riferimento da solo non lo garantisce.
  const owned = await db.getFirstAsync<{ n: number }>(
    `SELECT
       (SELECT count(*) FROM day_type WHERE id = ? AND user_id = ? AND deleted_at IS NULL) +
       (SELECT count(*) FROM meal_slot
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND archived_at IS NULL) AS n`,
    input.dayTypeId,
    input.userId,
    input.mealSlotId,
    input.userId,
  );
  if (owned?.n !== 2) throw new Error("Tipo di giornata o pasto non trovato");
  const stamp = input.now.toISOString();
  const row: PlanRow = {
    id: newId(input.now.getTime()),
    day_type_id: input.dayTypeId,
    meal_slot_id: input.mealSlotId,
    food_id: input.food.id,
    food_name: input.food.name,
    food_state: input.food.state,
    quantity: input.quantity,
    pieces: input.pieces?.count ?? null,
    piece_name: input.pieces?.name ?? null,
    unit: input.food.baseUnit,
    nutrients_snapshot: JSON.stringify(snapshotFrom(input.food.nutrients)),
  };
  await db.runAsync(
    `INSERT INTO plan_item (id, user_id, day_type_id, meal_slot_id, food_id, food_name, food_state,
       quantity, pieces, piece_name, unit, nutrients_snapshot, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.id,
    input.userId,
    row.day_type_id,
    row.meal_slot_id,
    row.food_id,
    row.food_name,
    row.food_state,
    row.quantity,
    row.pieces,
    row.piece_name,
    row.unit,
    row.nutrients_snapshot,
    stamp,
    stamp,
  );
  return toItem(row);
}

/** L'alimento di una voce del piano, con i valori salvati nella voce. */
const foodOf = (item: PlanItem): EntryFood => ({
  id: item.foodId,
  name: item.foodName,
  state: item.foodState,
  baseUnit: item.unit,
  nutrients: Object.entries(item.snapshot).map(([code, value]) => ({
    code,
    amountPer100: value.amount,
    provenance: value.provenance,
    confidence: value.confidence,
  })),
});

/** Copia una voce in un altro pasto o tipo di giornata, con la sua quantità e i suoi valori. */
export function copyPlanItem(
  db: SqlDatabase,
  input: {
    userId: string;
    item: PlanItem;
    dayTypeId: string;
    mealSlotId: string;
    now: Date;
  },
): Promise<PlanItem> {
  const { item, ...place } = input;
  return addPlanItem(db, {
    ...place,
    food: foodOf(item),
    quantity: item.quantity,
    pieces: item.pieces,
  });
}

/** Il piano di un tipo di giornata, nell'ordine dei pasti e poi di inserimento. */
export async function planFor(
  db: SqlDatabase,
  userId: string,
  dayTypeId: string,
): Promise<PlanItem[]> {
  const rows = await db.getAllAsync<PlanRow>(
    `SELECT ${COLUMNS} FROM plan_item AS p
       JOIN meal_slot AS s
         ON s.id = p.meal_slot_id AND s.user_id = p.user_id AND s.deleted_at IS NULL
         AND s.archived_at IS NULL
     WHERE p.user_id = ? AND p.day_type_id = ? AND p.deleted_at IS NULL
     ORDER BY s.position, p.created_at, p.id`,
    userId,
    dayTypeId,
  );
  return rows.map(toItem);
}

const UPDATED_AT =
  "SELECT updated_at FROM plan_item WHERE id = ? AND user_id = ? AND deleted_at IS NULL";

/**
 * Cambia la quantità; senza `pieces` la voce è in grammi, mai con i pezzi di prima. L'`updated_at`
 * sta sopra quello che c'era, come in `updateEntryQuantity`.
 */
export async function updatePlanQuantity(
  db: SqlDatabase,
  userId: string,
  id: string,
  { quantity, pieces = null }: { quantity: number; pieces?: Pieces | null },
  now: Date,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    const item = await txn.getFirstAsync<{ updated_at: string }>(
      UPDATED_AT,
      id,
      userId,
    );
    if (item === null) return;
    await txn.runAsync(
      `UPDATE plan_item SET quantity = ?, pieces = ?, piece_name = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      quantity,
      pieces?.count ?? null,
      pieces?.name ?? null,
      stampAbove(now.toISOString(), item.updated_at),
      id,
      userId,
    );
  });
}

export function deletePlanItem(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<void> {
  return deletePlanItems(db, userId, [id], now);
}

/** Le voci del piano del tipo non ancora confermate in quella data: le voci previste. */
export async function pendingPlan(
  db: SqlDatabase,
  userId: string,
  date: string,
  dayTypeId: string,
): Promise<PlanItem[]> {
  const rows = await db.getAllAsync<PlanRow>(
    `SELECT ${COLUMNS} FROM plan_item AS p
       JOIN meal_slot AS s
         ON s.id = p.meal_slot_id AND s.user_id = p.user_id AND s.deleted_at IS NULL
         AND s.archived_at IS NULL
     WHERE p.user_id = ? AND p.day_type_id = ? AND p.deleted_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM diary_entry AS e
         WHERE e.user_id = p.user_id AND e.date = ? AND e.plan_item_id = p.id
           AND e.deleted_at IS NULL
       )
     ORDER BY s.position, p.created_at, p.id`,
    userId,
    dayTypeId,
    date,
  );
  return rows.map(toItem);
}

/**
 * Conferma una voce prevista: la registra nel diario con la quantità del piano, pezzi compresi,
 * o con quella scelta (`amount`).
 */
export async function confirmPlanItem(
  db: SqlDatabase,
  input: {
    userId: string;
    date: string;
    item: PlanItem;
    amount?: Amount;
    now: Date;
  },
): Promise<DiaryEntry> {
  const { item } = input;
  const { quantity, pieces } = input.amount ?? item;
  return addEntry(db, {
    userId: input.userId,
    date: input.date,
    mealSlotId: item.mealSlotId,
    food: foodOf(item),
    quantity,
    pieces,
    now: input.now,
    planItemId: item.id,
  });
}

/**
 * "Conferma tutto": conferma le voci insieme, tutte o nessuna, con le quantità del piano. Un
 * millisecondo in più per voce tiene l'ordine. Restituisce gli id creati, per annullarle.
 */
export async function confirmPlanItems(
  db: SqlDatabase,
  input: {
    userId: string;
    date: string;
    items: readonly PlanItem[];
    now: Date;
  },
): Promise<string[]> {
  const ids: string[] = [];
  await db.withTransactionAsync(async (txn) => {
    for (const [index, item] of input.items.entries()) {
      const { id } = await confirmPlanItem(txn, {
        userId: input.userId,
        date: input.date,
        item,
        now: new Date(input.now.getTime() + index),
      });
      ids.push(id);
    }
  });
  return ids;
}

/**
 * Toglie insieme più voci appena aggiunte ("Annulla" dal menù, RF-42): tutte o nessuna. Quelle già
 * tolte si saltano.
 */
export async function deletePlanItems(
  db: SqlDatabase,
  userId: string,
  ids: readonly string[],
  now: Date,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    await keepPlanFoods(txn, userId);
    const rows = await txn.getAllAsync<{ id: string; updated_at: string }>(
      `SELECT id, updated_at FROM plan_item
       WHERE user_id = ? AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
      userId,
      JSON.stringify(ids),
    );
    for (const { id, updated_at } of rows) {
      const stamp = stampAbove(now.toISOString(), updated_at);
      await txn.runAsync(
        "UPDATE plan_item SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        stamp,
        stamp,
        id,
        userId,
      );
    }
  });
}
