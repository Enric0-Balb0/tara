/**
 * Il menù di "Aggiungi" in un pasto di Oggi (RF-44): gli alimenti abituali di quel pasto e i
 * giorni da cui ripeterlo, scelti tra le voci dei giorni prima, con i loro testi.
 */

import type { FoodColumn } from './appearance';
import { addDays, dayLabel, formatTotal, type Total } from './diary';
import type { BaseUnit, FoodState } from './food';
import { formatAmount } from './format';
import { type Amount, amountText, spokenAmount } from './pieces';

/** Quanti giorni prima di quello in vista si guardano. */
export const HISTORY_DAYS = 14;
export const MAX_HABITS = 4;
export const MAX_PAST_DAYS = 3;

/** Una voce registrata in uno dei giorni prima. */
export interface HistoryEntry extends Amount {
  id: string;
  date: string;
  foodId: string;
  foodName: string;
  foodState: FoodState;
  unit: BaseUnit;
  /** Le kcal della voce, con i valori di allora; null se non note. */
  kcal: number | null;
  /** Falso se l'alimento è stato eliminato o non è ancora scaricato: non si registra di nuovo. */
  available: boolean;
}

/**
 * Gli alimenti abituali di un pasto, dal più frequente (in giorni) e poi dal più recente, ognuno
 * con la sua ultima voce. `history`: le voci del pasto, dalla più vecchia; `taken`: gli alimenti
 * già registrati o previsti lì.
 */
export function habitualFoods(
  history: readonly HistoryEntry[],
  taken: ReadonlySet<string>,
): HistoryEntry[] {
  const foods = new Map<string, { last: HistoryEntry; at: number; days: Set<string> }>();
  history.forEach((entry, at) => {
    if (!entry.available || taken.has(entry.foodId)) return;
    const days = foods.get(entry.foodId)?.days ?? new Set<string>();
    foods.set(entry.foodId, { last: entry, at, days: days.add(entry.date) });
  });
  return [...foods.values()]
    .sort((a, b) => b.days.size - a.days.size || b.at - a.at)
    .slice(0, MAX_HABITS)
    .map(({ last }) => last);
}

export interface PastDay {
  date: string;
  /** Solo gli alimenti che nel pasto non ci sono già. */
  entries: HistoryEntry[];
}

/**
 * I giorni da cui ripetere un pasto: quello prima, l'ultimo con lo stesso tipo di giornata, poi i
 * più recenti. `types`: il tipo di ogni giorno; vuoto se i tipi sono uno solo.
 */
export function pastDays(
  history: readonly HistoryEntry[],
  input: {
    date: string;
    taken: ReadonlySet<string>;
    types: Readonly<Record<string, string | undefined>>;
    type: string | undefined;
  },
): PastDay[] {
  const { date, taken, types, type } = input;
  const byDate = new Map<string, HistoryEntry[]>();
  for (const entry of history) {
    if (!taken.has(entry.foodId)) {
      byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]);
    }
  }
  const recent = [...byDate.keys()].sort().reverse();
  const before = recent.filter((day) => day === addDays(date, -1));
  const alike = recent.find((day) => type !== undefined && types[day] === type);
  const chosen = new Set([...before, ...(alike ? [alike] : []), ...recent]);
  return [...chosen]
    .slice(0, MAX_PAST_DAYS)
    .map((day) => ({ date: day, entries: byDate.get(day) ?? [] }));
}

export const habitsTitle = (meal: string) => `Abituali a ${meal.toLowerCase()}`;

/** "96 kcal, 21,8 prot."; a pezzi prima i grammi: "120 g, 58 kcal, 13,1 prot.". */
export function habitValues(
  { quantity, pieces }: Amount,
  unit: BaseUnit,
  values: { kcal: number | null; macro: number | null },
  column: FoodColumn,
): string {
  const grams = pieces ? `${amountText({ quantity, pieces: null }, unit)}, ` : '';
  const kcal = formatAmount(values.kcal, 'kcal');
  return `${grams}${kcal} kcal, ${formatAmount(values.macro, 'macro')} ${column.short}`;
}

interface NamedFood {
  name: string;
  state: FoodState;
  unit: BaseUnit;
}

export const spokenName = ({ name, state }: Pick<NamedFood, 'name' | 'state'>) =>
  `${name}${state === 'cooked' ? ', cotto' : ''}`;

/** Un nome in mezzo alla frase: minuscolo, tranne le sigle ("BCAA"). */
export const inSentence = (name: string) =>
  /^\p{Lu}\p{Lu}/u.test(name) ? name : `${name.charAt(0).toLowerCase()}${name.slice(1)}`;

/** Il pulsante della quantità, per il lettore dello schermo. */
export function habitLabel(
  food: NamedFood,
  amount: Amount,
  kcal: number | null,
  meal: string,
): string {
  const what = `${spokenAmount(amount, food.unit)} di ${inSentence(spokenName(food))}`;
  return `Aggiungi ${what} a ${meal}, ${formatAmount(kcal, 'kcal')} kcal`;
}

export const habitNameLabel = (food: Pick<NamedFood, 'name' | 'state'>) =>
  `${spokenName(food)}, scegli la quantità`;

/** "ieri", "oggi" o "lunedì 21 dicembre", con l'anno se non è quello di oggi. */
function dayName(date: string, today: string): string {
  if (date === today) return 'oggi';
  if (date === addDays(today, -1)) return 'ieri';
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`;
  return `${dayLabel(date)}${year}`;
}

export function pastDayTotal(entries: readonly HistoryEntry[]): Total {
  return {
    amount: entries.reduce((sum, { kcal }) => sum + (kcal ?? 0), 0),
    incomplete: entries.some(({ kcal }) => kcal === null),
  };
}

/** "Ieri · 620 kcal", "Lunedì 21 dicembre, Riposo · 620 kcal" (`typeName`: se i tipi sono più di uno). */
export function pastDayTitle(
  date: string,
  today: string,
  total: Total,
  typeName?: string,
): string {
  const day = dayName(date, today);
  const named = day === 'ieri' || day === 'oggi' || !typeName ? day : `${day}, ${typeName}`;
  return `${named.charAt(0).toUpperCase()}${named.slice(1)} · ${formatTotal(total, 'kcal')} kcal`;
}

/** "Albume d'uovo 200 g, Riso cotto 80 g": va a capo, non si accorcia. */
export function pastDayFoods(entries: readonly HistoryEntry[]): string {
  return entries
    .map((entry) => {
      const cooked = entry.foodState === 'cooked' ? ' cotto' : '';
      return `${entry.foodName}${cooked} ${amountText(entry, entry.unit)}`;
    })
    .join(', ');
}

/** Il pulsante di un giorno, per il lettore dello schermo. */
export function pastDayLabel(
  meal: string,
  date: string,
  today: string,
  entries: readonly HistoryEntry[],
): string {
  const foods = entries
    .map((entry) => {
      const cooked = entry.foodState === 'cooked' ? ' cotto' : '';
      return `${inSentence(entry.foodName)}${cooked} ${spokenAmount(entry, entry.unit)}`;
    })
    .join(', ');
  const what = entries.length === 1 ? 'l’alimento' : 'gli alimenti';
  const kcal = formatTotal(pastDayTotal(entries), 'kcal');
  return `Aggiungi a ${meal} ${what} di ${dayName(date, today)}: ${foods}. ${kcal} kcal`;
}
