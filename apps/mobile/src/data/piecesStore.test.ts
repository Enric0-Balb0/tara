import { beforeEach, describe, expect, it } from 'vitest';

import type { Amount } from '@/domain/pieces';

import { getFood, replaceCatalog } from './catalogStore';
import { addDayType } from './targetsStore';
import {
  addEntry,
  deleteEntry,
  ensureMealSlots,
  entriesForDay,
  lastAmounts,
  updateEntryQuantity,
} from './diaryStore';
import { createFood, deleteFood, type PersonalFoodInput } from './foodsStore';
import { lastUse, pieceRules, savePieceWeight } from './piecesStore';
import { addPlanItem, confirmPlanItem, pendingPlan, planFor, updatePlanQuantity } from './planStore';
import { exportPersonalData } from './account/privacyStore';
import { copyEntries, recentFoods } from './quickStore';
import {
  createRecipe,
  deleteRecipe,
  duplicateRecipe,
  recipeDetail,
  setCookedWeight,
  updateRecipe,
} from './recipesStore';
import {
  logSavedMeal,
  saveMealFromDiary,
  savedMealItems,
  updateSavedMealItem,
} from './savedMealsStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { queuedKeys } from './sync/syncOutbox';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { snapshotText } from './testing/snapshot';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-20T12:30:00.000Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const DAY = '2026-12-20';
const NEXT = '2026-12-21';
/** Un generico del catalogo di prova. */
const EGG = 'albume-crudo';

const eggs = (count: number, quantity = count * 60): Amount => ({
  quantity,
  pieces: { count, name: 'uovo' },
});
const grams = (quantity: number): Amount => ({ quantity, pieces: null });
const amountsOf = (list: readonly Amount[]) =>
  list.map(({ quantity, pieces }) => ({ quantity, pieces }));

const YOGURT: PersonalFoodInput = {
  name: 'Yogurt',
  brand: null,
  state: 'not_applicable',
  baseUnit: 'g',
  values: { energy_kcal: 60, protein_g: 10, carbs_g: 4, fat_g: 0 },
  serving: { grams: 170, name: 'vasetto' },
};

let db: SqlDatabase;
let breakfast: string;
let lunch: string;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
  await replaceCatalog(db, snapshotText(), { etag: null, syncedAt: NOW.toISOString() });
  const slots = await ensureMealSlots(db, USER, NOW);
  breakfast = slots[0]!.id;
  lunch = slots[2]!.id;
});

async function log(amount: Amount, at = NOW, slot = breakfast, foodId = EGG) {
  const food = await getFood(db, foodId);
  return addEntry(db, {
    userId: USER,
    date: DAY,
    mealSlotId: slot,
    food: food!,
    ...amount,
    now: at,
  });
}

async function plan(amount: Amount, at = NOW) {
  const type = await addDayType(db, USER, 'Allenamento', NOW);
  const item = await addPlanItem(db, {
    userId: USER,
    dayTypeId: type.id,
    mealSlotId: breakfast,
    food: (await getFood(db, EGG))!,
    ...amount,
    now: at,
  });
  return { type, item };
}

const pancake = (amount: Amount, foodId = EGG) => ({
  name: 'Pancake',
  yield: { mode: 'portions' as const, portions: 4 },
  items: [{ foodId, gramsRaw: amount.quantity, pieces: amount.pieces }],
});

