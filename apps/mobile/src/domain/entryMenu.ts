/** Il menù di una voce registrata in Oggi (docs/design.md, "Menù della voce"): testi e spunte. */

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
