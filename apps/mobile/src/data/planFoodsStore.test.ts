import { beforeEach, describe, expect, it } from 'vitest';

import { type EntryFood, ensureMealSlots } from './diaryStore';
import { archiveMealSlot } from './mealSlotsStore';
import { planFoods, setPlanFoods } from './planFoodsStore';
import { addPlanItem, deletePlanItem, planFor } from './planStore';
import { exportPersonalData } from './account/privacyStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { applyRows, withApplying } from './sync/syncApply';
import { readWireRow } from './sync/syncRows';
import { deleteDayType } from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-20T12:30:00.000Z');
const RICE: EntryFood = { id: 'riso', name: 'Riso', state: 'raw', baseUnit: 'g', nutrients: [] };

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

async function plannedRice(user = USER, typeIndex = 0) {
  const slots = await ensureMealSlots(db, user, NOW);
  const types = await trainingAndRest(db, user, NOW);
  const item = await addPlanItem(db, {
    userId: user,
    dayTypeId: types[typeIndex]!.id,
    mealSlotId: slots[2]!.id,
    food: RICE,
    quantity: 80,
    now: NOW,
  });
  return { item, types, slots };
}

const stored = () =>
  db.getAllAsync<{ user_id: string; value: string }>(
    "SELECT user_id, value FROM user_setting WHERE key = 'plan_foods'",
  );

describe('alimenti nel piano (RF-130)', () => {
  it('sono spenti finché non si accendono', async () => {
    await trainingAndRest(db, USER, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: false, hasItems: false });
    await setPlanFoods(db, USER, true, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: true, hasItems: false });
    expect(await planFoods(db, OTHER)).toEqual({ enabled: false, hasItems: false });
  });

  it('chi ha già alimenti nel piano li trova accesi, senza averlo scelto', async () => {
    const { slots } = await plannedRice();
    expect(await planFoods(db, USER)).toEqual({ enabled: true, hasItems: true });
    expect(await planFoods(db, OTHER)).toEqual({ enabled: false, hasItems: false });
    // Anche se il loro pasto è archiviato: tornano quando si ripristina.
    await archiveMealSlot(db, USER, slots[2]!.id, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: true, hasItems: true });
    expect(await stored()).toEqual([]);
  });

  it("spegnerli non elimina niente: restano nell'export e tornano riaccendendo", async () => {
    const { item, types } = await plannedRice();
    await setPlanFoods(db, USER, false, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: false, hasItems: true });

    const { tables } = await exportPersonalData(db, USER, NOW);
    expect(tables.plan_item?.map((row) => row.id)).toEqual([item.id]);
    expect(tables.user_setting).toMatchObject([{ key: 'plan_foods', value: 'false' }]);

    await setPlanFoods(db, USER, true, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: true, hasItems: true });
    expect((await planFor(db, USER, types[0]!.id)).map((found) => found.id)).toEqual([item.id]);
  });

  it("togliere l'ultimo alimento non li spegne da soli", async () => {
    const { item } = await plannedRice();
    await deletePlanItem(db, USER, item.id, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: true, hasItems: false });
  });

  it('eliminare il tipo di giornata che li aveva non li spegne da soli', async () => {
    const { types } = await plannedRice(USER, 1);
    await deleteDayType(db, USER, types[1]!.id, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: true, hasItems: false });
  });

  it('togliere un alimento da spenti li lascia spenti, e senza alimenti non si scrive niente', async () => {
    const { item } = await plannedRice();
    await setPlanFoods(db, USER, false, NOW);
    await deletePlanItem(db, USER, item.id, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: false, hasItems: false });

    const types = await trainingAndRest(db, OTHER, NOW);
    await deleteDayType(db, OTHER, types[1]!.id, NOW);
    expect(await stored()).toEqual([{ user_id: USER, value: 'false' }]);
  });

  it('la scelta implicita perde contro una vera, anche fatta prima su un altro telefono', async () => {
    const { item } = await plannedRice();
    await deletePlanItem(db, USER, item.id, NOW);
    expect((await planFoods(db, USER)).enabled).toBe(true);
    const pending = await db.getFirstAsync<{ queued_at: string }>(
      "SELECT queued_at FROM sync_outbox WHERE row_key = '[\"plan_foods\"]'",
    );
    expect(pending?.queued_at).toMatch(/^20/);

    // Ieri, sull'altro telefono, l'utente li aveva spenti: arriva adesso.
    const row = {
      user_id: USER,
      key: 'plan_foods',
      value: 'false',
      updated_at: '2026-12-19T08:00:00.000Z',
    };
    await withApplying(db, async (txn) => {
      await applyRows(txn, USER, [{ table: 'user_setting', row }], { now: NOW });
    });
    expect((await planFoods(db, USER)).enabled).toBe(false);
  });

  it('la scelta implicita ha un istante valido sul filo, e una vera la sostituisce', async () => {
    const { item } = await plannedRice();
    await deletePlanItem(db, USER, item.id, NOW);
    expect(await readWireRow(db, USER, 'user_setting', '["plan_foods"]')).toEqual({
      user_id: USER,
      key: 'plan_foods',
      value: 'true',
      updated_at: new Date(0).toISOString(),
    });
    await setPlanFoods(db, USER, false, NOW);
    expect(await planFoods(db, USER)).toEqual({ enabled: false, hasItems: false });
  });

  it('un valore rovinato vale come nessuna scelta', async () => {
    await db.runAsync(
      "INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'plan_foods', 'forse', ?)",
      USER,
      NOW.toISOString(),
    );
    expect((await planFoods(db, USER)).enabled).toBe(false);
    await plannedRice();
    expect((await planFoods(db, USER)).enabled).toBe(true);
  });

  it('va in coda per la sincronizzazione', async () => {
    await setPlanFoods(db, USER, true, NOW);
    const rows = await db.getAllAsync(
      "SELECT row_key FROM sync_outbox WHERE user_id = ? AND table_name = 'user_setting'",
      USER,
    );
    expect(rows).toEqual([{ row_key: '["plan_foods"]' }]);
  });
});
