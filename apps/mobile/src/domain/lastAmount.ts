/** "Ultima volta" (RF-42): da quale quantità parte il foglio di un alimento in un pasto. */

import type { Amount } from './pieces';

export interface MealAmount {
  mealSlotId: string;
  amount: Amount;
}

/**
 * L'ultima quantità nello stesso pasto o, se lì l'alimento non c'è mai stato, l'ultima in un altro:
 * allora la scorciatoia non nomina il pasto. `lasts` va dalla più recente (`lastAmounts`).
 */
export function lastAmountFor(
  lasts: readonly MealAmount[],
  mealSlotId: string | undefined,
): { amount: Amount; sameMeal: boolean } | null {
  const here = lasts.find((last) => last.mealSlotId === mealSlotId);
  const last = here ?? lasts[0];
  return last ? { amount: last.amount, sameMeal: here !== undefined } : null;
}
