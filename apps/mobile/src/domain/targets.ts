/**
 * Tipi di giornata e target (RF-50, RF-51, RF-53): ogni tipo ha una storia di target, ognuno
 * valido da una data; un giorno si confronta con il target in vigore quel giorno, così
 * cambiare un target non riscrive le giornate passate.
 */

import { type AmountKind, formatAmount, formatNumber } from './format';
import { expectedKcal, KCAL_PER_GRAM } from './nutrition';

/**
 * Il tipo creato la prima volta: uno solo, che vale per tutti i giorni (decisione di Enrico del
 * 20/12/2026). Nomi, numero e target li sceglie poi l'utente nel Piano.
 */
export const DEFAULT_DAY_TYPES: readonly string[] = ['Ogni giorno'];

/**
 * I tipi che creavano le versioni fino al 20/12/2026. Servono al ripristino (`syncRestore`) per
 * riconoscere i predefiniti mai usati di un telefono aggiornato prima del suo primo pull.
 */
export const LEGACY_DAY_TYPES: readonly string[] = ['Allenamento', 'Riposo'];

/** Il target in vigore in una data "AAAA-MM-GG": quello con la data di inizio più recente. */
export function targetFor<T extends { validFrom: string }>(
  history: readonly T[],
  date: string,
): T | undefined {
  let best: T | undefined;
  for (const target of history) {
    if (target.validFrom <= date && (best === undefined || target.validFrom > best.validFrom)) {
      best = target;
    }
  }
  return best;
}

/** I valori di un target; null = non impostato (mai zero per "non so"). */
export interface MacroTargets {
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
}

const MAX_TARGET = 99_999;

/**
 * Un campo del target scritto a mano: null se vuoto, undefined se non è un numero valido.
 * Accetta la virgola decimale, come si scrive in italiano.
 */
export function parseTargetInput(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return undefined;
  // Un decimale, come lo mostra il campo: un valore più preciso tornerebbe diverso.
  const value = Math.round(Number(trimmed.replace(',', '.')) * 10) / 10;
  return value > MAX_TARGET ? undefined : value;
}

export function formatTargetInput(value: number | null): string {
  if (value === null) return '';
  return Number.isInteger(value) ? String(value) : formatNumber(value, 1);
}

/**
 * Un valore contro il suo target come si scrive negli obiettivi di Oggi: il registrato in
 * evidenza e il resto accanto, "**49** / 240", "**1478** / 4800 kcal", "**1,25** / 3 l".
 * Senza target "/ –" (un target mancante non vale zero); con `unit` e target null solo l'unità.
 */
export function goalFigures(
  logged: string,
  target: string | null,
  unit = '',
  missing: 'dash' | 'omit' = 'dash',
): { value: string; rest: string } {
  const suffix = unit === '' ? '' : ` ${unit}`;
  if (target === null) return { value: logged, rest: missing === 'dash' ? ' / –' : suffix };
  return { value: logged, rest: ` / ${target}${suffix}` };
}

/** Quanto manca al target; negativo se superato, null senza target. */
export function remaining(target: number | null, logged: number): number | null {
  return target === null ? null : target - logged;
}

/**
 * Quanto manca come lo scrive "Rimanente", all'unità: prima si arrotonda, perché conta il numero
 * che si vede e non mezzo grammo in più. Zero o meno: raggiunto.
 */
export function roundedLeft(target: number, logged: number): number {
  // toPrecision toglie l'errore binario, che cambia con l'ordine in cui si è sommato: a mezzo
  // grammo esatto il database e Oggi direbbero due cose diverse.
  return Math.round(Number((target - logged).toPrecision(12)));
}

/** "mancano 1350" o "oltre di 20"; null senza target. */
export function remainingText(left: number | null, kind: AmountKind): string | null {
  if (left === null) return null;
  return left >= 0
    ? `rimaste ${formatAmount(left, kind)}`
    : `${formatAmount(-left, kind)} in più`;
}

/**
 * Di quanto i macro possono scostarsi dalle calorie restando "tornano". È un valore assoluto
 * perché lo scarto viene dagli arrotondamenti di chi scrive un target a mano, che non crescono
 * con le calorie: macro ai 5 g (2,5 g di scarto ciascuno, 42,5 kcal in tutto) e calorie ai 50
 * (25 kcal). Oltre, uno dei quattro numeri è da rivedere.
 */
export const BALANCE_TOLERANCE_KCAL =
  2.5 * (KCAL_PER_GRAM.protein + KCAL_PER_GRAM.carbs + KCAL_PER_GRAM.fat) + 25;

export interface MacroBalance {
  /** Le calorie che fanno i macro del target, arrotondate. */
  kcal: number;
  /** Quante in più (o in meno, se negativo) delle calorie scritte. */
  difference: number;
  ok: boolean;
}

/** I macro del target contro le sue calorie; null se manca uno dei quattro valori. */
export function macroBalance(target: MacroTargets): MacroBalance | null {
  const { kcal, protein_g, carbs_g, fat_g } = target;
  if (kcal === null || protein_g === null || carbs_g === null || fat_g === null) return null;
  const macros = Math.round(expectedKcal({ proteinG: protein_g, carbsG: carbs_g, fatG: fat_g }));
  const difference = macros - Math.round(kcal);
  return { kcal: macros, difference, ok: Math.abs(difference) <= BALANCE_TOLERANCE_KCAL };
}

/**
 * "I macro fanno 2792 kcal: tornano con le calorie." oppure "I macro fanno 3190 kcal, 390 più
 * delle calorie.": dice il conto senza giudicare, perché il target lo decide l'utente.
 */
export function macroBalanceText({ kcal, difference, ok }: MacroBalance): string {
  const sum = `Calorie dai macronutrienti: ${formatAmount(kcal, 'kcal')} kcal`;
  if (ok) return `${sum}, coerenti con il target.`;
  const gap = formatAmount(Math.abs(difference), 'kcal');
  return `${sum}, ${gap} in ${difference > 0 ? 'più' : 'meno'} rispetto al target.`;
}
