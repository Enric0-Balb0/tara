import { beforeEach, describe, expect, it } from 'vitest';

import { replaceCatalog } from './catalogStore';
import { grantConsent } from './consentStore';
import { addEntry, ensureMealSlots } from './diaryStore';
import { createFood, type PersonalFoodInput, updateFood } from './foodsStore';
import { createRecipe, refreshRecipeValues } from './recipesStore';
import { createSavedMeal } from './savedMealsStore';
import { initDatabase, MIGRATIONS, SCHEMA_VERSION } from './schema';
import type { SqlDatabase } from './sql';
import {
  ackQueued,
  deviceId,
  discardRejected,
  markRejected,
  outboxMark,
  pendingCount,
  queuedKeys,
  rejectedEntries,
  requeueAll,
  resyncKey,
} from './syncOutbox';
import { SYNC_TABLES } from './syncContract';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { snapshotText } from './testing/snapshot';
import { addWater, setWaterIncrements } from './waterStore';
import { setWeight } from './weightStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-05T10:00:00.000Z');

const OATS: PersonalFoodInput = {
  name: 'Avena',
  brand: null,
  state: 'raw',
  baseUnit: 'g',
  values: { energy_kcal: 372, protein_g: 13.5 },
};

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

const keyOf = (id: string) => JSON.stringify([id]);

async function keys(table: string, user = USER): Promise<string[]> {
  return (await queuedKeys(db, user, table)).map((entry) => entry.rowKey);
}

async function clearQueue() {
  await db.runAsync('DELETE FROM sync_outbox');
}

