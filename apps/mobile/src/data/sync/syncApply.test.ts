import { beforeEach, describe, expect, it } from 'vitest';

import { initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import type { Change } from './syncApi';
import { applyRows, withApplying } from './syncApply';
import { deviceId, markRejected, queuedKeys } from './syncOutbox';
import { openTestDatabase } from '../testing/nodeDatabase';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-05T10:00:00.000Z');
const T1 = '2026-12-05T09:00:00.000Z';
const T2 = '2026-12-05T09:30:00.000Z';

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

const keyOf = (id: string) => JSON.stringify([id]);

function weight(id: string, kg: number, updatedAt: string, user = USER): Change {
  return {
    table: 'weight_entry',
    row: {
      id,
      user_id: user,
      date: '2026-12-05',
      kg,
      source: 'manual',
      created_at: T1,
      updated_at: updatedAt,
      deleted_at: null,
    },
  };
}

function slot(id: string, name: string, updatedAt = T1): Change {
  return {
    table: 'meal_slot',
    row: {
      id,
      user_id: USER,
      name,
      position: 0,
      expected_time: null,
      updated_at: updatedAt,
      deleted_at: null,
      archived_at: null,
    },
  };
}

/** Scrive una riga come farebbe uno store: i trigger la accodano. */
async function writeLocal(change: Change) {
  const columns = Object.keys(change.row);
  await db.runAsync(
    `INSERT INTO ${change.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ...columns.map((column) => change.row[column] as string | number | null),
  );
}

async function apply(rows: Change[]) {
  let result: { applied: number; recipesTouched: boolean } | undefined;
  await withApplying(db, async (txn) => {
    result = await applyRows(txn, USER, rows, { now: NOW });
  });
  return result!;
}

async function weights() {
  return db.getAllAsync<{
    id: string;
    kg: number;
    updated_at: string;
    deleted_at: string | null;
  }>('SELECT id, kg, updated_at, deleted_at FROM weight_entry ORDER BY id');
}

async function queued(table: string) {
  return (await queuedKeys(db, USER, table)).map((entry) => entry.rowKey);
}

describe('applyRows', () => {
  it('skips an incoming row older than a queued local one', async () => {
    await writeLocal(weight('w1', 80, T2));
    const result = await apply([weight('w1', 90, T1)]);
    expect(result.applied).toBe(0);
    expect(await weights()).toMatchObject([{ id: 'w1', kg: 80 }]);
    expect(await queued('weight_entry')).toEqual([keyOf('w1')]);
  });

  it('overwrites a queued local row that loses and drops it from the queue', async () => {
    await writeLocal(weight('w1', 80, T1));
    const result = await apply([weight('w1', 90, T2)]);
    expect(result.applied).toBe(1);
    expect(await weights()).toMatchObject([{ id: 'w1', kg: 90, updated_at: T2 }]);
    expect(await queued('weight_entry')).toEqual([]);
    expect(
      await db.getFirstAsync(
        'SELECT origin_device FROM sync_row_origin WHERE row_key = ?',
        keyOf('w1'),
      ),
    ).toEqual({ origin_device: '' });
  });

  it('lets a queued local row win a tie against a pulled one', async () => {
    await deviceId(db);
    await writeLocal(weight('w1', 80, T1));
    await apply([weight('w1', 90, T1)]);
    expect(await weights()).toMatchObject([{ kg: 80 }]);
  });

  it('lets a pulled row replace a rejected local one', async () => {
    await writeLocal(weight('w1', 80, T2));
    const [entry] = await queuedKeys(db, USER, 'weight_entry');
    await markRejected(db, USER, { table: 'weight_entry', ...entry! }, 'invalid');
    await apply([weight('w1', 90, T1)]);
    expect(await weights()).toMatchObject([{ kg: 90 }]);
    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
  });

  it('applies children before parents within one transaction', async () => {
    // In nodeDatabase le chiavi esterne sono spente nella transazione (come sul telefono): il
    // test verifica la pragma, non il rinvio vero del controllo al commit.
    let deferred: unknown;
    await withApplying(db, async (txn) => {
      deferred = await txn.getFirstAsync('PRAGMA defer_foreign_keys');
      await applyRows(
        txn,
        USER,
        [
          {
            table: 'diary_entry',
            row: {
              id: 'd1',
              user_id: USER,
              date: '2026-12-05',
              meal_slot_id: 's1',
              food_id: 'f1',
              food_name: 'Mela',
              food_state: 'raw',
              quantity: 150,
              unit: 'g',
              nutrients_snapshot: { energy_kcal: 52 },
              created_at: T1,
              updated_at: T1,
              deleted_at: null,
              plan_item_id: null,
            },
          },
          slot('s1', 'Colazione'),
        ],
        { now: NOW },
      );
    });
    expect(deferred).toEqual({ defer_foreign_keys: 1 });
    expect(await db.getAllAsync('SELECT id FROM diary_entry')).toEqual([{ id: 'd1' }]);
    expect(await db.getAllAsync('SELECT id FROM meal_slot')).toEqual([{ id: 's1' }]);
    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
    expect(await db.getAllAsync("SELECT * FROM sync_state WHERE key = 'applying'")).toEqual([]);
  });

  it('leaves no applying flag when the task fails', async () => {
    await expect(
      withApplying(db, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.getAllAsync("SELECT * FROM sync_state WHERE key = 'applying'")).toEqual([]);
  });

  it('resolves a natural-key collision on apply', async () => {
    // La riga in arrivo vince: quella locale diventa tombstone e riparte.
    await writeLocal(weight('local', 80, T1));
    await db.runAsync('DELETE FROM sync_outbox');
    await apply([weight('remote', 90, T2)]);
    expect(await weights()).toEqual([
      {
        id: 'local',
        kg: 80,
        updated_at: NOW.toISOString(),
        deleted_at: NOW.toISOString(),
      },
      { id: 'remote', kg: 90, updated_at: T2, deleted_at: null },
    ]);
    expect(await queued('weight_entry')).toEqual([keyOf('local')]);

    // La riga in arrivo perde: si salta.
    await db.runAsync('DELETE FROM weight_entry');
    await writeLocal(weight('local', 80, T2));
    const result = await apply([weight('remote', 90, T1)]);
    expect(result.applied).toBe(0);
    expect(await weights()).toMatchObject([{ id: 'local', deleted_at: null }]);
  });

  it('stamps a rival tombstone above the incoming row when the clock is behind', async () => {
    await writeLocal(weight('local', 80, T1));
    await db.runAsync('DELETE FROM sync_outbox');
    const ahead = '2026-12-05T11:00:00.000Z';
    await apply([weight('remote', 90, ahead)]);
    expect(
      await db.getFirstAsync(
        'SELECT updated_at, deleted_at FROM weight_entry WHERE id = ?',
        'local',
      ),
    ).toEqual({ updated_at: '2026-12-05T11:00:00.001Z', deleted_at: '2026-12-05T11:00:00.001Z' });
  });

  it('resolves a collision on a plan-confirmed diary entry only', async () => {
    const entry = (id: string, planItem: string | null, updatedAt: string): Change => ({
      table: 'diary_entry',
      row: {
        id,
        user_id: USER,
        date: '2026-12-05',
        meal_slot_id: 's1',
        food_id: 'f1',
        food_name: 'Mela',
        food_state: 'raw',
        quantity: 150,
        unit: 'g',
        nutrients_snapshot: {},
        created_at: T1,
        updated_at: updatedAt,
        deleted_at: null,
        plan_item_id: planItem,
      },
    });
    await apply([entry('a', null, T1), entry('b', 'p1', T1)]);
    await apply([entry('c', null, T2), entry('d', 'p1', T2)]);
    expect(await db.getAllAsync('SELECT id, deleted_at FROM diary_entry ORDER BY id')).toEqual([
      { id: 'a', deleted_at: null },
      { id: 'b', deleted_at: NOW.toISOString() },
      { id: 'c', deleted_at: null },
      { id: 'd', deleted_at: null },
    ]);
  });

  it('renames an incoming active meal slot whose name is taken', async () => {
    await writeLocal(slot('mine', 'Spuntino'));
    await writeLocal(slot('mine2', 'Spuntino (2)'));
    const [entry] = await queuedKeys(db, USER, 'meal_slot');
    await markRejected(db, USER, { table: 'meal_slot', ...entry! }, 'unique:meal_slot_name_once');

    await apply([slot('theirs', ' spuntino ', T2)]);

    expect(
      await db.getFirstAsync('SELECT name, updated_at FROM meal_slot WHERE id = ?', 'theirs'),
    ).toEqual({ name: 'spuntino (3)', updated_at: NOW.toISOString() });
    expect((await queued('meal_slot')).sort()).toEqual(
      [keyOf('mine'), keyOf('mine2'), keyOf('theirs')].sort(),
    );
  });

  it('renames a clash to "(2)" when that name is free', async () => {
    await writeLocal(slot('mine', 'Spuntino'));
    await apply([slot('theirs', 'Spuntino', T2)]);
    expect(
      await db.getFirstAsync<{ name: string }>('SELECT name FROM meal_slot WHERE id = ?', 'theirs'),
    ).toEqual({ name: 'Spuntino (2)' });
  });

  it('flags recipes when food, recipe or recipe_item rows arrive', async () => {
    expect((await apply([slot('s1', 'Pranzo')])).recipesTouched).toBe(false);
    const food: Change = {
      table: 'food',
      row: {
        id: 'f1',
        user_id: USER,
        name: 'Avena',
        state: 'raw',
        base_unit: 'g',
        source: 'manual',
        cooking: null,
        brand: null,
        created_at: T1,
        updated_at: T1,
        deleted_at: null,
        serving_g: null,
        serving_name: null,
        nutrients: [],
      },
    };
    expect((await apply([food])).recipesTouched).toBe(true);
  });

  it('never writes rows of another user', async () => {
    const result = await apply([weight('w1', 80, T1, OTHER)]);
    expect(result.applied).toBe(0);
    expect(await weights()).toEqual([]);
  });
});
