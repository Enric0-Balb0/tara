import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays } from '@/domain/diary';
import type { Amount } from '@/domain/pieces';

import { getFood, replaceCatalog } from './catalogStore';
import { addEntry, deleteEntry, type EntryFood, ensureMealSlots, entriesForDay } from './diaryStore';
import { createFood, deleteFood } from './foodsStore';
import { mealHistory, mealMenus } from './mealMenuStore';
import { savePieceWeight } from './piecesStore';
import { addPlanItem, pendingPlan } from './planStore';
import { createRecipe } from './recipesStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { type DayType, dayTypeFor, setDayType, writeDayType } from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { snapshotText } from './testing/snapshot';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-23T12:30:00.000Z');
const DAY = '2026-12-23';
const YESTERDAY = '2026-12-22';
/** Un generico del catalogo di prova: 48 kcal per 100 g. */
const EGG = 'albume-crudo';

let db: SqlDatabase;
let lunch: string;
let dinner: string;
let training: DayType;
let rest: DayType;
let minute = 0;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
  await replaceCatalog(db, snapshotText(), { etag: null, syncedAt: NOW.toISOString() });
  const slots = await ensureMealSlots(db, USER, NOW);
  lunch = slots.find((slot) => slot.name === 'Pranzo')!.id;
  dinner = slots.find((slot) => slot.name === 'Cena')!.id;
  [training, rest] = (await trainingAndRest(db, USER, NOW)) as [DayType, DayType];
  minute = 0;
});

const food = (name: string, kcal = 100, userId = USER) =>
  createFood(
    db,
    userId,
    {
      name,
      brand: null,
      state: 'raw',
      baseUnit: 'g',
      values: { energy_kcal: kcal, protein_g: 10, carbs_g: 10, fat_g: 1 },
    },
    NOW,
  );

/** Registra come fa la scheda, con i valori di adesso; ogni voce un minuto dopo l'altra. */
async function log(
  date: string,
  foodId: string,
  amount: number | Amount = 100,
  slot = lunch,
  userId = USER,
) {
  minute += 1;
  return addEntry(db, {
    userId,
    date,
    mealSlotId: slot,
    food: (await getFood(db, foodId))!,
    ...(typeof amount === 'number' ? { quantity: amount } : amount),
    now: new Date(NOW.getTime() + minute * 60_000),
  });
}

/** I menù dei pasti come li legge Oggi per `date`. */
async function menus(date = DAY, pending: Awaited<ReturnType<typeof pendingPlan>> = []) {
  return mealMenus(db, {
    userId: USER,
    date,
    history: await mealHistory(db, USER, date),
    entries: await entriesForDay(db, USER, date),
    pending,
    typeId: await dayTypeFor(db, USER, date),
    withTypes: true,
  });
}

const names = (menu: { habits: { foodName: string }[] } | undefined) =>
  menu?.habits.map((habit) => habit.foodName);

