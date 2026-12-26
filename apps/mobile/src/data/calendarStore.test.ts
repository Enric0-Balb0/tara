import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CalendarDay, monthRange } from '@/domain/calendar';
import { addDays, totals } from '@/domain/diary';

import { monthSummary } from './calendarStore';
import {
  addEntry,
  deleteEntry,
  type EntryFood,
  ensureMealSlots,
  entriesForDay,
  type MealSlot,
} from './diaryStore';
import { addMealSlot, archiveMealSlot } from './mealSlotsStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import {
  addDayType,
  type DayType,
  dayTypeFor,
  deleteDayType,
  setDayType,
  setTarget,
  targetOn,
} from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { setWeekDay, setWeekEnabled } from './weekPlanStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-20T12:30:00.000Z');
const FULL = { kcal: 2800, protein_g: 240, carbs_g: 300, fat_g: 70 };

const food = (id: string, kcal: number | null): EntryFood => ({
  id,
  name: id,
  state: 'raw',
  baseUnit: 'g',
  nutrients:
    kcal === null
      ? []
      : [{ code: 'energy_kcal', amountPer100: kcal, provenance: 'reference', confidence: 1 }],
});
const RICE = food('riso', 350);
const CHICKEN = food('pollo', 110);
const UNKNOWN = food('ignoto', null);

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

async function setup(user = USER) {
  const slots = await ensureMealSlots(db, user, NOW);
  const [training, rest] = await trainingAndRest(db, user, NOW);
  return { slots, training: training!, rest: rest! };
}

const log = (date: string, slot: MealSlot, item: EntryFood, quantity: number, userId = USER) =>
  addEntry(db, { userId, date, mealSlotId: slot.id, food: item, quantity, now: NOW });

const on = (days: readonly CalendarDay[], date: string) => days.find((day) => day.date === date)!;

