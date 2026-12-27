import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TRACK_KEYS, trackProgress } from '@/domain/achievements';
import { addDays, toLocalDate, totals } from '@/domain/diary';
import { type GoalText, macroGoal, waterGoal } from '@/domain/goalDisplay';

import { achievementDates, newMilestones, stillReached } from './achievementsStore';
import { changeAppearance, savedPersonalization } from './appearanceStore';
import { grantConsent } from './account/consentStore';
import {
  addEntry,
  deleteEntry,
  type EntryFood,
  ensureMealSlots,
  entriesForDay,
  type MealSlot,
  updateEntryQuantity,
} from './diaryStore';
import { addMealSlot } from './mealSlotsStore';
import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import { skipSetup } from './profileStore';
import { createRecipe, deleteRecipe } from './recipesStore';
import { createSavedMeal, deleteSavedMeal, renameSavedMeal } from './savedMealsStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { applyRows, withApplying } from './sync/syncApply';
import { deviceId } from './sync/syncOutbox';
import {
  type DayType,
  dayTypeFor,
  deleteDayType,
  setDayType,
  setTarget,
  targetOn,
  writeDayType,
} from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { addWater, setWaterTarget, undoLastWater, waterOn, waterTarget } from './waterStore';
import { deleteWeight, setWeight } from './weightStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-20T12:30:00.000Z');
const TODAY = '2026-12-20';
const START = '2026-01-01';
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const TARGET = { kcal: 2800, protein_g: 200, carbs_g: 300, fat_g: 70 };

/** Un alimento con `protein` grammi per 100; null: valore non noto. */
const food = (id: string, protein: number | null): EntryFood => ({
  id,
  name: id,
  state: 'raw',
  baseUnit: 'g',
  nutrients:
    protein === null
      ? []
      : [{ code: 'protein_g', amountPer100: protein, provenance: 'reference', confidence: 1 }],
});
const WHEY = food('whey', 100);
const UNKNOWN = food('ignoto', null);

let db: SqlDatabase;
let slots: MealSlot[];
let training: DayType;
let rest: DayType;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
  // Il primo accesso guidato è già passato.
  await skipSetup(db, USER, NOW);
  slots = await ensureMealSlots(db, USER, NOW);
  const types = await trainingAndRest(db, USER, NOW);
  training = types[0]!;
  rest = types[1]!;
});

const log = (
  date: string,
  item: EntryFood,
  quantity: number,
  now = NOW,
  slot = slots[0]!,
  conn = db,
) =>
  addEntry(conn, {
    userId: USER,
    date,
    mealSlotId: slot.id,
    food: item,
    quantity,
    now,
  });

const read = (today = TODAY, user = USER) => achievementDates(db, user, today);

const dayRange = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => addDays(from, index));

describe('giornate registrate', () => {
  it('conta ogni giornata con almeno una voce una volta sola, in ordine di data', async () => {
    await log('2026-12-10', WHEY, 10);
    await log('2026-12-10', WHEY, 20);
    await log('2026-12-02', UNKNOWN, 5);
    expect((await read()).diary).toEqual(['2026-12-02', '2026-12-10']);
  });

  it('non conta voci eliminate, di un pasto eliminato, di un altro utente o di un giorno futuro', async () => {
    const gone = await log('2026-12-10', WHEY, 10);
    await deleteEntry(db, USER, gone.id, NOW);
    const snack = await addMealSlot(db, USER, 'Snack', null, NOW);
    await log('2026-12-11', WHEY, 10, NOW, snack);
    await db.runAsync('UPDATE meal_slot SET deleted_at = ? WHERE id = ?', 'x', snack.id);
    await log('2026-12-21', WHEY, 10);
    expect((await read()).diary).toEqual([]);
    // Il giorno preparato in anticipo conta quando arriva.
    expect((await read('2026-12-21')).diary).toEqual(['2026-12-21']);
    expect((await read(TODAY, OTHER)).diary).toEqual([]);
  });
});

