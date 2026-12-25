/**
 * Diario sul telefono (RF-40, RF-42, RF-43): pasti dell'utente e voci per giorno. Ogni
 * riga è dell'utente che l'ha scritta e si cancella solo logicamente (deleted_at), così la
 * sincronizzazione potrà portare anche le cancellazioni.
 */

import type { BaseUnit, FoodState } from '@/domain/food';
import {
  DEFAULT_MEAL_SLOTS,
  type NutrientSnapshot,
  snapshotFrom,
  type SlotRef,
} from '@/domain/diary';
import { newId } from '@/domain/ids';
import type { MealAmount } from '@/domain/lastAmount';
import { type Pieces, piecesOf } from '@/domain/pieces';

import type { SqlDatabase } from './sql';
import { stampAbove } from './syncApply';
import { defaultsAllowed } from './syncRestore';

export type MealSlot = SlotRef;

interface MealSlotRow {
  id: string;
  name: string;
  position: number;
  expected_time: string | null;
}

async function activeSlots(db: SqlDatabase, userId: string): Promise<MealSlot[]> {
  const rows = await db.getAllAsync<MealSlotRow>(
    `SELECT id, name, position, expected_time FROM meal_slot
     WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY position, id`,
    userId,
  );
  return rows.map(toSlot);
}

function toSlot(row: MealSlotRow): MealSlot {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    expectedTime: row.expected_time,
  };
}

/** I pasti archiviati (RF-40), nell'ordine di sempre. */
export async function archivedMealSlots(db: SqlDatabase, userId: string): Promise<MealSlot[]> {
  const rows = await db.getAllAsync<MealSlotRow>(
    `SELECT id, name, position, expected_time FROM meal_slot
     WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NOT NULL ORDER BY position, id`,
    userId,
  );
  return rows.map(toSlot);
}