describe('gli abituali di un pasto', () => {
  it('quelli di quel pasto nei 14 giorni prima, con l’ultima quantità e i valori di adesso', async () => {
    const rice = await food('Riso', 350);
    const oil = await food('Olio', 900);
    await log(addDays(DAY, -15), oil);
    await log(addDays(DAY, -14), rice, 80);
    await log(YESTERDAY, rice, 90);
    await log(YESTERDAY, oil, 10, dinner);
    // Oggi e i giorni dopo non contano.
    await log(DAY, oil, 20, dinner);
    await log(addDays(DAY, 1), oil);

    const found = await menus();
    expect(found[lunch]?.habits).toEqual([
      expect.objectContaining({
        foodId: rice,
        foodName: 'Riso',
        quantity: 90,
        pieces: null,
        unit: 'g',
        per100: { energy_kcal: 350, protein_g: 10, carbs_g: 10, fat_g: 1 },
      }),
    ]);
    // L'olio oggi è già a cena, e ieri non c'era altro: niente da proporre, niente menù.
    expect(found[dinner]).toBeUndefined();
  });

  it('guarda i 14 giorni prima di quello in vista, non di oggi', async () => {
    const rice = await food('Riso');
    await log('2026-11-30', rice);
    expect(names((await menus('2026-12-01'))[lunch])).toEqual(['Riso']);
    expect(await menus()).toEqual({});
  });

  it('non propone alimenti eliminati, non scaricati, previsti o di un altro utente', async () => {
    const cake = await food('Torta');
    const rice = await food('Riso');
    await log(YESTERDAY, cake);
    await log(YESTERDAY, rice);
    await log(YESTERDAY, EGG);
    await deleteFood(db, USER, cake, NOW);
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: training.id,
      mealSlotId: lunch,
      food: (await getFood(db, rice))!,
      quantity: 80,
      now: NOW,
    });
    const pending = await pendingPlan(db, USER, DAY, training.id);
    expect(names((await menus(DAY, pending))[lunch])).toEqual(["Albume d'uovo"]);

    // Il catalogo si sta scaricando di nuovo: l'albume non c'è ancora.
    await db.runAsync('PRAGMA foreign_keys = OFF');
    await db.runAsync('DELETE FROM nutrient_value WHERE food_id = ?', EGG);
    await db.runAsync('DELETE FROM food WHERE id = ?', EGG);
    expect(names((await menus())[lunch])).toEqual(['Riso']);
  });

  it('non conta voci eliminate, di un pasto archiviato o di un altro utente', async () => {
    const rice = await food('Riso');
    const removed = await log(YESTERDAY, rice);
    await deleteEntry(db, USER, removed.id, NOW);
    const theirs = (await ensureMealSlots(db, OTHER, NOW)).find((slot) => slot.name === 'Pranzo')!;
    await log(YESTERDAY, EGG, 100, theirs.id, OTHER);
    await log(YESTERDAY, rice, 100, dinner);
    await db.runAsync('UPDATE meal_slot SET archived_at = ? WHERE id = ?', DAY, dinner);
    expect(await menus()).toEqual({});
  });

  it('a pezzi se il pezzo pesa ancora uguale, altrimenti con i grammi di allora', async () => {
    const eggs: Amount = { quantity: 120, pieces: { count: 2, name: 'uovo' } };
    await savePieceWeight(db, USER, EGG, { grams: 60, name: 'uovo' }, NOW);
    await log(YESTERDAY, EGG, eggs);
    expect((await menus())[lunch]?.habits[0]).toMatchObject({
      ...eggs,
      piece: { kind: 'free', weight: { grams: 60, name: 'uovo' } },
    });
    await savePieceWeight(db, USER, EGG, { grams: 55, name: 'uovo' }, NOW);
    expect((await menus())[lunch]?.habits[0]).toMatchObject({ quantity: 120, pieces: null });
  });

  it('di una ricetta sa la porzione e il peso intero, per il foglio', async () => {
    const recipe = await createRecipe(
      db,
      USER,
      {
        name: 'Frittata',
        yield: { mode: 'portions', portions: 2 },
        items: [{ foodId: EGG, gramsRaw: 200 }],
      },
      NOW,
    );
    await log(YESTERDAY, recipe, { quantity: 100, pieces: { count: 1, name: 'porzione' } });
    expect((await menus())[lunch]?.habits[0]).toMatchObject({
      pieces: { count: 1, name: 'porzione' },
      piece: { kind: 'fixed', weight: { grams: 100, name: 'porzione' } },
      recipeWeightG: 200,
    });
  });
});

