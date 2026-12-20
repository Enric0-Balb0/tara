import { describe, expect, it } from 'vitest';

import { recipeValues } from './recipe';
import {
  formatPortions,
  gramSheetCaption,
  recipeSizeText,
  recipeSummary,
  spokenGrams,
  spokenKcal,
  spokenPortion,
  spokenShares,
} from './recipeSummary';

const EGG_WHITE = { energy_kcal: 48.1, protein_g: 10.9, carbs_g: 0.73, fat_g: 0.17, salt_g: 0.4 };
const OATS = {
  energy_kcal: 372,
  protein_g: 13.5,
  carbs_g: 60,
  fat_g: 7,
  fiber_g: 10,
  sat_fat_g: 1.2,
  sugars_g: 1,
  salt_g: 0.02,
};
const PANCAKE = [
  { grams: 200, per100: EGG_WHITE },
  { grams: 40, per100: OATS },
];

describe('recipeSummary', () => {
  it('riporta i valori a tutta la ricetta e a una porzione', () => {
    const size = { mode: 'portions', portions: 4 } as const;
    const { per100, totalWeightG } = recipeValues(PANCAKE, size);
    const summary = recipeSummary(per100, { totalWeightG, yield: size });
    expect(summary.totalWeightG).toBe(240);
    expect(summary.whole.energy_kcal).toBeCloseTo(48.1 * 2 + 372 * 0.4, 6);
    expect(summary.whole.protein_g).toBeCloseTo(10.9 * 2 + 13.5 * 0.4, 6);
    expect(summary.portion).toMatchObject({ count: 4, grams: 60 });
    expect(summary.portion?.amounts.energy_kcal).toBeCloseTo((48.1 * 2 + 372 * 0.4) / 4, 6);
    expect(summary.portion?.amounts.fat_g).toBeCloseTo((0.17 * 2 + 7 * 0.4) / 4, 6);
  });

  it('con il peso da cotto il totale è lo stesso piatto, qualunque sia il calo', () => {
    const raw = [{ grams: 1000, per100: { energy_kcal: 120, protein_g: 10 } }];
    for (const cookedWeightG of [700, 800, 1200]) {
      const size = { mode: 'weight', cookedWeightG } as const;
      const { per100, totalWeightG } = recipeValues(raw, size);
      const summary = recipeSummary(per100, { totalWeightG, yield: size });
      expect(summary.totalWeightG).toBe(cookedWeightG);
      expect(summary.whole.energy_kcal).toBeCloseTo(1200, 6);
      expect(summary.whole.protein_g).toBeCloseTo(100, 6);
      expect(summary.portion).toBeNull();
    }
  });

  it('una ricetta da una porzione non ripete il totale', () => {
    const { portion } = recipeSummary(OATS, {
      totalWeightG: 80,
      yield: { mode: 'portions', portions: 1 },
    });
    expect(portion).toBeNull();
  });

  it('un nutriente che manca a un ingrediente è mancante, non zero', () => {
    const size = { mode: 'portions', portions: 2 } as const;
    const { per100, totalWeightG } = recipeValues(
      [...PANCAKE, { grams: 10, per100: { energy_kcal: 900, fat_g: 100 } }],
      size,
    );
    const summary = recipeSummary(per100, { totalWeightG, yield: size });
    expect(summary.whole.protein_g).toBeNull();
    expect(summary.whole.fat_g).toBeGreaterThan(0);
    expect(summary.portion?.amounts.protein_g).toBeNull();
    // Senza un macro la proporzione delle calorie sarebbe falsa.
    expect(summary.shares).toBeNull();
    expect(summary.details.every((row) => row.amount === null)).toBe(true);
  });

  it('le quote sono delle calorie, non dei grammi, e sommano a 100', () => {
    const size = { totalWeightG: 100, yield: { mode: 'portions', portions: 1 } } as const;
    // 25 × 4 = 100, 25 × 4 = 100, 22,2 × 9 ≈ 200.
    expect(recipeSummary({ protein_g: 25, carbs_g: 25, fat_g: 200 / 9 }, size).shares).toEqual({
      protein_g: 25,
      carbs_g: 25,
      fat_g: 50,
    });
    const thirds = recipeSummary({ protein_g: 9, carbs_g: 9, fat_g: 4 }, size).shares;
    expect(thirds).toEqual({ protein_g: 34, carbs_g: 33, fat_g: 33 });
  });

  it('un macro a zero ha quota zero; senza macro non ci sono quote', () => {
    const size = { totalWeightG: 100, yield: { mode: 'portions', portions: 1 } } as const;
    expect(recipeSummary({ protein_g: 0, carbs_g: 0, fat_g: 100 }, size).shares).toEqual({
      protein_g: 0,
      carbs_g: 0,
      fat_g: 100,
    });
    expect(recipeSummary({ protein_g: 0, carbs_g: 0, fat_g: 0 }, size).shares).toBeNull();
  });

  it('fibre, zuccheri, saturi e sale sono di tutta la ricetta', () => {
    const { details } = recipeSummary(OATS, {
      totalWeightG: 200,
      yield: { mode: 'weight', cookedWeightG: 200 },
    });
    expect(details.map((row) => [row.label, row.amount])).toEqual([
      ['Fibre', 20],
      ['Zuccheri', 2],
      ['Grassi saturi', 2.4],
      ['Sale', 0.04],
    ]);
  });
});