describe('peso di un pezzo', () => {
  const ruleFor = async (foodId: string, user = USER) =>
    (await pieceRules(db, user, [foodId]))[foodId];

  it('di un generico non si sa, finché non lo si dice; poi sta nelle impostazioni', async () => {
    expect(await ruleFor(EGG)).toEqual({ kind: 'free', weight: null });
    await savePieceWeight(db, USER, EGG, { grams: 60, name: 'uovo' }, NOW);
    expect(await ruleFor(EGG)).toEqual({ kind: 'free', weight: { grams: 60, name: 'uovo' } });
    expect(
      await db.getAllAsync('SELECT user_id, key, value FROM user_setting WHERE key LIKE ?', 'piece:%'),
    ).toEqual([{ user_id: USER, key: `piece:${EGG}`, value: '{"g":60,"name":"uovo"}' }]);
    expect((await queuedKeys(db, USER, 'user_setting')).map((k) => k.rowKey)).toEqual([
      JSON.stringify([`piece:${EGG}`]),
    ]);

    await savePieceWeight(db, USER, EGG, { grams: 55, name: null }, later(1));
    expect(await ruleFor(EGG)).toEqual({ kind: 'free', weight: { grams: 55, name: null } });
    // È dell'utente: un altro non lo vede.
    expect(await ruleFor(EGG, OTHER)).toEqual({ kind: 'free', weight: null });
  });

  it('un valore illeggibile nelle impostazioni vale come assente', async () => {
    await db.runAsync(
      "INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, 'boh', 'x')",
      USER,
      `piece:${EGG}`,
    );
    expect(await ruleFor(EGG)).toEqual({ kind: 'free', weight: null });
  });

  it('di un alimento personale è la porzione dichiarata', async () => {
    const yogurt = await createFood(db, USER, YOGURT, NOW);
    expect(await ruleFor(yogurt)).toEqual({
      kind: 'free',
      weight: { grams: 170, name: 'vasetto' },
    });
    await savePieceWeight(db, USER, yogurt, { grams: 125, name: null }, later(1));
    expect((await getFood(db, yogurt))?.serving).toEqual({ grams: 125, name: null });
    expect(await queuedKeys(db, USER, 'user_setting')).toEqual([]);
  });

  it('di una ricetta a porzioni è la porzione, calcolata e non modificabile', async () => {
    const id = await createRecipe(db, USER, pancake(grams(240)), NOW);
    const rule = { kind: 'fixed', weight: { grams: 60, name: 'porzione' } };
    expect(await ruleFor(id)).toEqual(rule);
    await savePieceWeight(db, USER, id, { grams: 99, name: 'fetta' }, later(1));
    expect(await ruleFor(id)).toEqual(rule);
    expect(await queuedKeys(db, USER, 'user_setting')).toEqual([]);
  });

  it('riscrivere lo stesso peso non tocca niente: né la riga né la coda', async () => {
    const biscuit = { ...YOGURT, name: 'Biscotto', serving: { grams: 12.5, name: 'biscotto' } };
    const id = await createFood(db, USER, biscuit, NOW);
    await savePieceWeight(db, USER, EGG, { grams: 60, name: 'uovo' }, NOW);
    await db.runAsync('DELETE FROM sync_outbox');

    await savePieceWeight(db, USER, id, { grams: 12.5, name: 'biscotto' }, later(1));
    await savePieceWeight(db, USER, EGG, { grams: 60, name: 'uovo' }, later(1));

    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
    expect(
      await db.getAllAsync(
        `SELECT updated_at FROM food WHERE id = ?
         UNION ALL SELECT updated_at FROM user_setting WHERE key = ?`,
        id,
        `piece:${EGG}`,
      ),
    ).toEqual([{ updated_at: NOW.toISOString() }, { updated_at: NOW.toISOString() }]);
  });

  it('una ricetta con la resa a peso non si conta a pezzi', async () => {
    const id = await createRecipe(
      db,
      USER,
      { ...pancake(grams(240)), yield: { mode: 'weight', cookedWeightG: 200 } },
      NOW,
    );
    expect(await ruleFor(id)).toEqual({ kind: 'none', weight: null });
  });

  it('un alimento personale eliminato non cambia e non finisce nelle impostazioni', async () => {
    const yogurt = await createFood(db, USER, YOGURT, NOW);
    await deleteFood(db, USER, yogurt, later(1));
    await savePieceWeight(db, USER, yogurt, { grams: 1, name: null }, later(2));
    expect(await ruleFor(yogurt)).toEqual({
      kind: 'free',
      weight: { grams: 170, name: 'vasetto' },
    });
    expect(await queuedKeys(db, USER, 'user_setting')).toEqual([]);
  });

  it('risponde per tutti gli alimenti chiesti, anche uno che non c’è', async () => {
    expect(await pieceRules(db, USER, [])).toEqual({});
    expect(Object.keys(await pieceRules(db, USER, [EGG, EGG, 'sparito'])).sort()).toEqual([
      EGG,
      'sparito',
    ]);
  });
});