describe('giornate con il target di proteine', () => {
  it('conta il target valido quel giorno per il tipo di quel giorno (RF-53)', async () => {
    await setTarget(db, USER, training.id, '2026-12-01', TARGET, NOW);
    await setTarget(db, USER, training.id, '2026-12-10', { ...TARGET, protein_g: 250 }, NOW);
    await setTarget(db, USER, rest.id, '2026-12-01', { ...TARGET, protein_g: 150 }, NOW);
    await log('2026-11-30', WHEY, 400); // prima di ogni target
    await log('2026-12-05', WHEY, 200); // esatto
    await log('2026-12-06', WHEY, 199);
    await log('2026-12-11', WHEY, 200); // il target era salito
    await log('2026-12-12', WHEY, 160);
    await setDayType(db, USER, '2026-12-12', rest.id, NOW);
    expect((await read()).protein).toEqual(['2026-12-05', '2026-12-12']);
  });

  it('senza un target di proteine, o con zero, non conta', async () => {
    await setTarget(db, USER, training.id, START, { ...TARGET, protein_g: null }, NOW);
    await setTarget(db, USER, rest.id, START, { ...TARGET, protein_g: 0 }, NOW);
    await log('2026-12-05', WHEY, 300);
    await log('2026-12-06', WHEY, 300);
    await setDayType(db, USER, '2026-12-06', rest.id, NOW);
    expect((await read()).protein).toEqual([]);
  });

  it('una voce senza valore rende il totale un minimo: se basta, conta', async () => {
    await setTarget(db, USER, training.id, START, TARGET, NOW);
    await log('2026-12-05', WHEY, 200);
    await log('2026-12-05', UNKNOWN, 100);
    await log('2026-12-06', UNKNOWN, 900);
    expect((await read()).protein).toEqual(['2026-12-05']);
  });

  it('conta quando Oggi non mostra più niente da raggiungere: manca meno di mezzo grammo', async () => {
    await setTarget(db, USER, training.id, START, TARGET, NOW);
    const amounts = [199.4, 199.6, 200, 210];
    const left = amounts.map((amount) => macroGoal('remaining', { amount, incomplete: false }, 200));
    expect(left.map(({ value }) => value)).toEqual(['1', '0', '0', '+10']);
    for (const [index, grams] of amounts.entries()) {
      // In più voci: la somma in virgola mobile ha i suoi resti.
      for (const part of [0.1, 0.2, grams - 0.3]) {
        await log(addDays('2026-12-05', index), WHEY, part);
      }
    }
    expect((await read()).protein).toEqual(['2026-12-06', '2026-12-07', '2026-12-08']);
  });
});

describe('giornate con il target d’acqua', () => {
  it('conta anche i giorni senza voci, con il tipo che mostra Oggi', async () => {
    await setWaterTarget(db, USER, training.id, 3000, NOW);
    await setWaterTarget(db, USER, rest.id, 2000, NOW);
    await addWater(db, USER, '2026-12-05', 1500, NOW);
    await addWater(db, USER, '2026-12-05', 1500, NOW);
    await addWater(db, USER, '2026-12-06', 2000, NOW); // Allenamento, non basta
    await addWater(db, USER, '2026-12-07', 2000, NOW);
    await setDayType(db, USER, '2026-12-07', rest.id, NOW);
    expect((await read()).water).toEqual(['2026-12-05', '2026-12-07']);
  });

  it('conta quando Oggi scrive tutto il target, ai 10 ml', async () => {
    await setWaterTarget(db, USER, training.id, 2000, NOW);
    expect(waterGoal('logged', 6 * 333, 2000)).toMatchObject({ value: '2,0', rest: ' / 2 l' });
    for (let glass = 0; glass < 6; glass++) await addWater(db, USER, '2026-12-05', 333, NOW);
    await addWater(db, USER, '2026-12-06', 1994, NOW);
    await addWater(db, USER, '2026-12-07', 1995, NOW);
    expect((await read()).water).toEqual(['2026-12-05', '2026-12-07']);
  });

  it('senza target, con acqua annullata o in un giorno futuro non conta', async () => {
    await addWater(db, USER, '2026-12-05', 5000, NOW);
    expect((await read()).water).toEqual([]);
    await setWaterTarget(db, USER, training.id, 3000, NOW);
    await addWater(db, USER, '2026-12-21', 5000, NOW);
    expect((await read()).water).toEqual(['2026-12-05']);
    await undoLastWater(db, USER, '2026-12-05', NOW);
    expect((await read()).water).toEqual([]);
  });
});

