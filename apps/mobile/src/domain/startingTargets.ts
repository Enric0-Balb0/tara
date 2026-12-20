/**
 * I target da cui partire (RF-160), dalle misure dell'utente: metabolismo basale con la formula di
 * Mifflin-St Jeor, per gli allenamenti, più o meno l'obiettivo. È una stima che l'utente conferma
 * o cambia, calcolata sul telefono: nessun dato esce per farla.
 */

import { formatNumber } from './format';
import { KCAL_PER_GRAM } from './nutrition';
import { type Activity, GOALS, type Goal, type Sex } from './profile';
import { formatTargetInput, type MacroTargets } from './targets';

export interface Measures {
  sex: Sex;
  ageYears: number;
  heightCm: number;
  weightKg: number;
  activity: Activity;
}

const ACTIVITY_FACTOR: Record<Activity, number> = {
  '0-1': 1.2,
  '2-3': 1.375,
  '4-5': 1.55,
  '6+': 1.725,
};

const GOAL_FACTOR: Record<Goal, number> = { cut: 0.8, maintenance: 1, bulk: 1.1 };

/** Grammi per chilo di peso: quanti se ne propongono, e fin dove si scende se non ci stanno. */
const PROTEIN_PER_KG = { usual: 2, least: 1.6 } as const;
const FAT_PER_KG = { usual: 0.9, least: 0.6 } as const;

/** Sopra questo BMI proteine e grassi si contano sul peso che lo darebbe. */
const REFERENCE_BMI = 30;
/** Sotto questo BMI il Cut non propone un deficit. */
const LOW_BMI = 18.5;

const KCAL_STEP = 10;

export interface StartingTargets {
  target: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
  /** I grammi per chilo usati davvero: meno del solito se non ci stavano nelle calorie. */
  proteinPerKg: number;
  fatPerKg: number;
  /** Il peso su cui si contano proteine e grassi, se non è quello scritto. */
  referenceKg: number | null;
  /**
   * Cosa ha frenato il Cut: `basal` si è fermato al metabolismo basale, `lowWeight` il peso è già
   * basso e si propone il mantenimento.
   */
  limit: 'basal' | 'lowWeight' | null;
}

/** Calorie consumate a riposo (Mifflin-St Jeor). */
export function basalKcal({ sex, ageYears, heightCm, weightKg }: Measures): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === 'male' ? 5 : -161);
}

/**
 * I target proposti: calorie alla decina e macro interi, così i macro fanno le calorie a meno
 * dell'arrotondamento (`macroBalance`) senza sembrare più precisi di una stima.
 */
export function startingTargets(goal: Goal, measures: Measures): StartingTargets {
  const { weightKg, activity } = measures;
  const squareMetres = (measures.heightCm / 100) ** 2;
  const bmi = weightKg / squareMetres;
  const lowWeight = goal === 'cut' && bmi < LOW_BMI;
  const basal = basalKcal(measures);
  const wanted =
    basal * ACTIVITY_FACTOR[activity] * (lowWeight ? GOAL_FACTOR.maintenance : GOAL_FACTOR[goal]);
  // Anche l'arrotondamento resta sopra il metabolismo basale.
  const kcal = Math.max(
    Math.round(wanted / KCAL_STEP) * KCAL_STEP,
    Math.ceil(basal / KCAL_STEP) * KCAL_STEP,
  );

  const heavy = bmi > REFERENCE_BMI;
  const kg = heavy ? REFERENCE_BMI * squareMetres : weightKg;
  // Se non ci stanno si riducono prima i grassi, poi le proteine.
  const fatRoom = (kcal - PROTEIN_PER_KG.usual * kg * KCAL_PER_GRAM.protein) / KCAL_PER_GRAM.fat;
  const fatPerKg = clamp(fatRoom / kg, FAT_PER_KG);
  const proteinRoom = (kcal - fatPerKg * kg * KCAL_PER_GRAM.fat) / KCAL_PER_GRAM.protein;
  const proteinPerKg = clamp(proteinRoom / kg, PROTEIN_PER_KG);
  const protein_g = Math.round(proteinPerKg * kg);
  const fat_g = Math.round(fatPerKg * kg);
  const left = kcal - protein_g * KCAL_PER_GRAM.protein - fat_g * KCAL_PER_GRAM.fat;
  const carbs_g = Math.max(0, Math.round(left / KCAL_PER_GRAM.carbs));

  return {
    target: { kcal, protein_g, carbs_g, fat_g },
    proteinPerKg,
    fatPerKg,
    referenceKg: heavy ? kg : null,
    limit: lowWeight ? 'lowWeight' : wanted < basal ? 'basal' : null,
  };
}

function clamp(value: number, { usual, least }: { usual: number; least: number }): number {
  return Math.min(usual, Math.max(least, value));
}

/** "2", "0,9", "0,85": al massimo due decimali, senza zeri in fondo. */
const perKg = (value: number) => formatNumber(value, 2).replace(/,?0+$/, '');

const SESSIONS: Record<Activity, string> = {
  '0-1': '0–1',
  '2-3': '2–3',
  '4-5': '4–5',
  '6+': '6 o più',
};

/** Come è fatto il conto, in parole: la formula, poi le eventuali eccezioni, una per riga. */
export function explainStartingTargets(
  goal: Goal,
  activity: Activity,
  { target, proteinPerKg, fatPerKg, referenceKg, limit }: StartingTargets,
): string[] {
  const label = GOALS.find(({ key }) => key === goal)!.label;
  const shift =
    goal === 'cut' && limit === null
      ? `, 20% in meno per il ${label}`
      : goal === 'bulk'
        ? `, 10% in più per il ${label}`
        : '';
  const lines = [
    `Formula di Mifflin-St Jeor con ${SESSIONS[activity]} allenamenti a settimana${shift}. ` +
      `Proteine: ${perKg(proteinPerKg)} g per chilo. Grassi: ${perKg(fatPerKg)} g per chilo.` +
      (target.carbs_g > 0 ? ' Il resto in carboidrati.' : ''),
  ];
  if (limit === 'basal') {
    lines.push('Il Cut si ferma alle calorie che consumi a riposo: non scendo sotto.');
  }
  if (limit === 'lowWeight') {
    lines.push(
      'Per la tua altezza il peso è già basso: al posto del Cut ti propongo il mantenimento.',
    );
  }
  if (referenceKg !== null) {
    lines.push(
      `Proteine e grassi sono contati su ${formatNumber(referenceKg, 0)} kg, in rapporto alla tua altezza.`,
    );
  }
  return lines;
}

/** Il target in vigore, quello che la proposta sostituirebbe; null se non ce n'è uno. */
export function currentTargetText(target: MacroTargets): string | null {
  const parts = [
    [target.kcal, 'kcal'],
    [target.protein_g, 'g di proteine'],
    [target.carbs_g, 'g di carboidrati'],
    [target.fat_g, 'g di grassi'],
  ] as const;
  const written = parts
    .filter(([value]) => value !== null)
    .map(([value, unit]) => `${formatTargetInput(value)} ${unit}`);
  return written.length === 0 ? null : `Adesso: ${written.join(', ')}.`;
}