describe('i pezzi nelle voci', () => {
  it('diario: si salvano, si rileggono e restano quando cambia il peso di un pezzo', async () => {
    const entry = await log(eggs(1.5));
    expect(entry).toMatchObject(eggs(1.5));
    await savePieceWeight(db, USER, EGG, { grams: 70, name: 'uovo' }, later(1));
    expect(amountsOf(await entriesForDay(db, USER, DAY))).toEqual([eggs(1.5)]);
  });

  it('diario: cambiare i grammi senza pezzi toglie i pezzi di prima', async () => {
    const entry = await log(eggs(2));
    await updateEntryQuantity(db, USER, entry.id, eggs(3), later(1));
    expect(amountsOf(await entriesForDay(db, USER, DAY))).toEqual([eggs(3)]);
    await updateEntryQuantity(db, USER, entry.id, { quantity: 200 }, later(2));
    expect(amountsOf(await entriesForDay(db, USER, DAY))).toEqual([grams(200)]);
  });

  it('piano: si salvano e si cambiano', async () => {
    const { type, item } = await plan(eggs(2));
    expect(item).toMatchObject(eggs(2));
    await updatePlanQuantity(db, USER, item.id, eggs(3), later(1));
    expect(amountsOf(await planFor(db, USER, type.id))).toEqual([eggs(3)]);
    await updatePlanQuantity(db, USER, item.id, { quantity: 100 }, later(2));
    expect(amountsOf(await planFor(db, USER, type.id))).toEqual([grams(100)]);
  });

  it("l'export del telefono li porta con sé", async () => {
    await log(eggs(2));
    const { tables } = await exportPersonalData(db, USER, NOW);
    expect(tables.diary_entry).toEqual([
      expect.objectContaining({ quantity: 120, pieces: 2, piece_name: 'uovo' }),
    ]);
  });
});