describe('pesate, ricette e pasti salvati', () => {
  it('conta le pesate con la loro data, qualunque sia il valore', async () => {
    await setWeight(db, USER, '2026-12-03', 90, NOW);
    await setWeight(db, USER, '2026-12-01', 82, NOW);
    await setWeight(db, USER, '2026-12-01', 83, NOW);
    await setWeight(db, USER, '2026-12-02', 82, NOW);
    await deleteWeight(db, USER, '2026-12-02', NOW);
    expect((await read()).weight).toEqual(['2026-12-01', '2026-12-03']);
  });

  it('conta ricette e pasti salvati con il giorno, sul telefono, in cui sono nati', async () => {
    const recipe = {
      name: 'Pancake',
      yield: { mode: 'portions', portions: 1 } as const,
      items: [],
    };
    // Poco prima di mezzanotte in Italia: il giorno è quello del telefono, non quello UTC.
    const late = new Date(2026, 11, 3, 23, 50);
    await createRecipe(db, USER, recipe, late);
    const gone = await createRecipe(db, USER, recipe, NOW);
    await deleteRecipe(db, USER, gone, NOW);
    await createRecipe(db, OTHER, recipe, NOW);
    await createSavedMeal(db, USER, 'Pranzo', [], late);
    await deleteSavedMeal(db, USER, await createSavedMeal(db, USER, 'Cena', [], NOW), NOW);
    const dates = await read();
    expect(dates.recipes).toEqual(['2026-12-03']);
    expect(dates.meals).toEqual(['2026-12-03']);
    expect(dates.recipes[0]).toBe(toLocalDate(late));
  });
});

