import { describe, expect, it } from 'vitest';

import { buildDayImage, type DayImageInput } from './dayImage';
import { BLS_ATTRIBUTION, CIQUAL_ATTRIBUTION } from './sources';

const value = (amount: number, provenance = 'reference') => ({
  amount,
  provenance,
  confidence: 1,
});

const snapshot = (provenance = 'reference') => ({
  energy_kcal: value(100, provenance),
  protein_g: value(10, provenance),
  carbs_g: value(20, provenance),
  fat_g: value(5, provenance),
});

const entry = (
  mealSlotId: string,
  foodName: string,
  quantity: number,
  provenance = 'reference',
  unit: 'g' | 'ml' = 'g',
) => ({
  mealSlotId,
  foodName,
  quantity,
  pieces: null,
  unit,
  snapshot: snapshot(provenance),
});

const base: DayImageInput = {
  date: '2026-10-26',
  dayTypeName: 'allenamento',
  target: { kcal: 4800, protein_g: 240, carbs_g: 720, fat_g: 107 },
  slots: [
    { id: 'a', name: 'Colazione' },
    { id: 'b', name: 'Pranzo' },
    { id: 'c', name: 'Cena' },
  ],
  entries: [
    entry('a', 'Uovo di gallina', 150),
    entry('a', 'Latte', 50, 'reference', 'ml'),
    entry('b', 'Riso', 200),
  ],
  waterMl: 0,
  waterTarget: null,
};

describe('buildDayImage', () => {
  it('writes the weekday with a capital, the date and the day type', () => {
    const image = buildDayImage(base);
    expect(image.title).toEqual({ weekday: 'Lunedì', day: '26 ottobre' });
    expect(image.dayType).toBe('allenamento');
  });

  it('puts kcal and macros against the target, with whole grams and a bar', () => {
    const image = buildDayImage(base);
    expect(image.kcal).toEqual({ value: '400', rest: ' / 4800 kcal' });
    expect(image.macros.map(({ label, value, rest }) => [label, value + rest])).toEqual([
      ['Proteine', '40 / 240 g'],
      ['Carboidrati', '80 / 720 g'],
      ['Grassi', '20 / 107 g'],
    ]);
    expect(image.macros[0]?.bar).toEqual({ logged: 40 / 240, planned: 0, target: 1 });
  });

  it('keeps what exceeds the target visible beyond its mark', () => {
    const target = { kcal: 300, protein_g: 20, carbs_g: 80, fat_g: 20 };
    const image = buildDayImage({ ...base, target });
    expect(image.macros[0]?.bar).toEqual({ logged: 1, planned: 0, target: 0.5 });
  });

  it('has neither targets nor bars without a target', () => {
    const image = buildDayImage({ ...base, target: undefined, waterMl: 500 });
    expect(image.kcal).toEqual({ value: '400', rest: ' kcal' });
    expect(image.macros.map(({ value, rest, bar }) => [value + rest, bar])).toEqual([
      ['40 g', null],
      ['80 g', null],
      ['20 g', null],
    ]);
    expect(image.water).toEqual({ value: '0,5', rest: ' l', bar: null });
  });

  it('leaves out only the targets that are not set', () => {
    const image = buildDayImage({
      ...base,
      target: { kcal: null, protein_g: 240, carbs_g: null, fat_g: null },
    });
    expect(image.kcal.rest).toBe(' kcal');
    expect(image.macros.map(({ rest, bar }) => [rest, bar !== null])).toEqual([
      [' / 240 g', true],
      [' g', false],
      [' g', false],
    ]);
  });

  it('writes a quantity counted in pieces as pieces, without the grams', () => {
    const eggs = { ...entry('a', 'Uovo di gallina', 120), pieces: { count: 2, name: 'uovo' } };
    const image = buildDayImage({ ...base, entries: [eggs, entry('a', 'Riso', 70)] });
    expect(image.meals[0]?.items).toEqual([
      { name: 'Uovo di gallina', quantity: '2 uova' },
      { name: 'Riso', quantity: '70 g' },
    ]);
  });

  it('marks incomplete totals with ≥', () => {
    const { energy_kcal: _kcal, ...noEnergy } = snapshot();
    const image = buildDayImage({
      ...base,
      entries: [
        ...base.entries,
        {
          mealSlotId: 'b',
          foodName: 'Ignoto',
          quantity: 10, pieces: null,
          unit: 'g',
          snapshot: noEnergy,
        },
      ],
    });
    expect(image.kcal.value).toBe('≥ 400');
    expect(image.macros[0]?.value).toBe('41');
    expect(image.meals[1]).toMatchObject({ kcal: '≥ 200', protein: '21,0' });
  });

  it('lists meals with their items and grams, skipping empty meals', () => {
    const { meals } = buildDayImage(base);
    expect(meals.map((meal) => meal.name)).toEqual(['Colazione', 'Pranzo']);
    expect(meals[0]).toMatchObject({ kcal: '200', protein: '20,0' });
    expect(meals[0]?.items).toEqual([
      { name: 'Uovo di gallina', quantity: '150 g' },
      { name: 'Latte', quantity: '50 ml' },
    ]);
  });

  it('adds water only when there is some', () => {
    expect(buildDayImage(base).water).toBeNull();
    expect(buildDayImage({ ...base, waterMl: 2000, waterTarget: 3000 }).water).toEqual({
      value: '2,0',
      rest: ' / 3 l',
      bar: { logged: 2 / 3, planned: 0, target: 1 },
    });
  });

  it('cites only the sources present, from the saved provenance', () => {
    expect(buildDayImage(base).sources).toEqual([CIQUAL_ATTRIBUTION, BLS_ATTRIBUTION]);
    const mixed = buildDayImage({
      ...base,
      entries: [
        ...base.entries,
        entry('b', 'A', 1, 'open_food_facts'),
        entry('b', 'B', 1, 'label'),
        entry('b', 'C', 1, 'manual'),
        entry('b', 'D', 1, 'estimated'),
      ],
    });
    expect(mixed.sources).toEqual([
      CIQUAL_ATTRIBUTION,
      BLS_ATTRIBUTION,
      '© Open Food Facts contributors, ODbL',
      'Valori inseriti a mano',
      'Valori calcolati da ricette',
    ]);
    const manualOnly = buildDayImage({
      ...base,
      entries: [entry('a', 'A', 1, 'manual')],
    });
    expect(manualOnly.sources).toEqual(['Valori inseriti a mano']);
  });

  it('does not mention recipes for a value derived from another one', () => {
    const typed = entry('a', 'Skyr', 170, 'manual');
    const image = buildDayImage({
      ...base,
      entries: [{ ...typed, snapshot: { ...typed.snapshot, sodium_mg: value(52, 'estimated') } }],
    });
    expect(image.sources).toEqual(['Valori inseriti a mano']);
  });

  it('cannot be shared on an empty day', () => {
    expect(buildDayImage(base).canShare).toBe(true);
    expect(buildDayImage({ ...base, entries: [] }).canShare).toBe(false);
    expect(buildDayImage({ ...base, entries: [], waterMl: 500 }).canShare).toBe(true);
  });

  it('carries no personal data', () => {
    const image = buildDayImage(base);
    expect(JSON.stringify(image)).not.toMatch(/@|user|email/i);
    expect(Object.keys(image).sort()).toEqual(
      ['canShare', 'dayType', 'kcal', 'macros', 'meals', 'sources', 'title', 'water'].sort(),
    );
  });
});