describe('triggers', () => {
  it('every synced table has both sync triggers', async () => {
    const rows = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'trigger'",
    );
    const names = new Set(rows.map((row) => row.name));
    for (const table of SYNC_TABLES) {
      expect(names.has(`${table}_sync_insert`), `${table}_sync_insert`).toBe(true);
      expect(names.has(`${table}_sync_update`), `${table}_sync_update`).toBe(true);
    }
  });

  it('every store write is queued', async () => {
    const foodId = await createFood(db, USER, OATS, NOW);
    expect(await keys('food')).toEqual([keyOf(foodId)]);

    const slots = await ensureMealSlots(db, USER, NOW);
    expect([...(await keys('meal_slot'))].sort()).toEqual(
      slots.map((slot) => keyOf(slot.id)).sort(),
    );

    const entry = await addEntry(db, {
      userId: USER,
      date: '2026-12-05',
      mealSlotId: slots[0]?.id ?? '',
      food: {
        id: foodId,
        name: 'Avena',
        state: 'raw',
        baseUnit: 'g',
        nutrients: [
          {
            code: 'energy_kcal',
            amountPer100: 372,
            provenance: 'manual',
            confidence: 1,
          },
        ],
      },
      quantity: 50,
      now: NOW,
    });
    expect(await keys('diary_entry')).toEqual([keyOf(entry.id)]);

    const recipeId = await createRecipe(
      db,
      USER,
      {
        name: 'Porridge',
        yield: { mode: 'portions', portions: 1 },
        items: [{ foodId, gramsRaw: 60 }],
      },
      NOW,
    );
    expect(await keys('recipe')).toEqual([keyOf(recipeId)]);
    expect(await keys('recipe_item')).toHaveLength(1);
    expect([...(await keys('food'))].sort()).toEqual([keyOf(foodId), keyOf(recipeId)].sort());

    const mealId = await createSavedMeal(
      db,
      USER,
      'Colazione',
      [
        {
          foodId,
          foodName: 'Avena',
          foodState: 'raw',
          quantity: 50,
          unit: 'g',
        },
      ],
      NOW,
    );
    expect(await keys('saved_meal')).toEqual([keyOf(mealId)]);
    expect(await keys('saved_meal_item')).toHaveLength(1);

    await addWater(db, USER, '2026-12-05', 250, NOW);
    expect(await keys('water_entry')).toHaveLength(1);

    await setWeight(db, USER, '2026-12-05', 82.4, NOW);
    expect(await keys('weight_entry')).toHaveLength(1);

    await setWaterIncrements(db, USER, [200, 300], NOW);
    expect(await keys('user_setting')).toEqual([keyOf('water_increments')]);

    await grantConsent(db, USER, NOW, '1.0.0');
    expect(await keys('consent_record')).toHaveLength(1);

    expect(await pendingCount(db, USER)).toBeGreaterThan(15);
    expect(await pendingCount(db, OTHER)).toBe(0);
  });

  it('editing nutrients queues the personal food, not recipes', async () => {
    await replaceCatalog(db, snapshotText(), {
      etag: null,
      syncedAt: NOW.toISOString(),
    });
    // Il download del catalogo non accoda i generici.
    expect(await pendingCount(db, USER)).toBe(0);
    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);

    const foodId = await createFood(db, USER, OATS, NOW);
    const recipeId = await createRecipe(
      db,
      USER,
      {
        name: 'Porridge',
        yield: { mode: 'portions', portions: 1 },
        items: [{ foodId, gramsRaw: 60 }],
      },
      NOW,
    );
    await clearQueue();

    await db.runAsync(
      "UPDATE nutrient_value SET amount_per_100 = 380 WHERE food_id = ? AND nutrient_code = 'energy_kcal'",
      foodId,
    );
    expect(await keys('food')).toEqual([keyOf(foodId)]);
    await clearQueue();

    await refreshRecipeValues(db, [recipeId]);
    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);

    await updateFood(db, USER, foodId, { ...OATS, values: { energy_kcal: 390 } }, NOW);
    expect(await keys('food')).toContain(keyOf(foodId));
  });

  it('does not queue the nutrients of a deleted food or of another source of truth', async () => {
    const foodId = await createFood(db, USER, OATS, NOW);
    await db.runAsync('UPDATE food SET deleted_at = ? WHERE id = ?', NOW.toISOString(), foodId);
    await clearQueue();
    await db.runAsync('UPDATE nutrient_value SET amount_per_100 = 1 WHERE food_id = ?', foodId);
    expect(await pendingCount(db, USER)).toBe(0);
  });

  it('writes while applying are not queued', async () => {
    await db.runAsync("INSERT INTO sync_state (key, value) VALUES ('applying', '1')");
    await addWater(db, USER, '2026-12-05', 250, NOW);
    const foodId = await createFood(db, USER, OATS, NOW);
    await db.runAsync('DELETE FROM nutrient_value WHERE food_id = ?', foodId);
    expect(await pendingCount(db, USER)).toBe(0);
    await db.runAsync("DELETE FROM sync_state WHERE key = 'applying'");
    await addWater(db, USER, '2026-12-05', 250, NOW);
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('a user_setting key is scoped by user', async () => {
    await setWaterIncrements(db, USER, [200], NOW);
    await setWaterIncrements(db, OTHER, [300], NOW);
    expect(await keys('user_setting', USER)).toEqual([keyOf('water_increments')]);
    expect(await keys('user_setting', OTHER)).toEqual([keyOf('water_increments')]);
  });

  it('requeuing strictly increases queued_at, even within the same millisecond', async () => {
    await addWater(db, USER, '2026-12-05', 250, NOW);
    const [first] = await queuedKeys(db, USER, 'water_entry');
    const id = JSON.parse(first?.rowKey ?? '[]')[0] as string;
    let previous = first?.queuedAt ?? '';
    for (let i = 0; i < 5; i++) {
      await db.runAsync('UPDATE water_entry SET ml = ? WHERE id = ?', 300 + i, id);
      const [next] = await queuedKeys(db, USER, 'water_entry');
      expect((next?.queuedAt ?? '') > previous).toBe(true);
      previous = next?.queuedAt ?? '';
    }
  });
});

