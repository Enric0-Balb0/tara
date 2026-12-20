/**
 * Riepilogo di una ricetta (RF-26): i valori di tutta la ricetta e di una porzione, al posto
 * dell'etichetta per 100 g, che resta ai singoli alimenti (decisione di Enrico, 19/12/2026).
 * I valori per 100 g della ricetta sono già calcolati (domain/recipe.ts): qui si riportano al
 * peso intero. Un nutriente che manca a un ingrediente manca anche qui: null, mai zero.
 */

import type { DiaryNutrient } from './diary';
import type { BaseUnit } from './food';
import { type AmountKind, formatAmount, formatNumber } from './format';
import { amountFor } from './label';
import { KCAL_PER_GRAM } from './nutrition';
import type { RecipeYield } from './recipe';

type Per100 = Readonly<Record<string, number | null | undefined>>;
export type SummaryMacro = Exclude<DiaryNutrient, 'energy_kcal'>;

/** Quanto pesa la ricetta intera (il peso cotto, se c'è) e come si divide. */
export interface RecipeSize {
  totalWeightG: number;
  yield: RecipeYield;
}

export interface RecipeSummary {
  totalWeightG: number;
  /** Per tutta la ricetta. */
  whole: Record<DiaryNutrient, number | null>;
  /**
   * Da dove vengono le calorie dei macro, in percentuali intere che sommano a 100; null se un
   * macro manca (la proporzione sarebbe falsa) o se non ce n'è nessuno.
   */
  shares: Record<SummaryMacro, number> | null;
  /** Una porzione, se la ricetta ne fa più (o meno) di una: di una sola ripeterebbe il totale. */
  portion: { count: number; grams: number; amounts: Record<DiaryNutrient, number | null> } | null;
  /** Le righe che si aprono con un tocco, per tutta la ricetta. */
  details: { code: string; label: string; amount: number | null; kind: AmountKind }[];
}

export const SUMMARY_MACROS: readonly { code: SummaryMacro; label: string; short: string }[] = [
  { code: 'protein_g', label: 'Proteine', short: 'prot.' },
  { code: 'carbs_g', label: 'Carboidrati', short: 'carb.' },
  { code: 'fat_g', label: 'Grassi', short: 'grassi' },
];

export const DETAILS_TITLE = 'Fibre, zuccheri, saturi, sale';
const DETAILS: readonly { code: string; label: string; kind: AmountKind }[] = [
  { code: 'fiber_g', label: 'Fibre', kind: 'macro' },
  { code: 'sugars_g', label: 'Zuccheri', kind: 'macro' },
  { code: 'sat_fat_g', label: 'Grassi saturi', kind: 'macro' },
  { code: 'salt_g', label: 'Sale', kind: 'salt' },
];

export const MISSING_VALUE_TEXT = 'Il trattino indica un valore che manca in almeno un ingrediente.';

function amountsFor(per100: Per100, grams: number): Record<DiaryNutrient, number | null> {
  const at = (code: DiaryNutrient) => amountFor(per100[code] ?? null, grams);
  return {
    energy_kcal: at('energy_kcal'),
    protein_g: at('protein_g'),
    carbs_g: at('carbs_g'),
    fat_g: at('fat_g'),
  };
}

/** Percentuali intere che sommano a 100: i punti che mancano vanno ai resti più grandi. */
function wholePercentages(values: readonly number[]): number[] {
  const sum = values.reduce((total, value) => total + value, 0);
  const exact = values.map((value) => (value * 100) / sum);
  const result = exact.map(Math.floor);
  const missing = 100 - result.reduce((total, value) => total + value, 0);
  exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest)
    .slice(0, missing)
    .forEach(({ index }) => {
      result[index] = (result[index] ?? 0) + 1;
    });
  return result;
}

function calorieShares(whole: RecipeSummary['whole']): RecipeSummary['shares'] {
  const { protein_g, carbs_g, fat_g } = whole;
  if (protein_g === null || carbs_g === null || fat_g === null) return null;
  const kcal = [
    protein_g * KCAL_PER_GRAM.protein,
    carbs_g * KCAL_PER_GRAM.carbs,
    fat_g * KCAL_PER_GRAM.fat,
  ];
  if (kcal.every((value) => value === 0)) return null;
  const [protein = 0, carbs = 0, fat = 0] = wholePercentages(kcal);
  return { protein_g: protein, carbs_g: carbs, fat_g: fat };
}

