/**
 * Regole nutrizionali deterministiche usate dal form etichetta (RF-15, RF-16).
 * Tutti i valori sono riferiti a 100 g o 100 ml del prodotto.
 */

/** kcal per grammo secondo i fattori del Reg. UE 1169/2011, allegato XIV. */
export const KCAL_PER_GRAM = {
  protein: 4,
  carbs: 4,
  fat: 9,
  fiber: 2,
} as const;

export interface Macros {
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Le etichette UE possono ometterle: in quel caso valgono 0 nel calcolo. */
  fiberG?: number;
}

/** Energia attesa dai macronutrienti dichiarati. */
export function expectedKcal(macros: Macros): number {
  return (
    macros.proteinG * KCAL_PER_GRAM.protein +
    macros.carbsG * KCAL_PER_GRAM.carbs +
    macros.fatG * KCAL_PER_GRAM.fat +
    (macros.fiberG ?? 0) * KCAL_PER_GRAM.fiber
  );
}

export interface KcalCheck {
  expectedKcal: number;
  /** Scarto relativo tra kcal dichiarate e attese (0.1 = 10%). */
  relativeError: number;
  ok: boolean;
}

/**
 * Confronta le kcal dichiarate con quelle attese dai macro.
 * Uno scarto oltre la tolleranza indica di solito un errore di lettura dell'etichetta.
 */
export function checkDeclaredKcal(
  declaredKcal: number,
  macros: Macros,
  tolerance = 0.1,
): KcalCheck {
  const expected = expectedKcal(macros);
  const reference = Math.max(declaredKcal, expected);
  const relativeError = reference === 0 ? 0 : Math.abs(declaredKcal - expected) / reference;
  return { expectedKcal: expected, relativeError, ok: relativeError <= tolerance };
}

/** Le etichette UE riportano il sale: sodio (mg) = sale (g) / 2,5 × 1000. */
export function sodiumMgFromSaltG(saltG: number): number {
  return (saltG / 2.5) * 1000;
}

/** Quanta parte delle calorie viene da ogni macro, in percentuali intere. */
export interface CalorieShares {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

/**
 * Da dove vengono le calorie dei macro, in percentuali intere che sommano a 100 (i punti che
 * mancano vanno ai resti più grandi). Null se un macro manca, perché la proporzione sarebbe
 * falsa, o se non ci sono calorie.
 */
export function calorieShares(macros: {
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
}): CalorieShares | null {
  const { protein_g, carbs_g, fat_g } = macros;
  if (protein_g === null || carbs_g === null || fat_g === null) return null;
  const kcal = [
    protein_g * KCAL_PER_GRAM.protein,
    carbs_g * KCAL_PER_GRAM.carbs,
    fat_g * KCAL_PER_GRAM.fat,
  ];
  const sum = kcal.reduce((total, value) => total + value, 0);
  if (sum <= 0) return null;
  const exact = kcal.map((value) => (value * 100) / sum);
  const whole = exact.map(Math.floor);
  const missing = 100 - whole.reduce((total, value) => total + value, 0);
  exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest)
    .slice(0, missing)
    .forEach(({ index }) => {
      whole[index]! += 1;
    });
  return { protein_g: whole[0]!, carbs_g: whole[1]!, fat_g: whole[2]! };
}
