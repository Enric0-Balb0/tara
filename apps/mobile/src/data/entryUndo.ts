/**
 * Annullamento per id delle voci del diario appena scritte (RF-44): una rimozione torna
 * indietro, un'aggiunta (copia, "Conferma tutto") si toglie, uno spostamento torna al pasto di
 * prima. Che cosa si può annullare lo decide
 * `src/domain/undoNotice.ts` guardando le righe come sono adesso.
 */

import { type EntryUndo, undoDecision, type UndoRefusal } from '@/domain/undoNotice';

import type { SqlDatabase } from './database/sql';
import { stampAbove } from './sync/syncApply';

/** Tutto annullato, oppure perché no: allora non è cambiato niente. */
export type UndoOutcome = 'done' | UndoRefusal;

interface Row {
  id: string;
  meal_slot_id: string;
  updated_at: string;
  removed: number;
  edited: number;
  meal_gone: number;
  reconfirmed: number;
}

/**
 * Annulla in una transazione: le righe si leggono e si scrivono senza che la sincronizzazione
 * possa cambiarle in mezzo. Ogni riga toccata prende un `updated_at` sopra quello che aveva, così
 * vince anche se la versione di prima è già sul server, e i trigger la rimettono in coda.
 */
export async function undoEntries(
  db: SqlDatabase,
  input: { userId: string; undo: EntryUndo; now: Date },
): Promise<UndoOutcome> {
  const { userId, undo } = input;
  // Il pasto in cui tornano le voci spostate; le altre tornano nel loro.
  const back = undo.kind === 'move' ? undo.back : null;
  const now = input.now.toISOString();
  let outcome: UndoOutcome = 'done';
  await db.withTransactionAsync(async (txn) => {
    // Una voce nasce con updated_at uguale a created_at: se differiscono è stata cambiata.
    const rows = await txn.getAllAsync<Row>(
      `SELECT e.id, e.updated_at, e.deleted_at IS NOT NULL AS removed,
              e.updated_at <> e.created_at AS edited, e.meal_slot_id,
              NOT EXISTS (SELECT 1 FROM meal_slot AS s WHERE s.id = coalesce(?, e.meal_slot_id)
                AND s.user_id = e.user_id AND s.deleted_at IS NULL) AS meal_gone,
              EXISTS (SELECT 1 FROM diary_entry AS o WHERE o.user_id = e.user_id
                AND o.date = e.date AND o.plan_item_id = e.plan_item_id AND o.id <> e.id
                AND o.deleted_at IS NULL) AS reconfirmed
       FROM diary_entry AS e
       WHERE e.user_id = ? AND e.id IN (SELECT value FROM json_each(?))`,
      back,
      userId,
      JSON.stringify(undo.ids),
    );
    const decision = undoDecision(
      undo,
      rows.map((row) => ({
        id: row.id,
        mealSlotId: row.meal_slot_id,
        removed: row.removed === 1,
        edited: row.edited === 1,
        mealGone: row.meal_gone === 1,
        reconfirmed: row.reconfirmed === 1,
      })),
    );
    if (decision.kind === 'refused') {
      outcome = decision.reason;
      return;
    }
    const versions = new Map(rows.map((row) => [row.id, row.updated_at]));
    for (const id of decision.ids) {
      const stamp = stampAbove(now, versions.get(id));
      await txn.runAsync(
        `UPDATE diary_entry SET deleted_at = ?, meal_slot_id = coalesce(?, meal_slot_id),
           updated_at = ?
         WHERE id = ? AND user_id = ?`,
        undo.kind === 'remove' ? stamp : null,
        back,
        stamp,
        id,
        userId,
      );
    }
  });
  return outcome;
}
