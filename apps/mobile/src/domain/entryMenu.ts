/** Il menù di una voce, in Oggi e nel Piano (docs/design.md, "Menù della voce"): testi e spunte. */

import type { BaseUnit, FoodState } from './food';
import { formatAmount } from './format';
import { type Amount, formatCount, spokenAmount } from './pieces';

/** "190" o "1,5": la quantità di arrivo di "−" e "+", nell'unità che la riga mostra già. */
export function stepText({ quantity, pieces }: Amount): string {
  return pieces ? formatCount(pieces.count) : formatAmount(quantity, 'grams');
}

export const stepSpoken = (amount: Amount, unit: BaseUnit) => `Porta a ${spokenAmount(amount, unit)}`;

/** Che cosa annuncia il lettore dello schermo dopo "−" o "+". */
export function steppedText(
  food: { name: string; state: FoodState },
  amount: Amount,
  unit: BaseUnit,
): string {
  return `${food.name}${food.state === 'cooked' ? ', cotto' : ''}, ${spokenAmount(amount, unit)}`;
}

/** Una copia fatta dal menù; `id` è null finché la giornata non è riletta. */
export interface EntryCopy {
  entryId: string;
  slotId: string;
  id: string | null;
}

/** I pasti con la spunta: dopo "Annulla" la copia non c'è più, e si può rifare. */
export function copiedInto(
  copies: readonly EntryCopy[],
  entryId: string,
  entries: readonly { id: string }[],
): Set<string> {
  return new Set(
    copies
      .filter(
        (copy) =>
          copy.entryId === entryId &&
          (copy.id === null || entries.some((entry) => entry.id === copy.id)),
      )
      .map((copy) => copy.slotId),
  );
}

/** Un alimento in un pasto del piano di un tipo di giornata. */
export interface PlanSpot {
  foodId: string;
  dayTypeId: string;
  mealSlotId: string;
}

/**
 * Dove l'alimento di una voce del Piano c'è già, per le spunte di "Copia": i pasti del suo tipo di
 * giornata e i tipi che lo hanno nel suo stesso pasto.
 */
export function planCopies(
  { foodId, dayTypeId, mealSlotId }: PlanSpot,
  spots: readonly PlanSpot[],
): { meals: Set<string>; types: Set<string> } {
  const same = spots.filter((spot) => spot.foodId === foodId);
  return {
    meals: new Set(
      same.filter((spot) => spot.dayTypeId === dayTypeId).map((spot) => spot.mealSlotId),
    ),
    types: new Set(
      same.filter((spot) => spot.mealSlotId === mealSlotId).map((spot) => spot.dayTypeId),
    ),
  };
}