/** I pasti archiviati che quel giorno hanno voci: Oggi li mostra perché restino visibili. */
export async function archivedSlotsWithEntries(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<MealSlot[]> {
  const rows = await db.getAllAsync<MealSlotRow>(
    `SELECT s.id, s.name, s.position, s.expected_time FROM meal_slot AS s
     WHERE s.user_id = ? AND s.deleted_at IS NULL AND s.archived_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM diary_entry AS e WHERE e.meal_slot_id = s.id
                   AND e.user_id = s.user_id AND e.date = ? AND e.deleted_at IS NULL)
     ORDER BY s.position, s.id`,
    userId,
    date,
  );
  return rows.map(toSlot);
}

/**
 * I pasti attivi dell'utente (non archiviati); la prima volta crea quelli predefiniti. Un
 * pasto archiviato conta come esistente, così i predefiniti non tornano. Finché il primo pull
 * (il ripristino, `syncRestore`) non è fatto e la sua attesa non è finita restituisce [].
 */
export async function ensureMealSlots(
  db: SqlDatabase,
  userId: string,
  now: Date,
): Promise<MealSlot[]> {
  const existing = await activeSlots(db, userId);
  if (existing.length > 0) return existing;
  if (!(await defaultsAllowed(db, userId))) return [];
  // Una sola istruzione, atomica da sola: se due schermate li chiedono insieme, la seconda
  // trova già i pasti e non ne aggiunge altri. Una transazione non serve.
  const rows = DEFAULT_MEAL_SLOTS.map((slot, position) => [
    newId(now.getTime()),
    userId,
    slot.name,
    position,
    slot.time,
    now.toISOString(),
  ]);
  await db.runAsync(
    `INSERT INTO meal_slot (id, user_id, name, position, expected_time, updated_at)
     SELECT column1, column2, column3, column4, column5, column6
     FROM (VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')})
     WHERE NOT EXISTS (
       SELECT 1 FROM meal_slot WHERE user_id = ? AND deleted_at IS NULL
     )`,
    ...rows.flat(),
    userId,
  );
  return activeSlots(db, userId);
}

export interface DiaryEntry {
  id: string;
  date: string;
  mealSlotId: string;
  foodId: string;
  foodName: string;
  foodState: FoodState;
  quantity: number;
  /** Come si è inserita la quantità (RF-41): "2 uova"; null se in grammi. */
  pieces: Pieces | null;
  unit: BaseUnit;
  snapshot: NutrientSnapshot;
  /** La voce del piano che questa voce conferma (RF-130); null se registrata a mano. */
  planItemId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface EntryRow {
  id: string;
  date: string;
  meal_slot_id: string;
  food_id: string;
  food_name: string;
  food_state: FoodState;
  quantity: number;
  pieces: number | null;
  piece_name: string | null;
  unit: BaseUnit;
  nutrients_snapshot: string;
  plan_item_id: string | null;
  created_at: string;
  updated_at: string;
}

function toEntry(row: EntryRow): DiaryEntry {
  return {
    id: row.id,
    date: row.date,
    mealSlotId: row.meal_slot_id,
    foodId: row.food_id,
    foodName: row.food_name,
    foodState: row.food_state,
    quantity: row.quantity,
    pieces: piecesOf(row.pieces, row.piece_name),
    unit: row.unit,
    snapshot: JSON.parse(row.nutrients_snapshot) as NutrientSnapshot,
    planItemId: row.plan_item_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** L'alimento come serve al diario: nome, stato, unità e valori per 100 noti. */
export interface EntryFood {
  id: string;
  name: string;
  state: FoodState;
  baseUnit: BaseUnit;
  nutrients: readonly {
    code: string;
    amountPer100: number;
    provenance: string;
    confidence: number;
  }[];
}

export async function addEntry(
  db: SqlDatabase,
  input: {
    userId: string;
    date: string;
    mealSlotId: string;
    food: EntryFood;
    quantity: number;
    /** I pezzi, se la quantità si è inserita così; i grammi vanno sempre. */
    pieces?: Pieces | null;
    now: Date;
    /** La voce del piano confermata da questa voce, se c'è. */
    planItemId?: string;
  },
): Promise<DiaryEntry> {
  const stamp = input.now.toISOString();
  const row: EntryRow = {
    id: newId(input.now.getTime()),
    date: input.date,
    meal_slot_id: input.mealSlotId,
    food_id: input.food.id,
    food_name: input.food.name,
    food_state: input.food.state,
    quantity: input.quantity,
    pieces: input.pieces?.count ?? null,
    piece_name: input.pieces?.name ?? null,
    unit: input.food.baseUnit,
    nutrients_snapshot: JSON.stringify(snapshotFrom(input.food.nutrients)),
    plan_item_id: input.planItemId ?? null,
    created_at: stamp,
    updated_at: stamp,
  };
  await db.runAsync(
    `INSERT INTO diary_entry (id, user_id, date, meal_slot_id, food_id, food_name, food_state,
       quantity, pieces, piece_name, unit, nutrients_snapshot, plan_item_id, created_at,
       updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.id,
    input.userId,
    row.date,
    row.meal_slot_id,
    row.food_id,
    row.food_name,
    row.food_state,
    row.quantity,
    row.pieces,
    row.piece_name,
    row.unit,
    row.nutrients_snapshot,
    row.plan_item_id,
    row.created_at,
    row.updated_at,
  );
  return toEntry(row);
}

/**
 * Le voci di un giorno, nell'ordine dei pasti e poi di inserimento. Le voci di un pasto
 * eliminato restano fuori: non comparirebbero in nessun pasto ma conterebbero nei totali.
 */
export async function entriesForDay(
  db: SqlDatabase,
  userId: string,
  date: string,
): Promise<DiaryEntry[]> {
  const rows = await db.getAllAsync<EntryRow>(
    `SELECT e.id, e.date, e.meal_slot_id, e.food_id, e.food_name, e.food_state, e.quantity,
            e.pieces, e.piece_name, e.unit, e.nutrients_snapshot, e.plan_item_id, e.created_at, e.updated_at
     FROM diary_entry AS e
       JOIN meal_slot AS s
         ON s.id = e.meal_slot_id AND s.user_id = e.user_id AND s.deleted_at IS NULL
     WHERE e.user_id = ? AND e.date = ? AND e.deleted_at IS NULL
     ORDER BY s.position, e.created_at, e.id`,
    userId,
    date,
  );
  return rows.map(toEntry);
}

/**
 * Cambia la quantità; senza `pieces` la voce è in grammi, mai con i pezzi di prima. L'`updated_at`
 * sta sopra quello che c'era, come in `moveEntry`: dopo uno spostamento non lo fa perdere.
 */
export async function updateEntryQuantity(
  db: SqlDatabase,
  userId: string,
  id: string,
  { quantity, pieces = null }: { quantity: number; pieces?: Pieces | null },
  now: Date,
): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    const entry = await txn.getFirstAsync<{ updated_at: string }>(
      'SELECT updated_at FROM diary_entry WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      id,
      userId,
    );
    if (entry === null) return;
    await txn.runAsync(
      `UPDATE diary_entry SET quantity = ?, pieces = ?, piece_name = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      quantity,
      pieces?.count ?? null,
      pieces?.name ?? null,
      stampAbove(now.toISOString(), entry.updated_at),
      id,
      userId,
    );
  });
}

export type MoveOutcome =
  /** `from`: il pasto in cui era, per annullare; uguale a quello chiesto se c'era già. */
  { kind: 'moved'; from: string } | { kind: 'refused'; reason: 'entryGone' | 'mealGone' };

/**
 * Sposta la voce in un altro pasto attivo dello stesso giorno (RF-44). Si legge e si scrive in una
 * transazione, con un `updated_at` sopra quello che c'era: la modifica vince anche con l'orologio
 * indietro. La voce del piano che conferma resta la sua, altrimenti tornerebbe prevista.
 */
export async function moveEntry(
  db: SqlDatabase,
  input: { userId: string; id: string; mealSlotId: string; now: Date },
): Promise<MoveOutcome> {
  const { userId, id, mealSlotId } = input;
  let outcome: MoveOutcome = { kind: 'refused', reason: 'entryGone' };
  await db.withTransactionAsync(async (txn) => {
    const entry = await txn.getFirstAsync<{
      meal_slot_id: string;
      updated_at: string;
      active: number;
    }>(
      `SELECT meal_slot_id, updated_at,
              EXISTS (SELECT 1 FROM meal_slot AS s WHERE s.id = ? AND s.user_id = e.user_id
                AND s.deleted_at IS NULL AND s.archived_at IS NULL) AS active
       FROM diary_entry AS e WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      mealSlotId,
      id,
      userId,
    );
    if (entry === null) return;
    if (entry.meal_slot_id !== mealSlotId) {
      if (entry.active === 0) {
        outcome = { kind: 'refused', reason: 'mealGone' };
        return;
      }
      await txn.runAsync(
        'UPDATE diary_entry SET meal_slot_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        mealSlotId,
        stampAbove(input.now.toISOString(), entry.updated_at),
        id,
        userId,
      );
    }
    outcome = { kind: 'moved', from: entry.meal_slot_id };
  });
  return outcome;
}

/** Rimuove la voce; false se non c'era già più, e allora non c'è niente da annullare. */
export async function deleteEntry(
  db: SqlDatabase,
  userId: string,
  id: string,
  now: Date,
): Promise<boolean> {
  let removed = false;
  await db.withTransactionAsync(async (txn) => {
    const entry = await txn.getFirstAsync<{ updated_at: string }>(
      'SELECT updated_at FROM diary_entry WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      id,
      userId,
    );
    if (entry === null) return;
    const stamp = stampAbove(now.toISOString(), entry.updated_at);
    await txn.runAsync(
      'UPDATE diary_entry SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      stamp,
      stamp,
      id,
      userId,
    );
    removed = true;
  });
  return removed;
}

/**
 * L'ultima quantità registrata per l'alimento in ogni pasto, dalla più recente (RF-42): quale
 * proporre lo decide `lastAmountFor`. Solo il diario: piano, pasti salvati e ricette non contano.
 */
export async function lastAmounts(
  db: SqlDatabase,
  userId: string,
  foodId: string,
): Promise<MealAmount[]> {
  const rows = await db.getAllAsync<{
    meal_slot_id: string;
    quantity: number;
    pieces: number | null;
    piece_name: string | null;
  }>(
    `SELECT meal_slot_id, quantity, pieces, piece_name FROM (
       SELECT *, ROW_NUMBER() OVER (
         PARTITION BY meal_slot_id ORDER BY created_at DESC, id DESC
       ) AS recency
       FROM diary_entry WHERE user_id = ? AND food_id = ? AND deleted_at IS NULL
     ) WHERE recency = 1
     ORDER BY created_at DESC, id DESC`,
    userId,
    foodId,
  );
  return rows.map((row) => ({
    mealSlotId: row.meal_slot_id,
    amount: { quantity: row.quantity, pieces: piecesOf(row.pieces, row.piece_name) },
  }));
}
