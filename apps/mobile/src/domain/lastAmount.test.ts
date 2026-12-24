import { describe, expect, it } from 'vitest';

import { lastAmountFor } from './lastAmount';
import type { Amount } from './pieces';

const grams = (quantity: number): Amount => ({ quantity, pieces: null });
// Dalla più recente, come le legge `lastAmounts`.
const LASTS = [
  { mealSlotId: 'cena', amount: grams(500) },
  { mealSlotId: 'pranzo', amount: grams(200) },
];

describe('lastAmountFor (RF-42)', () => {
  it('lo stesso pasto vince, anche se un altro è più recente', () => {
    expect(lastAmountFor(LASTS, 'pranzo')).toEqual({ amount: grams(200), sameMeal: true });
    expect(lastAmountFor(LASTS, 'cena')).toEqual({ amount: grams(500), sameMeal: true });
  });

  it("senza quel pasto vale l'ultima di un altro, e lo dice", () => {
    expect(lastAmountFor(LASTS, 'colazione')).toEqual({ amount: grams(500), sameMeal: false });
    expect(lastAmountFor(LASTS, undefined)).toEqual({ amount: grams(500), sameMeal: false });
  });

  it("un alimento mai registrato non ha un'ultima quantità", () => {
    expect(lastAmountFor([], 'pranzo')).toBeNull();
  });
});
