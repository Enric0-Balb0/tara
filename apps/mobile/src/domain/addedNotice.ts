/**
 * L'avviso "Alimento aggiunto a Pranzo: Albume d'uovo, 200 g" (RF-42): che cosa è entrato e
 * dove. Dopo "Aggiungi e continua" arriva alla ricerca in un parametro della route.
 */

import type { BaseUnit, FoodState } from './food';
import { type Amount, amountText, spokenAmount } from './pieces';

export type AddedTo =
  | { kind: 'meal'; name: string }
  | { kind: 'plan'; mealName: string }
  | { kind: 'savedMeal' }
  | { kind: 'recipe' };

export interface Notice {
  text: string;
  /** Per il lettore dello schermo: le unità per esteso e i grammi accanto ai pezzi. */
  spoken: string;
}

export interface AddedNotice extends Notice {
  /** Sempre diverso: due aggiunte uguali di seguito sono due avvisi. */
  id: string;
}

export function addedNotice(
  to: AddedTo,
  food: { name: string; state: FoodState },
  amount: Amount,
  unit: BaseUnit,
): Notice {
  const name = food.state === 'cooked' ? `${food.name}, cotto` : food.name;
  const written = `${name}, ${amountText(amount, unit)}`;
  const spoken = `${name}, ${spokenAmount(amount, unit)}`;
  // Il piano ha già i suoi due punti, come il pulsante "Aggiungi al piano: Pranzo".
  if (to.kind === 'plan') {
    const head = `Alimento aggiunto al piano: ${to.mealName}`;
    return { text: `${head} · ${written}`, spoken: `${head}. ${spoken}` };
  }
  const where = to.kind === 'recipe' ? 'alla ricetta' : 'al pasto salvato';
  const head = `Alimento aggiunto ${to.kind === 'meal' ? `a ${to.name}` : where}`;
  return { text: `${head}: ${written}`, spoken: `${head}: ${spoken}` };
}

/** "Alimento aggiunto alla Dispensa: Skyr bianco", senza quantità; `id` è quello dell'alimento. */
export function pantryNotice(id: string, name: string): AddedNotice {
  const text = `Alimento aggiunto alla Dispensa: ${name.trim()}`;
  return { id, text, spoken: text };
}

/** L'avviso come parametro della route. */
export function serializeAdded({ id, text, spoken }: AddedNotice): string {
  return JSON.stringify({ id, text, spoken });
}

/** L'avviso dal parametro; null se non c'è o non si legge. */
export function parseAdded(param: string | undefined): AddedNotice | null {
  if (param === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(param);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { id, text, spoken } = parsed as Record<string, unknown>;
  return typeof id === 'string' && typeof text === 'string' && typeof spoken === 'string'
    ? { id, text, spoken }
    : null;
}