export function recipeSummary(per100: Per100, size: RecipeSize): RecipeSummary {
  const { totalWeightG } = size;
  const whole = amountsFor(per100, totalWeightG);
  const count = size.yield.mode === 'portions' ? size.yield.portions : 1;
  return {
    totalWeightG,
    whole,
    shares: calorieShares(whole),
    portion:
      count === 1
        ? null
        : {
            count,
            grams: totalWeightG / count,
            amounts: amountsFor(per100, totalWeightG / count),
          },
    details: DETAILS.map(({ code, label, kind }) => ({
      code,
      label,
      kind,
      amount: amountFor(per100[code] ?? null, totalWeightG),
    })),
  };
}

/** Le porzioni come si scrivono: "4", "2,5". */
export function formatPortions(count: number): string {
  return formatNumber(count, 2).replace(/,?0+$/, '');
}

/** "26,4 grammi", o "valore mancante": per il lettore dello schermo, che salta il trattino. */
export function spokenGrams(amount: number | null, kind: AmountKind = 'macro'): string {
  return amount === null ? 'valore mancante' : `${formatAmount(amount, kind)} grammi`;
}

export function spokenKcal(amount: number | null): string {
  return amount === null ? 'calorie: valore mancante' : `${formatAmount(amount, 'kcal')} kcal`;
}

/** "Da dove vengono le calorie: proteine 45%, carboidrati 42%, grassi 13%". */
export function spokenShares(shares: NonNullable<RecipeSummary['shares']>): string {
  const parts = SUMMARY_MACROS.map(({ code, label }) => `${label.toLowerCase()} ${shares[code]}%`);
  return `Da dove vengono le calorie: ${parts.join(', ')}`;
}

/** "1 porzione di 4, 60 grammi: 61 kcal, proteine 6,6 grammi, …". */
export function spokenPortion(portion: NonNullable<RecipeSummary['portion']>): string {
  const macros = SUMMARY_MACROS.map(
    ({ code, label }) => `${label.toLowerCase()} ${spokenGrams(portion.amounts[code])}`,
  );
  return `1 porzione di ${formatPortions(portion.count)}, ${spokenGrams(portion.grams, 'grams')}: ${[
    spokenKcal(portion.amounts.energy_kcal),
    ...macros,
  ].join(', ')}`;
}

/**
 * Come si presenta la dimensione di una ricetta in un elenco: "4 porzioni da 60 g", o solo il
 * peso ("800 g") se è a peso da cotto o di una porzione.
 */
export function recipeSizeText(size: RecipeSize): { text: string; spoken: string } {
  const { totalWeightG, yield: recipeYield } = size;
  if (recipeYield.mode === 'weight' || recipeYield.portions === 1) {
    const grams = formatAmount(totalWeightG, 'grams');
    return { text: `${grams} g`, spoken: `${grams} grammi` };
  }
  const portions = `${formatPortions(recipeYield.portions)} porzioni da ${formatAmount(totalWeightG / recipeYield.portions, 'grams')}`;
  return { text: `${portions} g`, spoken: `${portions} grammi` };
}

/**
 * La riga sotto il nome nel foglio dei grammi: "per 100 g: 48 kcal, 10,9 g di proteine". Di una
 * ricetta (`recipeWeightG` non è undefined) si dice il totale, "tutta la ricetta, 240 g: …";
 * con null il peso intero non è noto e la riga non c'è: è una voce già registrata, e la ricetta
 * da allora può essere cambiata.
 */
export function gramSheetCaption(
  per100: Per100,
  unit: BaseUnit,
  recipeWeightG?: number | null,
): { text: string; spoken: string } | null {
  if (recipeWeightG === null) return null;
  const grams = recipeWeightG ?? 100;
  const kcal = formatAmount(amountFor(per100.energy_kcal ?? null, grams), 'kcal');
  const protein = formatAmount(amountFor(per100.protein_g ?? null, grams), 'macro');
  const what = recipeWeightG === undefined ? 'per' : 'tutta la ricetta,';
  const quantity = formatAmount(grams, 'grams');
  return {
    text: `${what} ${quantity} ${unit}: ${kcal} kcal, ${protein} g di proteine`,
    spoken: `${what} ${quantity} ${unit === 'ml' ? 'millilitri' : 'grammi'}: ${kcal} kcal, ${protein} grammi di proteine`,
  };
}