describe('i giorni da cui ripetere un pasto', () => {
  it('ieri, l’ultimo dello stesso tipo, il più recente, con il tipo e le kcal di allora', async () => {
    const rice = await food('Riso', 350);
    for (const [back, type] of [
      [1, rest],
      [2, rest],
      [3, rest],
      [4, training],
      [5, training],
    ] as const) {
      await log(addDays(DAY, -back), rice, 100);
      await setDayType(db, USER, addDays(DAY, -back), type.id, NOW);
    }
    await setDayType(db, USER, DAY, training.id, NOW);
    const days = (await menus())[lunch]?.days ?? [];
    expect(days.map((day) => [day.date, day.typeId])).toEqual([
      [addDays(DAY, -1), rest.id],
      [addDays(DAY, -4), training.id],
      [addDays(DAY, -2), rest.id],
    ]);
    expect(days[0]?.entries).toMatchObject([{ foodName: 'Riso', quantity: 100, kcal: 350 }]);
  });

  it('un alimento eliminato si copia lo stesso; con alimenti previsti nessun giorno', async () => {
    const cake = await food('Torta');
    const { id } = await log(YESTERDAY, cake);
    await deleteFood(db, USER, cake, NOW);
    expect((await menus())[lunch]).toMatchObject({
      habits: [],
      days: [{ date: YESTERDAY, entries: [{ id, foodName: 'Torta' }] }],
    });
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: training.id,
      mealSlotId: lunch,
      food: (await getFood(db, EGG))!,
      quantity: 200,
      now: NOW,
    });
    expect(await menus(DAY, await pendingPlan(db, USER, DAY, training.id))).toEqual({});
  });
});

describe('su un diario di un anno', () => {
  /** Una quarantina di valori per voce, come un alimento del catalogo. */
  const others = Array.from({ length: 40 }, (_, index) => ({
    code: `nutriente_${index}`,
    amountPer100: index + 0.123,
    provenance: 'reference',
    confidence: 0.9,
  }));

  async function year() {
    const slots = await ensureMealSlots(db, USER, NOW);
    const foods: EntryFood[] = [];
    for (let index = 0; index < 30; index++) {
      const found = (await getFood(db, await food(`Alimento ${index}`)))!;
      foods.push({ ...found, nutrients: [...found.nutrients, ...others] });
    }
    await db.withTransactionAsync(async (txn) => {
      for (let day = 1; day <= 365; day++) {
        const date = addDays(DAY, -day);
        await writeDayType(txn, USER, date, day % 3 === 0 ? rest.id : training.id, NOW);
        for (let n = 0; n < 20; n++) {
          await addEntry(txn, {
            userId: USER,
            date,
            mealSlotId: slots[n % slots.length]!.id,
            food: foods[(n * 7 + day) % foods.length]!,
            quantity: 100 + n,
            now: new Date(NOW.getTime() - day * 86_400_000 + n * 60_000),
          });
        }
      }
    });
  }

  it('legge solo i 14 giorni, con sei query in poco tempo', async () => {
    await year();
    const typeId = await dayTypeFor(db, USER, DAY);
    const read = vi.spyOn(db, 'getAllAsync');
    const first = vi.spyOn(db, 'getFirstAsync');
    const start = performance.now();
    const history = await mealHistory(db, USER, DAY);
    const found = await mealMenus(db, {
      userId: USER,
      date: DAY,
      history,
      entries: [],
      pending: [],
      typeId,
      withTypes: true,
    });
    const elapsed = performance.now() - start;
    expect(history).toHaveLength(14 * 20);
    expect(Object.keys(found)).toHaveLength(5);
    expect(read.mock.calls.length + first.mock.calls.length).toBe(6);
    // Largo apposta, come per i traguardi: serve ad accorgersi di una lettura che cresce.
    expect(elapsed).toBeLessThan(100);

    // Per data, con l'indice che c'è già: il resto dell'anno non si legge.
    const [source, ...params] = read.mock.calls[0]!;
    const plan = await db.getAllAsync<{ detail: string }>(`EXPLAIN QUERY PLAN ${source}`, ...params);
    expect(plan.map((step) => step.detail).join('\n')).toMatch(
      /SEARCH e USING INDEX diary_entry_day \(user_id=\? AND date>\? AND date<\?\)/,
    );
  });

  it('senza voci nei giorni prima fa una lettura sola', async () => {
    const read = vi.spyOn(db, 'getAllAsync');
    const history = await mealHistory(db, USER, DAY);
    const input = { userId: USER, date: DAY, history, entries: [], pending: [] };
    expect(await mealMenus(db, { ...input, typeId: training.id, withTypes: true })).toEqual({});
    expect(read).toHaveBeenCalledTimes(1);
  });
});