describe('le regole di Oggi', () => {
  /** Un anno di diario e acqua, con tipi alternati, target che cambiano e un tipo eliminato. */
  async function year(entriesPerDay: number, item = WHEY) {
    const high = (await trainingAndRest(db, USER, NOW))[1]!;
    const steps = [
      [training, START, 180],
      [rest, '2026-02-01', 150],
      [training, '2026-06-01', 220],
    ] as const;
    for (const [type, from, protein] of steps) {
      await setTarget(db, USER, type.id, from, { ...TARGET, protein_g: protein }, NOW);
    }
    await setWaterTarget(db, USER, training.id, 3000, NOW);
    await setWaterTarget(db, USER, high.id, 2500, NOW);
    const dates = dayRange(START, 354);
    await db.withTransactionAsync(async (txn) => {
      for (const [index, date] of dates.entries()) {
        // Un giorno su sette senza tipo assegnato, uno su nove senza voci.
        if (index % 7 !== 0) {
          await writeDayType(txn, USER, date, index % 3 === 0 ? high.id : training.id, NOW);
        }
        if (index % 9 !== 0) {
          for (let n = 0; n < entriesPerDay; n++) {
            const amount = (140 + ((index * 37) % 120)) / entriesPerDay;
            await log(date, item, amount, NOW, slots[n % slots.length], txn);
          }
        }
        await addWater(txn, USER, date, 2000 + ((index * 250) % 1500), NOW);
      }
    });
    return dates;
  }

  /** "Rimanente" non ha più niente da mostrare: "0", "0,0" o quanto c'è in più. */
  const done = ({ value }: GoalText) => /^(\+|0(,0)?$)/.test(value);

  /** Ciò che direbbe Oggi, giorno per giorno. */
  async function asToday(dates: readonly string[]) {
    const found = { diary: [] as string[], protein: [] as string[], water: [] as string[] };
    for (const date of dates) {
      const entries = await entriesForDay(db, USER, date);
      const type = (await dayTypeFor(db, USER, date))!;
      const target = (await targetOn(db, USER, type, date))?.protein_g ?? null;
      const goal = await waterTarget(db, USER, type);
      const protein = macroGoal('remaining', totals(entries).protein_g, target);
      const water = waterGoal('remaining', await waterOn(db, USER, date), goal);
      if (entries.length > 0) found.diary.push(date);
      if (entries.length > 0 && target !== null && done(protein)) found.protein.push(date);
      if (goal !== null && done(water)) found.water.push(date);
    }
    return found;
  }

  it('dà giorno per giorno ciò che direbbe Oggi', async () => {
    const dates = await year(3);
    const expected = await asToday(dates);
    expect(expected.protein.length).toBeGreaterThan(50);
    expect(expected.water.length).toBeGreaterThan(50);
    expect(await read()).toMatchObject(expected);

    // Un tipo eliminato: i suoi giorni prendono quello che dà `dayTypeFor`.
    await deleteDayType(db, USER, rest.id, NOW);
    expect(await read()).toMatchObject(await asToday(dates));
  });

  it('legge un anno con poche query, in poco tempo', async () => {
    // Ogni voce porta la copia dei suoi valori: una quarantina, come un alimento del catalogo.
    const others = Array.from({ length: 40 }, (_, index) => ({
      code: `nutriente_${index}`,
      amountPer100: index + 0.123,
      provenance: 'reference',
      confidence: 0.9,
    }));
    await year(20, { ...WHEY, nutrients: [...others, ...WHEY.nutrients] });
    const spies = [vi.spyOn(db, 'getAllAsync'), vi.spyOn(db, 'getFirstAsync')];
    const start = performance.now();
    await read();
    const elapsed = performance.now() - start;
    const queries = spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
    await newMilestones(db, USER, [TODAY], NOW);
    await log(TODAY, WHEY, 10, later(1));
    const again = performance.now();
    await newMilestones(db, USER, [TODAY], later(2));
    const signal = performance.now() - again;
    // Un giorno su sette non ha un tipo assegnato: lo chiede a `dayTypeFor`, uno alla volta.
    expect(queries).toBeLessThan(130);
    // Largo apposta: serve solo ad accorgersi di una lettura che cresce senza misura.
    expect(elapsed).toBeLessThan(1000);
    expect(signal).toBeLessThan(200);
  });

  it('con un tipo solo non chiede il tipo giorno per giorno', async () => {
    await deleteDayType(db, USER, rest.id, NOW);
    await setWaterTarget(db, USER, training.id, 2000, NOW);
    for (const date of dayRange(START, 200)) await addWater(db, USER, date, 2000, NOW);
    const first = vi.spyOn(db, 'getFirstAsync');
    expect((await read()).water).toHaveLength(200);
    expect(first).not.toHaveBeenCalled();
  });
});