describe('ogni copia porta con sé i pezzi', () => {
  it('conferma dal piano: quelli del piano, o quelli scelti', async () => {
    const { type, item } = await plan(eggs(2));
    const [pending] = await pendingPlan(db, USER, DAY, type.id);
    expect(pending).toMatchObject(eggs(2));
    const confirmed = await confirmPlanItem(db, { userId: USER, date: DAY, item, now: later(1) });
    expect(confirmed).toMatchObject(eggs(2));
    const one = { userId: USER, date: NEXT, item, now: later(2) };
    expect(await confirmPlanItem(db, { ...one, amount: eggs(3) })).toMatchObject(eggs(3));
    const other = { ...one, date: '2026-12-22', amount: grams(90) };
    expect(await confirmPlanItem(db, other)).toMatchObject(grams(90));
  });

  it('salva pasto da diario, poi registra il pasto salvato', async () => {
    await log(eggs(2), later(0));
    await log(grams(50), later(1));
    const meal = { userId: USER, name: 'Colazione', date: DAY, mealSlotId: breakfast, now: NOW };
    const id = (await saveMealFromDiary(db, meal))!;
    const items = await savedMealItems(db, USER, id);
    expect(amountsOf(items)).toEqual([eggs(2), grams(50)]);

    const into = { userId: USER, savedMealId: id, mealSlotId: lunch, now: later(5) };
    await logSavedMeal(db, { ...into, date: NEXT, amounts: {} });
    expect(amountsOf(await entriesForDay(db, USER, NEXT))).toEqual([eggs(2), grams(50)]);

    // Cambiata solo per questa registrazione: in grammi, o a pezzi.
    const amounts = { [items[0]!.id]: grams(130), [items[1]!.id]: eggs(1) };
    await logSavedMeal(db, { ...into, date: '2026-12-22', amounts });
    expect(amountsOf(await entriesForDay(db, USER, '2026-12-22'))).toEqual([grams(130), eggs(1)]);

    await updateSavedMealItem(db, USER, items[0]!.id, { quantity: 100 }, later(6));
    expect(amountsOf(await savedMealItems(db, USER, id))).toEqual([grams(100), grams(50)]);
  });

  it('copia da un altro giorno', async () => {
    await log(eggs(2));
    await copyEntries(db, { userId: USER, fromDate: DAY, toDate: NEXT, now: later(1) });
    expect(amountsOf(await entriesForDay(db, USER, NEXT))).toEqual([eggs(2)]);
  });

  it('"Ultima volta" nel pasto e nei recenti', async () => {
    await log(grams(100), later(0));
    await log(eggs(2), later(1), lunch);
    expect(await lastAmounts(db, USER, EGG)).toEqual([
      { mealSlotId: lunch, amount: eggs(2) },
      { mealSlotId: breakfast, amount: grams(100) },
    ]);
    expect((await recentFoods(db, USER, 5)).map((food) => food.last)).toEqual([eggs(2)]);
  });

  it('ricetta: creata, modificata, duplicata; il peso da cotto non tocca gli ingredienti', async () => {
    const ingredients = async (id: string) =>
      (await recipeDetail(db, USER, id))!.items.map(({ gramsRaw, pieces }) => ({
        quantity: gramsRaw,
        pieces,
      }));
    const id = await createRecipe(db, USER, pancake(eggs(4)), NOW);
    expect(await ingredients(id)).toEqual([eggs(4)]);
    const copy = (await duplicateRecipe(db, USER, id, later(1)))!;
    expect(await ingredients(copy)).toEqual([eggs(4)]);

    const weighed = { ...pancake(eggs(3)), yield: { mode: 'weight' as const, cookedWeightG: 150 } };
    await updateRecipe(db, USER, id, weighed, later(2));
    await setCookedWeight(db, USER, id, 140, later(3));
    expect(await ingredients(id)).toEqual([eggs(3)]);
    expect(await ingredients(copy)).toEqual([eggs(4)]);
  });
});

it("piano e ricette non sono un'ultima quantità (RF-42)", async () => {
  await plan(eggs(3), later(0));
  await createRecipe(db, USER, pancake(grams(200)), later(1));
  expect(await lastAmounts(db, USER, EGG)).toEqual([]);
});

describe('lastUse: in quale unità aprire il foglio', () => {
  it('null per un alimento mai usato, o usato solo da un altro', async () => {
    await log(eggs(2));
    expect(await lastUse(db, USER, 'caffe-espresso')).toBeNull();
    expect(await lastUse(db, OTHER, EGG)).toBeNull();
  });

  it("vince l'ultima scrittura, in qualunque pasto o nel piano", async () => {
    const entry = await log(eggs(2), later(0));
    await log(grams(100), later(1), lunch);
    expect(await lastUse(db, USER, EGG)).toEqual(grams(100));
    await plan(eggs(3), later(2));
    expect(await lastUse(db, USER, EGG)).toEqual(eggs(3));
    // Anche una modifica è un uso.
    await updateEntryQuantity(db, USER, entry.id, { quantity: 70 }, later(3));
    expect(await lastUse(db, USER, EGG)).toEqual(grams(70));
    await deleteEntry(db, USER, entry.id, later(4));
    expect(await lastUse(db, USER, EGG)).toEqual(eggs(3));
  });

  it('una ricetta salvata dopo non decide, se l’alimento è già nel diario', async () => {
    const id = await createRecipe(db, USER, pancake(grams(200)), later(5));
    expect(await lastUse(db, USER, EGG)).toEqual(grams(200));
    await log(eggs(2), later(0));
    await updateRecipe(db, USER, id, pancake(grams(200)), later(6));
    expect(await lastUse(db, USER, EGG)).toEqual(eggs(2));
    await deleteRecipe(db, USER, id, later(7));
    expect(await lastUse(db, USER, EGG)).toEqual(eggs(2));
  });
});
