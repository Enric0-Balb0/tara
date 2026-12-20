import { describe, expect, it } from 'vitest';

import { calorieShares, checkDeclaredKcal, expectedKcal, sodiumMgFromSaltG } from './nutrition';

describe('expectedKcal', () => {
  it('applica i fattori 4/4/9/2', () => {
    expect(expectedKcal({ proteinG: 10, carbsG: 20, fatG: 5, fiberG: 3 })).toBe(171);
  });

  it('tratta le fibre assenti come 0', () => {
    expect(expectedKcal({ proteinG: 11, carbsG: 0.7, fatG: 0.2 })).toBeCloseTo(48.6);
  });
});

describe('checkDeclaredKcal', () => {
  it("accetta un'etichetta coerente", () => {
    // Fiocchi d'avena: 372 kcal, P 13.5, C 58.7, G 7, fibre 10
    const result = checkDeclaredKcal(372, { proteinG: 13.5, carbsG: 58.7, fatG: 7, fiberG: 10 });
    expect(result.ok).toBe(true);
  });

  it('segnala una lettura sbagliata', () => {
    // 37 invece di 372: errore tipico dell'estrazione
    const result = checkDeclaredKcal(37, { proteinG: 13.5, carbsG: 58.7, fatG: 7, fiberG: 10 });
    expect(result.ok).toBe(false);
  });

  it('non divide per zero', () => {
    expect(checkDeclaredKcal(0, { proteinG: 0, carbsG: 0, fatG: 0 }).ok).toBe(true);
  });
});

describe('sodiumMgFromSaltG', () => {
  it('converte il sale in sodio', () => {
    expect(sodiumMgFromSaltG(1)).toBe(400);
    expect(sodiumMgFromSaltG(0.25)).toBe(100);
  });
});

describe('calorieShares', () => {
  it('divide le calorie tra i macro in percentuali che sommano a 100', () => {
    // 640, 1504 e 648 kcal su 2792: 22,9 · 53,9 · 23,2.
    expect(calorieShares({ proteinG: 160, carbsG: 376, fatG: 72 })).toEqual({
      protein: 23,
      carbs: 54,
      fat: 23,
    });
    // Tre terzi: il punto che manca va a uno solo.
    const thirds = calorieShares({ proteinG: 9, carbsG: 9, fatG: 4 })!;
    expect(thirds.protein + thirds.carbs + thirds.fat).toBe(100);
  });

  it('un macro a zero resta a zero', () => {
    expect(calorieShares({ proteinG: 50, carbsG: 0, fatG: 0 })).toEqual({
      protein: 100,
      carbs: 0,
      fat: 0,
    });
  });

  it('senza un macro, o senza calorie, non c è niente da dividere', () => {
    expect(calorieShares({ proteinG: 160, carbsG: null, fatG: 72 })).toBeNull();
    expect(calorieShares({ proteinG: null, carbsG: 1, fatG: 1 })).toBeNull();
    expect(calorieShares({ proteinG: 1, carbsG: 1, fatG: null })).toBeNull();
    expect(calorieShares({ proteinG: 0, carbsG: 0, fatG: 0 })).toBeNull();
  });
});