describe('newMilestones: il segnale in Oggi', () => {
  const check = (now: Date, dates: readonly string[] = [TODAY]) =>
    newMilestones(db, USER, dates, now);

  /** Righe arrivate con la sincronizzazione, da un altro telefono. */
  const arrive = (table: string, rows: Record<string, unknown>[], now: Date) =>
    withApplying(db, async (txn) => {
      await applyRows(
        txn,
        USER,
        rows.map((row) => ({ table, row: { user_id: USER, ...row } })),
        { now },
      );
    });
  /** Svuota la coda come dopo un giro di sync: le righe sono di `origin`, vuota se arrivate. */
  const settle = async (origin: string) => {
    await db.runAsync(
      `INSERT INTO sync_row_origin (user_id, table_name, row_key, origin_device)
       SELECT user_id, table_name, row_key, ? FROM sync_outbox WHERE user_id = ?
       ON CONFLICT DO UPDATE SET origin_device = excluded.origin_device`,
      origin,
      USER,
    );
    await db.runAsync('DELETE FROM sync_outbox');
  };
  const weighing = (date: string, at: Date) => ({
    id: `peso-${date}`,
    date,
    kg: 82,
    source: 'manual',
    created_at: at.toISOString(),
    updated_at: at.toISOString(),
    deleted_at: null,
  });

  it('la prima volta non dice niente di ciò che c’era già', async () => {
    for (const date of dayRange('2026-12-01', 8)) await log(date, WHEY, 10);
    expect(await check(later(1))).toEqual([]);
    expect(await check(later(2))).toEqual([]);
  });

  it('dice una soglia raggiunta con una voce appena registrata, una volta sola', async () => {
    expect(await check(NOW)).toEqual([]);
    await log(TODAY, WHEY, 10, later(1));
    expect(await check(later(2))).toEqual([{ track: 'diary', step: 1 }]);
    expect(await check(later(3))).toEqual([]);
    await log(TODAY, WHEY, 10, later(4));
    expect(await check(later(5))).toEqual([]);
  });

  it('cancellare e riregistrare non lo ripete', async () => {
    await check(NOW);
    const entry = await log(TODAY, WHEY, 10, later(1));
    await check(later(2));
    await deleteEntry(db, USER, entry.id, later(3));
    expect(await check(later(4))).toEqual([]);
    await log(TODAY, WHEY, 10, later(5));
    expect(await check(later(6))).toEqual([]);
  });

  it('più traguardi con un gesto solo arrivano insieme', async () => {
    await setTarget(db, USER, training.id, START, TARGET, NOW);
    for (const date of dayRange('2026-12-10', 4)) await log(date, WHEY, 200);
    for (const date of dayRange('2026-12-01', 2)) await log(date, WHEY, 10);
    await check(NOW);
    await log(TODAY, WHEY, 200, later(1));
    expect(await check(later(2))).toEqual([
      { track: 'diary', step: 7 },
      { track: 'protein', step: 5 },
    ]);
  });

  it('una quantità corretta può raggiungere il target di proteine', async () => {
    await setTarget(db, USER, training.id, START, TARGET, NOW);
    for (const date of dayRange('2026-12-10', 4)) await log(date, WHEY, 200);
    const entry = await log(TODAY, WHEY, 150);
    await check(NOW);
    await updateEntryQuantity(db, USER, entry.id, { quantity: 210 }, later(1));
    expect(await check(later(2))).toEqual([{ track: 'protein', step: 5 }]);
  });

  it('una giornata passata registrata adesso vale, se è quella che Oggi mostra', async () => {
    for (const date of dayRange('2026-12-01', 6)) await log(date, WHEY, 10);
    await check(NOW);
    await log('2026-11-02', WHEY, 10, later(1));
    expect(await check(later(2), ['2026-11-02', TODAY])).toEqual([{ track: 'diary', step: 7 }]);
  });

  it('acqua, pesate, ricette e pasti si dicono al ritorno in Oggi, anche dopo l’invio', async () => {
    await setWaterTarget(db, USER, training.id, 2000, NOW);
    for (const date of dayRange('2026-12-10', 4)) await addWater(db, USER, date, 2000, NOW);
    await check(NOW);
    await addWater(db, USER, TODAY, 2000, later(1));
    await setWeight(db, USER, TODAY, 82, later(1));
    await createRecipe(
      db,
      USER,
      { name: 'Pancake', yield: { mode: 'portions', portions: 1 }, items: [] },
      later(1),
    );
    await createSavedMeal(db, USER, 'Pranzo', [], later(1));
    // La sincronizzazione ha già svuotato la coda: l'origine è questo telefono.
    await settle(await deviceId(db));
    expect(await check(later(2))).toEqual([
      { track: 'water', step: 5 },
      { track: 'weight', step: 1 },
      { track: 'recipes', step: 1 },
      { track: 'meals', step: 1 },
    ]);
  });

  it('non dice le soglie raggiunte con righe di un altro telefono', async () => {
    await check(NOW);
    await arrive(
      'weight_entry',
      dayRange('2026-12-01', 10).map((date) => weighing(date, later(1))),
      later(2),
    );
    expect(await check(later(3))).toEqual([]);
    // L'undicesima qui non riapre la decima, che c'era già.
    await setWeight(db, USER, TODAY, 82, later(4));
    expect(await check(later(5))).toEqual([]);
  });

  it('dice la soglia se è il gesto di qui a raggiungerla, dopo quelle arrivate', async () => {
    await check(NOW);
    await arrive(
      'weight_entry',
      dayRange('2026-12-01', 9).map((date) => weighing(date, later(1))),
      later(2),
    );
    await setWeight(db, USER, TODAY, 82, later(3));
    expect(await check(later(4))).toEqual([{ track: 'weight', step: 10 }]);
  });

  it('correggere una voce non fa contare come nuova una giornata già registrata', async () => {
    const entry = await log(TODAY, WHEY, 10);
    await check(NOW);
    for (const date of dayRange('2026-12-01', 6)) {
      const { id } = await log(date, WHEY, 10, later(1));
      // Come se fosse arrivata con la sincronizzazione.
      await db.runAsync('DELETE FROM sync_outbox WHERE row_key = json_array(?)', id);
    }
    await updateEntryQuantity(db, USER, entry.id, { quantity: 20 }, later(2));
    expect((await read()).diary).toHaveLength(7);
    expect(await check(later(3))).toEqual([]);
  });

  it('abbassare un target non accende le giornate passate', async () => {
    await setWaterTarget(db, USER, training.id, 3000, NOW);
    for (const date of dayRange('2026-12-01', 6)) await addWater(db, USER, date, 2500, NOW);
    await check(NOW);
    await setWaterTarget(db, USER, training.id, 2000, later(1));
    expect(await check(later(2))).toEqual([]);
    await addWater(db, USER, TODAY, 2500, later(3));
    expect((await read()).water).toHaveLength(7);
    expect(await check(later(4))).toEqual([]);
  });

  it('abbassare un target non accende nemmeno ciò che Oggi aveva già guardato', async () => {
    await setTarget(db, USER, training.id, START, TARGET, NOW);
    await setWaterTarget(db, USER, training.id, 3000, NOW);
    for (const date of dayRange('2026-12-10', 4)) {
      await log(date, WHEY, 200);
      await addWater(db, USER, date, 3000, NOW);
    }
    await check(NOW);
    // La prima voce conta tra le giornate registrate, le altre non bastano per niente.
    await log(TODAY, WHEY, 100, later(1));
    await check(later(2));
    await log(TODAY, WHEY, 50, later(3));
    await addWater(db, USER, TODAY, 2500, later(3));
    expect(await check(later(4))).toEqual([]);
    await setTarget(db, USER, training.id, TODAY, { ...TARGET, protein_g: 150 }, later(5));
    await setWaterTarget(db, USER, training.id, 2500, later(5));
    expect(await read()).toMatchObject({ protein: { length: 5 }, water: { length: 5 } });
    expect(await check(later(6))).toEqual([]);
  });

  it.each([true, false])(
    'correggere qui ciò che arriva da un altro telefono non lo rende nuovo (già visto: %s)',
    async (seen) => {
      await check(NOW);
      for (const date of dayRange('2026-12-14', 6)) await log(date, WHEY, 10, later(1));
      const entry = await log(TODAY, WHEY, 10, later(1));
      for (const date of dayRange('2026-12-01', 10)) await setWeight(db, USER, date, 82, later(1));
      const meal = await createSavedMeal(db, USER, 'Pranzo', [], later(1));
      await settle('');
      if (seen) expect(await check(later(2))).toEqual([]);
      await updateEntryQuantity(db, USER, entry.id, { quantity: 20 }, later(3));
      await setWeight(db, USER, '2026-12-10', 83, later(3));
      await renameSavedMeal(db, USER, meal, 'Pranzo leggero', later(3));
      expect(await check(later(4))).toEqual([]);
      // Inviata, la correzione porta l'origine di questo telefono: la riga resta già vista.
      await settle(await deviceId(db));
      expect(await check(later(5))).toEqual([]);
    },
  );

  describe('un giorno preparato prima', () => {
    const tomorrow = addDays(TODAY, 1);
    const morning = later(20 * 60);

    afterEach(() => vi.unstubAllEnvs());

    it('non dice niente finché non arriva, poi una volta sola, qualunque cosa si faccia intanto', async () => {
      for (const date of dayRange('2026-12-01', 6)) await log(date, WHEY, 10);
      await check(NOW);
      await log(tomorrow, WHEY, 10, later(1));
      expect(await check(later(2), [tomorrow, TODAY])).toEqual([]);
      await setWeight(db, USER, TODAY, 82, later(3));
      expect(await check(later(4))).toEqual([{ track: 'weight', step: 1 }]);
      expect(await check(morning, [tomorrow])).toEqual([{ track: 'diary', step: 7 }]);
      expect(await check(later(21 * 60), [tomorrow])).toEqual([]);
    });

    it('conta anche se quel giorno Oggi non si apre', async () => {
      for (const date of dayRange('2026-12-01', 5)) await log(date, WHEY, 10);
      await check(NOW);
      await log(tomorrow, WHEY, 10, later(1));
      await log(addDays(TODAY, 2), WHEY, 10, later(1));
      await setWeight(db, USER, TODAY, 82, later(1));
      await check(later(2));
      expect(await check(later(3 * 24 * 60), [addDays(TODAY, 3)])).toEqual([
        { track: 'diary', step: 7 },
      ]);
    });

    it('tace se l’ha preparato un altro telefono', async () => {
      for (const date of dayRange('2026-12-01', 6)) await log(date, WHEY, 10);
      await check(NOW);
      await log(tomorrow, WHEY, 10, later(1));
      await settle('');
      expect(await check(morning, [tomorrow])).toEqual([]);
    });

    it('vale anche se intanto si va verso est', async () => {
      vi.stubEnv('TZ', 'America/New_York');
      for (const date of dayRange('2026-12-01', 6)) await log(date, WHEY, 10);
      await check(NOW);
      // Le 20 del 20 dicembre a New York: a Roma è già il 21.
      const evening = new Date('2026-12-21T01:00:00.000Z');
      await log(tomorrow, WHEY, 10, evening);
      await setWeight(db, USER, TODAY, 82, evening);
      expect(await check(new Date('2026-12-21T01:01:00.000Z'))).toEqual([
        { track: 'weight', step: 1 },
      ]);
      vi.stubEnv('TZ', 'Europe/Rome');
      expect(await check(new Date('2026-12-21T12:00:00.000Z'), [tomorrow])).toEqual([
        { track: 'diary', step: 7 },
      ]);
    });

    it('andando verso ovest, un giorno indietro, non si riparte da zero', async () => {
      vi.stubEnv('TZ', 'Europe/Rome');
      for (const date of dayRange('2026-12-01', 6)) await log(date, WHEY, 10);
      await check(NOW);
      // L'una di notte del 21 dicembre a Roma: a New York è ancora il 20.
      const night = (minutes: number) => new Date(Date.UTC(2026, 11, 21, 0, minutes));
      await setWeight(db, USER, tomorrow, 82, night(0));
      expect(await check(night(1), [tomorrow])).toEqual([{ track: 'weight', step: 1 }]);
      vi.stubEnv('TZ', 'America/New_York');
      await log(TODAY, WHEY, 10, night(2));
      expect(await check(night(3))).toEqual([{ track: 'diary', step: 7 }]);
    });
  });

  it('un orologio rimasto avanti non fa tacere quello che viene dopo', async () => {
    for (const date of dayRange('2026-12-01', 6)) await log(date, WHEY, 10);
    await check(NOW);
    const ahead = 31 * 24 * 60;
    const wrongDay = toLocalDate(later(ahead));
    await setWeight(db, USER, wrongDay, 82, later(ahead));
    expect(await check(later(ahead + 1), [wrongDay])).toEqual([{ track: 'weight', step: 1 }]);
    // Con l'ora di nuovo giusta si riparte in silenzio, e dal gesto dopo si dice.
    expect(await check(later(1))).toEqual([]);
    await log(TODAY, WHEY, 10, later(2));
    expect(await check(later(3))).toEqual([{ track: 'diary', step: 7 }]);
  });

  it('un orologio rimasto indietro non fa ripetere quello già detto', async () => {
    for (const date of dayRange('2026-12-01', 6)) await log(date, WHEY, 10);
    await check(NOW);
    await log('2026-12-07', WHEY, 10, later(1));
    expect(await check(later(2), ['2026-12-07'])).toEqual([{ track: 'diary', step: 7 }]);
    expect(await check(later(-17 * 24 * 60), ['2026-12-03'])).toEqual([]);
    await log(TODAY, WHEY, 10, later(3));
    expect(await check(later(4))).toEqual([]);
  });

  it('prima del ripristino e del primo accesso tace, e quello che trova dopo è già passato', async () => {
    await db.runAsync('DELETE FROM sync_state');
    await log(TODAY, WHEY, 10);
    expect(await check(later(1))).toEqual([]);
    await markRestored(db, USER);
    await db.runAsync('DELETE FROM user_setting');
    // Le misure del primo accesso guidato scrivono una pesata: non è un traguardo da dire.
    expect(await check(later(2))).toEqual([]);
    await skipSetup(db, USER, later(3));
    await setWeight(db, USER, TODAY, 82, later(3));
    expect(await check(later(4))).toEqual([]);
    expect(await check(later(5))).toEqual([]);
  });

  it('un promemoria illeggibile riparte in silenzio', async () => {
    await check(NOW);
    for (const value of ['boh', '{"at":3}', '{"at":"2026"}']) {
      await db.runAsync("UPDATE sync_state SET value = ? WHERE key LIKE 'achievements:%'", value);
      await log(TODAY, WHEY, 10, later(1));
      expect(await check(later(2))).toEqual([]);
    }
  });

  it('senza niente di nuovo non rilegge il diario intero, non scrive e non ferma l’app', async () => {
    await log(TODAY, WHEY, 10);
    await check(later(1));
    const run = vi.spyOn(db, 'runAsync');
    const all = vi.spyOn(db, 'getAllAsync');
    const sync = vi.spyOn(db, 'getFirstSync');
    expect(await check(later(2))).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    const diary = all.mock.calls.filter(([sql]) => sql.includes('diary_entry'));
    expect(diary.length).toBeGreaterThan(0);
    for (const [sql] of diary) expect(sql).toContain('json_each');
  });

  it('resta solo sul telefono: né in coda né nell’export, e la pulizia lo toglie', async () => {
    await db.runAsync('DELETE FROM sync_outbox');
    await check(NOW);
    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
    const marks = () =>
      db.getAllAsync("SELECT key FROM sync_state WHERE key LIKE 'achievements:%'");
    expect(await marks()).toEqual([{ key: `achievements:${USER}` }]);
    expect(JSON.stringify(await exportPersonalData(db, USER, NOW))).not.toContain('achievements');
    await wipePersonalData(db, USER);
    expect(await marks()).toEqual([]);
  });
});

describe('stillReached', () => {
  it('toglie i traguardi che non valgono più, per esempio dopo "Annulla"', async () => {
    await log(TODAY, WHEY, 10);
    const milestones = [
      { track: 'diary', step: 1 },
      { track: 'weight', step: 1 },
    ] as const;
    expect(await stillReached(db, USER, milestones, TODAY)).toEqual([{ track: 'diary', step: 1 }]);
    expect(await stillReached(db, USER, [], TODAY)).toEqual([]);
  });
});

describe('"Mostra i traguardi"', () => {
  it('è acceso di base e si spegne per l’utente', async () => {
    await grantConsent(db, USER, NOW, null);
    expect(savedPersonalization(db, USER).appearance.achievements).toBe(true);
    await changeAppearance(db, USER, { achievements: false }, NOW);
    expect(savedPersonalization(db, USER).appearance.achievements).toBe(false);
    expect(savedPersonalization(db, OTHER).appearance.achievements).toBe(true);
  });
});

it('le date bastano per ogni famiglia della schermata', async () => {
  const dates = await read();
  for (const key of TRACK_KEYS) expect(trackProgress(key, dates[key]).count).toBe(0);
});
