/**
 * Il menù di un alimento in Cerca e in Dispensa (RF-42, docs/design.md, "Menù dell'alimento"): le
 * quantità che si aggiungono con un tocco e i testi.
 */

import type { Notice } from './addedNotice';
import type { BaseUnit, FoodState } from './food';
import type { MealAmount } from './lastAmount';
import { inSentence, spokenName } from './mealMenu';
import {
  type Amount,
  amountText,
  fullAmountText,
  type PieceWeight,
  quantityFor,
  reusableAmount,
  spokenAmount,
} from './pieces';

const MAX_AMOUNTS = 2;

export interface MenuAmount {
  amount: Amount;
  label: string;
  /** Per il lettore dello schermo: "200 grammi". */
  spoken: string;
}

/**
 * Le quantità pronte, al massimo due e mai inventate. Di un alimento le ultime diverse, prima
 * quelle dello stesso pasto; se non è mai stato registrato, un pezzo, quando se ne sa il peso. Di
 * una ricetta l'ultima, una porzione e la ricetta intera. `lasts` va dalla più recente
 * (`lastAmounts`).
 */
export function menuAmounts(input: {
  lasts: readonly MealAmount[];
  mealSlotId: string | undefined;
  /** Quanto pesa un pezzo adesso, o una porzione della ricetta. */
  weight: PieceWeight | null;
  /** Il peso intero, se è una ricetta. */
  recipeWeightG: number | null;
  unit: BaseUnit;
}): MenuAmount[] {
  const { lasts, mealSlotId, weight, recipeWeightG, unit } = input;
  const plain = (amount: Amount): MenuAmount => ({
    amount,
    label: amountText(amount, unit),
    spoken: spokenAmount(amount, unit),
  });
  const used = [
    ...lasts.filter((last) => last.mealSlotId === mealSlotId),
    ...lasts.filter((last) => last.mealSlotId !== mealSlotId),
  ].map((last) => plain(reusableAmount(last.amount, weight)));
  const piece = weight && {
    quantity: quantityFor(1, weight),
    pieces: { count: 1, name: weight.name },
  };
  const one = piece ? [{ ...plain(piece), label: fullAmountText(piece, unit) }] : [];
  let known = used.length > 0 ? used : one;
  if (recipeWeightG !== null) {
    const whole = plain({ quantity: Math.round(recipeWeightG), pieces: null });
    known = [
      ...used.slice(0, 1),
      ...one,
      { ...whole, label: `Intera · ${whole.label}`, spoken: `la ricetta intera, ${whole.spoken}` },
    ];
  }
  return known
    .filter(
      ({ amount: { quantity } }, at) =>
        quantity >= 1 && known.findIndex((other) => other.amount.quantity === quantity) === at,
    )
    .slice(0, MAX_AMOUNTS);
}

/** Dove va l'alimento: un pasto del diario o del piano. */
export interface MenuPlace {
  mealName: string;
  plan: boolean;
}

const place = ({ mealName, plan }: MenuPlace) =>
  plan ? `al piano: ${mealName}` : `a ${mealName}`;

/** "Aggiungi a Pranzo", "Aggiungi a Pranzo, ieri" (`day`), "Aggiungi al piano: Pranzo". */
export function addTitle(to: MenuPlace, day: string | null): string {
  return `Aggiungi ${place(to)}${day === null ? '' : `, ${day}`}`;
}

/** "Aggiungi 200 grammi a Pranzo". */
export const addSpoken = ({ spoken }: MenuAmount, to: MenuPlace) =>
  `Aggiungi ${spoken} ${place(to)}`;

/** "Pranzo", "Pranzo e Cena", "Pranzo, Merenda e Cena". */
const joined = (names: readonly string[]) =>
  names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;

/** Che cosa si è aggiunto dal menù, anche in più pasti: tutto insieme si annulla. */
export interface MenuAdded {
  food: { name: string; state: FoodState; baseUnit: BaseUnit };
  amount: Amount;
  meals: readonly { id: string; name: string }[];
  plan: boolean;
  /** Le voci create, del diario o del piano. */
  ids: readonly string[];
}

const placeOf = ({ meals, plan }: MenuAdded): MenuPlace => ({
  mealName: joined(meals.map(({ name }) => name)),
  plan,
});

/** L'esito al posto del menù: il nome dell'alimento è nella riga sopra. */
export function menuAddedNotice(added: MenuAdded): Notice {
  const { amount, food, plan } = added;
  const head = `Aggiunto ${place(placeOf(added))}`;
  return {
    text: `${head}${plan ? ' ·' : ':'} ${amountText(amount, food.baseUnit)}`,
    spoken: `${head}${plan ? '.' : ':'} ${spokenAmount(amount, food.baseUnit)}`,
  };
}

/** "Annulla: albume d'uovo a Pranzo". */
export const undoAddedLabel = (added: MenuAdded) =>
  `Annulla: ${inSentence(spokenName(added.food))} ${place(placeOf(added))}`;
