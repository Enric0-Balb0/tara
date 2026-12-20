import { describe, expect, it } from 'vitest';

import { buildDayImage, type DayImageInput } from './dayImage';
import { CIQUAL_ATTRIBUTION } from './sources';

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
) => ({ mealSlotId, foodName, quantity, unit, snapshot: snapshot(provenance) });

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
  it('writes the date with a capital and the day type', () => {
    const image = buildDayImage(base);
    expect(image.title).toBe('Lunedì 26 ottobre');
    expect(image.dayType).toBe('allenamento');
  });

  it('totals against the plan, with the unit on the macros only', () => {
    const rows = buildDayImage(base).totals;
    expect(rows.map((row) => row.label)).toEqual(['Energia', 'Proteine', 'Carboidrati', 'Grassi']);
    expect(rows[0]).toMatchObject({ total: '400', plan: '4800 kcal' });
    expect(rows[1]).toMatchObject({ total: '40,0 g', plan: '240 g' });
  });

  it('has no plan column without a target', () => {
    const image = buildDayImage({ ...base, target: undefined });
    expect(image.hasPlan).toBe(false);
    expect(image.totals[0]?.plan).toBeNull();
  });

  it('shows a missing target value as a dash', () => {
    const image = buildDayImage({
      ...base,
      target: { kcal: 4800, protein_g: null, carbs_g: null, fat_g: null },
    });
    expect(image.hasPlan).toBe(true);
    expect(image.totals[1]?.plan).toBe('–');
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
          quantity: 10,
          unit: 'g',
          snapshot: noEnergy,
        },
      ],
    });
    expect(image.totals[0]?.total).toBe('≥ 400');
    expect(image.totals[1]?.total).toBe('41,0 g');
    expect(image.meals[1]?.summary).toBe('≥ 200 kcal, 21,0 g prot.');
  });

  it('lists meals with their items and grams, skipping empty meals', () => {
    const { meals } = buildDayImage(base);
    expect(meals.map((meal) => meal.name)).toEqual(['Colazione', 'Pranzo']);
    expect(meals[0]?.summary).toBe('200 kcal, 20,0 g prot.');
    expect(meals[0]?.items).toEqual([
      { name: 'Uovo di gallina', quantity: '150 g' },
      { name: 'Latte', quantity: '50 ml' },
    ]);
  });

  it('adds water only when there is some', () => {
    expect(buildDayImage(base).water).toBeNull();
    expect(buildDayImage({ ...base, waterMl: 1250, waterTarget: 3000 }).water).toBe('1,25 di 3 l');
  });

  it('cites only the sources present, from the saved provenance', () => {
    expect(buildDayImage(base).sources).toEqual([CIQUAL_ATTRIBUTION]);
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
      '© Open Food Facts contributors, ODbL',
      'Inserito a mano',
      'Calcolato da ricette',
    ]);
    const manualOnly = buildDayImage({
      ...base,
      entries: [entry('a', 'A', 1, 'manual')],
    });
    expect(manualOnly.sources).toEqual(['Inserito a mano']);
  });

  it('does not mention recipes for a value derived from another one', () => {
    const typed = entry('a', 'Skyr', 170, 'manual');
    const image = buildDayImage({
      ...base,
      entries: [{ ...typed, snapshot: { ...typed.snapshot, sodium_mg: value(52, 'estimated') } }],
    });
    expect(image.sources).toEqual(['Inserito a mano']);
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
      ['canShare', 'dayType', 'hasPlan', 'meals', 'sources', 'title', 'totals', 'water'].sort(),
    );
  });
});