describe('monthSummary (RF-48)', () => {
  it('dà ogni giorno del mese, anche vuoto, anche nei mesi del cambio dell ora', async () => {
    await setup();
    for (const month of ['2026-12', '2026-02', '2028-02', '2026-03', '2026-10']) {
      const days = await monthSummary(db, USER, month);
      const { first, last } = monthRange(month);
      expect(days[0]).toEqual({
        date: first,
        kcal: { amount: 0, incomplete: false },
        meals: 0,
        targetKcal: null,
      });
      expect(days.at(-1)?.date).toBe(last);
      expect(days).toHaveLength(Number(last.slice(8)));
      days.forEach((day, index) => expect(day.date).toBe(addDays(first, index)));
    }
  });

  it('somma le calorie e conta i pasti con voci', async () => {
    const { slots } = await setup();
    await log('2026-12-19', slots[2]!, RICE, 80);
    await log('2026-12-19', slots[2]!, CHICKEN, 200);
    await log('2026-12-19', slots[4]!, CHICKEN, 100);
    const day = on(await monthSummary(db, USER, '2026-12'), '2026-12-19');
    expect(day.kcal.amount).toBeCloseTo(280 + 220 + 110);
    expect(day).toMatchObject({ meals: 2, kcal: { incomplete: false } });
  });

  it('una voce senza calorie rende il totale un minimo, non zero', async () => {
    const { slots } = await setup();
    await log('2026-12-18', slots[0]!, UNKNOWN, 50);
    await log('2026-12-19', slots[0]!, UNKNOWN, 50);
    await log('2026-12-19', slots[0]!, RICE, 100);
    const days = await monthSummary(db, USER, '2026-12');
    expect(on(days, '2026-12-18').kcal).toEqual({ amount: 0, incomplete: true });
    expect(on(days, '2026-12-18').meals).toBe(1);
    expect(on(days, '2026-12-19').kcal).toEqual({ amount: 350, incomplete: true });
  });

  it('prende solo il mese: i giorni ai bordi restano nel loro', async () => {
    const { slots } = await setup();
    for (const date of ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01']) {
      await log(date, slots[0]!, RICE, 100);
    }
    const logged = async (month: string) =>
      (await monthSummary(db, USER, month)).filter((day) => day.meals > 0).map((day) => day.date);
    expect(await logged('2026-12')).toEqual(['2026-12-01', '2026-12-31']);
    expect(await logged('2026-11')).toEqual(['2026-11-30']);
    expect(await logged('2027-01')).toEqual(['2027-01-01']);
  });

  it('non conta le voci eliminate, di un pasto eliminato o di un altro utente', async () => {
    const { slots } = await setup();
    const theirs = await setup(OTHER);
    const gone = await log('2026-12-10', slots[0]!, RICE, 100);
    await deleteEntry(db, USER, gone.id, NOW);
    const snack = await addMealSlot(db, USER, 'Snack', null, NOW);
    await log('2026-12-11', snack, RICE, 100);
    // Dal server può arrivare un pasto eliminato con voci vive: Oggi non le mostra.
    await db.runAsync('UPDATE meal_slot SET deleted_at = ? WHERE id = ?', 'x', snack.id);
    await log('2026-12-12', theirs.slots[0]!, RICE, 100, OTHER);
    await setTarget(db, OTHER, theirs.training.id, '2026-12-01', FULL, NOW);

    const days = await monthSummary(db, USER, '2026-12');
    expect(days.every((day) => day.meals === 0 && day.kcal.amount === 0)).toBe(true);
    expect(days.every((day) => day.targetKcal === null)).toBe(true);
    expect(on(await monthSummary(db, OTHER, '2026-12'), '2026-12-12')).toMatchObject({
      meals: 1,
      targetKcal: 2800,
    });
  });

  it('conta le voci di un pasto archiviato, che quel giorno si vede ancora', async () => {
    const { slots } = await setup();
    await log('2026-12-10', slots[1]!, RICE, 100);
    await archiveMealSlot(db, USER, slots[1]!.id, NOW);
    expect(on(await monthSummary(db, USER, '2026-12'), '2026-12-10').meals).toBe(1);
  });

  it('ogni giorno ha il target del suo tipo, in vigore quel giorno (RF-53)', async () => {
    const { training, rest } = await setup();
    await setTarget(db, USER, training.id, '2026-11-15', { ...FULL, kcal: 2600 }, NOW);
    await setTarget(db, USER, training.id, '2026-12-10', FULL, NOW);
    await setTarget(db, USER, rest.id, '2026-12-05', { ...FULL, kcal: 2200 }, NOW);
    await setDayType(db, USER, '2026-12-03', rest.id, NOW);
    await setDayType(db, USER, '2026-12-13', rest.id, NOW);
    const days = await monthSummary(db, USER, '2026-12');
    const kcal = (date: string) => on(days, date).targetKcal;
    expect(kcal('2026-12-01')).toBe(2600);
    expect(kcal('2026-12-09')).toBe(2600);
    expect(kcal('2026-12-10')).toBe(2800);
    expect(kcal('2026-12-13')).toBe(2200);
    // Riposo assegnato prima che avesse un target: nessun target, non quello di un altro tipo.
    expect(kcal('2026-12-03')).toBeNull();
    expect(on(await monthSummary(db, USER, '2026-11'), '2026-11-14').targetKcal).toBeNull();
    expect(on(await monthSummary(db, USER, '2027-01'), '2027-01-31').targetKcal).toBe(2800);
  });

  it('un target con i macro ma senza calorie non torna a quello di prima', async () => {
    const { training } = await setup();
    await setTarget(db, USER, training.id, '2026-12-01', FULL, NOW);
    await setTarget(db, USER, training.id, '2026-12-10', { ...FULL, kcal: null }, NOW);
    const days = await monthSummary(db, USER, '2026-12');
    expect(on(days, '2026-12-09').targetKcal).toBe(2800);
    expect(on(days, '2026-12-10').targetKcal).toBeNull();
  });

  it('legge il mese con una sola query, più una per i giorni della settimana', async () => {
    await setup();
    const all = vi.spyOn(db, 'getAllAsync');
    const one = vi.spyOn(db, 'getFirstAsync');
    await monthSummary(db, USER, '2026-12');
    expect(all).toHaveBeenCalledTimes(1);
    expect(one).toHaveBeenCalledTimes(1);
  });

  it('dà giorno per giorno ciò che direbbe Oggi', async () => {
    const { slots, training, rest } = await setup();
    const high: DayType = await addDayType(db, USER, 'Ricarica', NOW);
    for (const [type, from, kcal] of [
      [training, '2026-11-20', 2700],
      [rest, '2026-12-04', 2100],
      [high, '2026-12-01', 3300],
      [training, '2026-12-15', 2900],
      [high, '2026-12-20', 3500],
    ] as const) {
      await setTarget(db, USER, type.id, from, { ...FULL, kcal }, NOW);
    }
    const items = [RICE, CHICKEN, UNKNOWN];
    for (let index = 0; index < 31; index++) {
      const date = addDays('2026-12-01', index);
      const type = [training, rest, high][index % 4];
      if (type) await setDayType(db, USER, date, type.id, NOW);
      for (let n = 0; n < index % 5; n++) {
        const slot = slots[(index + n * 2) % slots.length]!;
        const entry = await log(date, slot, items[(index * n) % 3]!, 30 + index * 7 + n);
        if ((index + n) % 6 === 0) await deleteEntry(db, USER, entry.id, NOW);
      }
    }
    // Un tipo eliminato: i suoi giorni tornano al primo, e il suo target non vale più.
    await deleteDayType(db, USER, high.id, NOW);

    const days = await sameAsToday('2026-12');
    expect(days.some((day) => day.meals > 1)).toBe(true);
  });

  it('con i giorni della settimana dà ancora ciò che direbbe Oggi (RF-164)', async () => {
    const { training, rest } = await setup();
    const high = await addDayType(db, USER, 'Ricarica', NOW);
    for (const [type, kcal] of [
      [training, 2700],
      [rest, 2100],
      [high, 3300],
    ] as const) {
      await setTarget(db, USER, type.id, '2026-01-01', { ...FULL, kcal }, NOW);
    }
    const at = (day: number, month = 9) => new Date(2026, month, day, 12);
    // Accesa il 5 ottobre, cambiata il 14, cambiata il 28 (dopo il cambio dell'ora), spenta il
    // 12 novembre.
    await setWeekEnabled(db, USER, true, at(5));
    await setWeekDay(db, USER, 1, rest.id, at(5));
    await setWeekDay(db, USER, 6, rest.id, at(5));
    await setWeekDay(db, USER, 5, high.id, at(14));
    await setWeekDay(db, USER, 0, rest.id, at(28));
    await setWeekEnabled(db, USER, false, at(12, 10));
    // Una scelta a mano, e una con un tipo che poi si elimina.
    await setDayType(db, USER, '2026-10-20', training.id, NOW);
    const gone = await addDayType(db, USER, 'Prova', NOW);
    await setDayType(db, USER, '2026-10-27', gone.id, NOW);
    await deleteDayType(db, USER, gone.id, NOW);

    const october = await sameAsToday('2026-10');
    const kcal = (date: string) => on(october, date).targetKcal;
    expect(kcal('2026-10-04')).toBe(2700); // domenica, prima di accenderla
    expect(kcal('2026-10-06')).toBe(2100); // martedì
    expect(kcal('2026-10-10')).toBe(2700); // sabato, prima del cambio
    expect(kcal('2026-10-17')).toBe(3300); // sabato, dopo
    expect(kcal('2026-10-20')).toBe(2700); // martedì, scelto a mano
    expect(kcal('2026-10-25')).toBe(2100); // domenica del cambio dell'ora
    expect(kcal('2026-10-26')).toBe(2700); // lunedì, prima dell'ultimo cambio
    expect(kcal('2026-10-27')).toBe(2100); // martedì, segnato con un tipo eliminato
    const november = await sameAsToday('2026-11');
    expect(on(november, '2026-11-09').targetKcal).toBe(2100); // lunedì
    expect(on(november, '2026-11-15').targetKcal).toBe(2700); // domenica, spenta
    await sameAsToday('2026-09');

    // Un tipo della settimana eliminato vale il primo; il primo eliminato, quello che resta.
    await deleteDayType(db, USER, high.id, NOW);
    expect(on(await sameAsToday('2026-10'), '2026-10-17').targetKcal).toBe(2700);
    await deleteDayType(db, USER, training.id, NOW);
    expect(on(await sameAsToday('2026-10'), '2026-10-07').targetKcal).toBe(2100);
  });

  it('una settimana illeggibile, con buchi o con il tipo di un altro vale come in Oggi', async () => {
    const { training, rest } = await setup();
    const theirs = await setup(OTHER);
    await setTarget(db, USER, training.id, '2026-01-01', FULL, NOW);
    await setTarget(db, USER, rest.id, '2026-01-01', { ...FULL, kcal: 2100 }, NOW);
    const version = (days: unknown) => JSON.stringify({ versions: [{ from: '2026-12-01', days }] });
    for (const value of [
      '{oops',
      '[]',
      '{"versions":["x"]}',
      version('x'),
      version([rest.id]),
      version([null, rest.id, 3, theirs.rest.id, 'gone']),
    ]) {
      await db.runAsync(
        `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'week_plan', ?, 'x')
         ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value`,
        USER,
        value,
      );
      await sameAsToday('2026-12');
    }
  });

  /** Il mese, dopo aver controllato che ogni giorno sia come lo legge Oggi. */
  async function sameAsToday(month: string) {
    const days = await monthSummary(db, USER, month);
    expect(days).toHaveLength(Number(monthRange(month).last.slice(8)));
    for (const day of days) {
      const entries = await entriesForDay(db, USER, day.date);
      const total = totals(entries).energy_kcal;
      const typeId = (await dayTypeFor(db, USER, day.date))!;
      const target = await targetOn(db, USER, typeId, day.date);
      expect(day.kcal.amount, day.date).toBeCloseTo(total.amount);
      expect(day, day.date).toMatchObject({
        meals: new Set(entries.map((entry) => entry.mealSlotId)).size,
        targetKcal: target?.kcal ?? null,
        kcal: { incomplete: total.incomplete },
      });
    }
    return days;
  }
});