describe('migration', () => {
  it('migration backfills existing personal rows', async () => {
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, SCHEMA_VERSION - 1)) await old.execAsync(migration);
    await old.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION - 1}`);
    await old.runAsync(
      `INSERT INTO weight_entry (id, user_id, date, kg, created_at, updated_at)
       VALUES ('w1', ?, '2026-11-28', 82.4, '2026-11-28T08:00:00.000Z', '2026-11-28T08:00:00.000Z')`,
      USER,
    );
    await old.runAsync(
      `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'k', 'v', '2026-11-28T08:00:00.000Z')`,
      USER,
    );
    await old.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at, updated_at)
       VALUES ('p1', ?, 'Avena', 'raw', 'g', 'avena', 'manual', 'x', 'x')`,
      USER,
    );
    await old.runAsync(
      "INSERT INTO food (id, name, state, base_unit, search_text) VALUES ('g1', 'Pane', 'raw', 'g', 'pane')",
    );
    await initDatabase(old);
    const rows = await old.getAllAsync<{
      user_id: string;
      table_name: string;
      row_key: string;
    }>('SELECT user_id, table_name, row_key FROM sync_outbox ORDER BY table_name, row_key');
    expect(rows).toEqual([
      { user_id: USER, table_name: 'food', row_key: '["p1"]' },
      { user_id: USER, table_name: 'user_setting', row_key: '["k"]' },
      { user_id: USER, table_name: 'weight_entry', row_key: '["w1"]' },
    ]);
  });
});

describe('queue operations', () => {
  it('ackQueued keeps entries requeued after the read', async () => {
    await addWater(db, USER, '2026-12-05', 250, NOW);
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const waterRead = await queuedKeys(db, USER, 'water_entry');
    const weightRead = await queuedKeys(db, USER, 'weight_entry');
    // Dopo la lettura il peso cambia di nuovo, nello stesso millisecondo.
    await db.runAsync('UPDATE weight_entry SET kg = 81');
    await ackQueued(db, USER, [
      ...waterRead.map((e) => ({ table: 'water_entry', ...e })),
      ...weightRead.map((e) => ({ table: 'weight_entry', ...e })),
    ]);
    expect(await keys('water_entry')).toEqual([]);
    expect(await keys('weight_entry')).toHaveLength(1);
    const origin = await db.getAllAsync<{
      table_name: string;
      origin_device: string;
    }>('SELECT table_name, origin_device FROM sync_row_origin ORDER BY table_name');
    const device = await deviceId(db);
    expect(origin.map((row) => row.table_name)).toEqual(['water_entry', 'weight_entry']);
    expect(origin.every((row) => row.origin_device === device)).toBe(true);
  });

  it('rejected entries are excluded and markRejected matches queued_at', async () => {
    await addWater(db, USER, '2026-12-05', 250, NOW);
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const [water] = await queuedKeys(db, USER, 'water_entry');
    const [weight] = await queuedKeys(db, USER, 'weight_entry');
    await db.runAsync('UPDATE weight_entry SET kg = 81');
    await markRejected(db, USER, { table: 'water_entry', ...water! }, 'unique:x');
    await markRejected(db, USER, { table: 'weight_entry', ...weight! }, 'unique:x');
    expect(await pendingCount(db, USER)).toBe(1);
    expect(await keys('water_entry')).toEqual([]);
    expect(await keys('weight_entry')).toHaveLength(1);
    // Una nuova modifica rimette in coda la voce rifiutata.
    await db.runAsync('UPDATE water_entry SET ml = 300');
    expect(await keys('water_entry')).toHaveLength(1);
    const row = await db.getFirstAsync<{
      attempts: number;
      last_error: string | null;
    }>("SELECT attempts, last_error FROM sync_outbox WHERE table_name = 'water_entry'");
    expect(row).toEqual({ attempts: 0, last_error: null });
  });

  it('requeueAll queues every synced row of the user and none of others', async () => {
    const foodId = await createFood(db, USER, OATS, NOW);
    await createFood(db, OTHER, { ...OATS, name: 'Riso' }, NOW);
    await addWater(db, USER, '2026-12-05', 250, NOW);
    const before = await pendingCount(db, USER);
    await clearQueue();
    await requeueAll(db, USER);
    expect(await pendingCount(db, USER)).toBe(before);
    expect(await keys('food')).toEqual([keyOf(foodId)]);
    expect(await pendingCount(db, OTHER)).toBe(0);
  });

  it('deviceId is stable', async () => {
    const first = await deviceId(db);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await deviceId(db)).toBe(first);
  });
});