describe('recipeSizeText', () => {
  it('dice porzioni e grammi, o solo il peso intero', () => {
    const portions = (count: number) => ({ mode: 'portions', portions: count }) as const;
    expect(recipeSizeText({ totalWeightG: 240, yield: portions(4) })).toEqual({
      text: '4 porzioni da 60 g',
      spoken: '4 porzioni da 60 grammi',
    });
    expect(recipeSizeText({ totalWeightG: 240, yield: portions(1) }).text).toBe('240 g');
    expect(
      recipeSizeText({ totalWeightG: 800, yield: { mode: 'weight', cookedWeightG: 800 } }),
    ).toEqual({ text: '800 g', spoken: '800 grammi' });
  });
});

describe('gramSheetCaption', () => {
  const per100 = { energy_kcal: 102, protein_g: 11.3 };

  it('per un alimento i valori sono per 100 g o 100 ml', () => {
    expect(gramSheetCaption(per100, 'g')?.text).toBe('per 100 g: 102 kcal, 11,3 g di proteine');
    expect(gramSheetCaption(per100, 'ml')?.spoken).toBe(
      'per 100 millilitri: 102 kcal, 11,3 grammi di proteine',
    );
  });

  it('per una ricetta sono del totale, e mancano se mancano', () => {
    expect(gramSheetCaption(per100, 'g', 240)).toEqual({
      text: 'tutta la ricetta, 240 g: 245 kcal, 27,1 g di proteine',
      spoken: 'tutta la ricetta, 240 grammi: 245 kcal, 27,1 grammi di proteine',
    });
    expect(gramSheetCaption({ energy_kcal: 102 }, 'g', 240)?.text).toBe(
      'tutta la ricetta, 240 g: 245 kcal, – g di proteine',
    );
  });

  it('senza il peso intero non dice niente, piuttosto che i valori per 100 g', () => {
    expect(gramSheetCaption(per100, 'g', null)).toBeNull();
  });
});

describe('testi per il lettore dello schermo', () => {
  it('le porzioni si scrivono senza zeri in coda', () => {
    expect([4, 10, 2.5, 1.25].map(formatPortions)).toEqual(['4', '10', '2,5', '1,25']);
  });

  it('dice i valori con il nome del macro, e quelli mancanti', () => {
    expect(
      spokenPortion({
        count: 4,
        grams: 60,
        amounts: { energy_kcal: 61.2, protein_g: 6.6, carbs_g: null, fat_g: 0.9 },
      }),
    ).toBe(
      '1 porzione di 4, 60 grammi: 61 kcal, proteine 6,6 grammi, carboidrati valore mancante, grassi 0,9 grammi',
    );
    expect(spokenKcal(null)).toBe('calorie: valore mancante');
    expect(spokenGrams(0.04, 'salt')).toBe('0,04 grammi');
  });

  it('legge le quote delle calorie', () => {
    expect(spokenShares({ protein_g: 45, carbs_g: 42, fat_g: 13 })).toBe(
      'Da dove vengono le calorie: proteine 45%, carboidrati 42%, grassi 13%',
    );
  });
});