describe('rejected changes', () => {
  async function rejectWeight(user: string, date: string, reason: string) {
    await setWeight(db, user, date, 80, NOW);
    const entries = await queuedKeys(db, user, 'weight_entry');
    const entry = entries.at(-1)!;
    await markRejected(db, user, { table: 'weight_entry', ...entry }, reason);
    return entry.rowKey;
  }

  const resyncFlag = async (user = USER) =>
    (
      await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM sync_state WHERE key = ?',
        resyncKey(user),
      )
    )?.value ?? null;

  it('lists the rejected entries of the user with their reason', async () => {
    const first = await rejectWeight(USER, '2026-12-05', 'clock_ahead');
    const second = await rejectWeight(USER, '2026-12-06', 'invalid');
    await rejectWeight(OTHER, '2026-12-05', 'invalid');
    await addWater(db, USER, '2026-12-05', 250, NOW);
    // Nello stesso millisecondo l'ordine cadrebbe sugli id, casuali: la seconda viene dopo.
    for (const [rowKey, at] of [
      [first, '2026-12-05T10:00:00.000Z'],
      [second, '2026-12-05T10:00:01.000Z'],
    ]) {
      await db.runAsync('UPDATE sync_outbox SET queued_at = ? WHERE row_key = ?', at!, rowKey!);
    }

    const listed = await rejectedEntries(db, USER);
    expect(listed.map(({ table, rowKey, reason }) => ({ table, rowKey, reason }))).toEqual([
      { table: 'weight_entry', rowKey: first, reason: 'clock_ahead' },
      { table: 'weight_entry', rowKey: second, reason: 'invalid' },
    ]);
  });

  it('discarding drops the entry and asks the next round for a full pull', async () => {
    const rowKey = await rejectWeight(USER, '2026-12-05', 'invalid');
    expect(await resyncFlag()).toBeNull();

    expect(await discardRejected(db, USER, 'weight_entry', rowKey)).toBe(true);
    expect(await rejectedEntries(db, USER)).toEqual([]);
    expect(await resyncFlag()).not.toBeNull();
    // La riga resta finché il pull non porta quella del server.
    expect(await db.getFirstAsync('SELECT 1 FROM weight_entry WHERE user_id = ?', USER)).not
      .toBeNull();
  });

  it('does not discard an entry that is no longer rejected', async () => {
    const rowKey = await rejectWeight(USER, '2026-12-05', 'invalid');
    await db.runAsync('UPDATE weight_entry SET kg = 81');
    expect(await discardRejected(db, USER, 'weight_entry', rowKey)).toBe(false);
    expect(await discardRejected(db, OTHER, 'weight_entry', rowKey)).toBe(false);
    expect(await pendingCount(db, USER)).toBe(1);
    expect(await resyncFlag()).toBeNull();
  });

  it('outboxMark changes with every write of the user and only theirs', async () => {
    const empty = await outboxMark(db, USER);
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const one = await outboxMark(db, USER);
    expect(one).not.toBe(empty);
    await setWeight(db, OTHER, '2026-12-05', 70, NOW);
    expect(await outboxMark(db, USER)).toBe(one);
    // Stessa riga riscritta: la voce resta una, ma il segno cambia (queued_at cresce).
    await setWeight(db, USER, '2026-12-05', 81, NOW);
    expect(await outboxMark(db, USER)).not.toBe(one);
  });
});

describe('day_type_keep_last', () => {
  async function onlyType() {
    await db.runAsync(
      "INSERT INTO day_type (id, user_id, name, position, updated_at) VALUES ('t1', ?, 'Allenamento', 0, 'x')",
      USER,
    );
  }
  const remove = () => db.runAsync("UPDATE day_type SET deleted_at = 'y' WHERE id = 't1'");

  it('still aborts a normal delete of the last type', async () => {
    await onlyType();
    await expect(remove()).rejects.toThrow(/day_type_last_one/);
  });

  it('does not abort while applying', async () => {
    await onlyType();
    await db.runAsync("INSERT INTO sync_state (key, value) VALUES ('applying', '1')");
    await remove();
    const row = await db.getFirstAsync<{ deleted_at: string }>(
      "SELECT deleted_at FROM day_type WHERE id = 't1'",
    );
    expect(row?.deleted_at).toBe('y');
  });
});
