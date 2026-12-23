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

/** Il Cut non propone meno di così, a meno che il mantenimento sia già sotto. */
const MIN_CUT_KCAL: Record<Sex, number> = { female: 1200, male: 1500 };
/** I carboidrati che si cerca di lasciare, riducendo grassi e proteine fino ai loro minimi. */
const MIN_CARBS_G = 100;

export interface StartingTargets {
  target: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
  /** I grammi per chilo usati davvero: meno del solito se non ci stavano nelle calorie. */
  proteinPerKg: number;
  fatPerKg: number;
  /** Il peso su cui si contano proteine e grassi, se al chilo non è quello scritto. */
  referenceKg: number | null;
  /**
   * Cosa ha frenato il Cut: `basal` si è fermato al metabolismo basale, `minimum` al minimo di
   * calorie. Propongono invece il mantenimento `maintenance`, perché è già sotto il minimo, e
   * `lowWeight`, perché il peso è già basso.
   */
  limit: 'basal' | 'minimum' | 'maintenance' | 'lowWeight' | null;
}

/** Calorie consumate a riposo (Mifflin-St Jeor). */
export function basalKcal({ sex, ageYears, heightCm, weightKg }: Measures): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === 'male' ? 5 : -161);
}

const roundKcal = (kcal: number) => Math.round(kcal / KCAL_STEP) * KCAL_STEP;

/**
 * Le calorie del Cut: il 20% in meno, ma non sotto il metabolismo basale né sotto il minimo per il
 * sesso, e mai sopra il mantenimento. Con un peso già basso si resta al mantenimento.
 */
function cutKcal(
  basal: number,
  maintenance: number,
  sex: Sex,
  lowWeight: boolean,
): Pick<StartingTargets, 'limit'> & { kcal: number } {
  const most = roundKcal(maintenance);
  if (lowWeight) return { kcal: most, limit: 'lowWeight' };
  const wanted = roundKcal(maintenance * GOAL_FACTOR.cut);
  // Anche l'arrotondamento resta sopra il metabolismo basale.
  const rest = Math.ceil(basal / KCAL_STEP) * KCAL_STEP;
  const least = Math.max(rest, MIN_CUT_KCAL[sex]);
  if (wanted >= least) return { kcal: wanted, limit: null };
  if (least > most) return { kcal: most, limit: 'maintenance' };
  return { kcal: least, limit: least === rest ? 'basal' : 'minimum' };
}

/**
 * I target proposti: calorie alla decina e macro interi, così i macro fanno le calorie a meno
 * dell'arrotondamento (`macroBalance`) senza sembrare più precisi di una stima.
 */
export function startingTargets(goal: Goal, measures: Measures): StartingTargets {
  const { sex, weightKg, activity } = measures;
  const squareMetres = (measures.heightCm / 100) ** 2;
  const bmi = weightKg / squareMetres;
  const basal = basalKcal(measures);
  const maintenance = basal * ACTIVITY_FACTOR[activity];
  const { kcal, limit } =
    goal === 'cut'
      ? cutKcal(basal, maintenance, sex, bmi < LOW_BMI)
      : { kcal: roundKcal(maintenance * GOAL_FACTOR[goal]), limit: null };

  const kg = bmi > REFERENCE_BMI ? REFERENCE_BMI * squareMetres : weightKg;
  // Per lasciare posto ai carboidrati si riducono prima i grassi, poi le proteine, di quanto basta.
  const room = kcal - MIN_CARBS_G * KCAL_PER_GRAM.carbs;
  const usualProteinKcal = Math.round(PROTEIN_PER_KG.usual * kg) * KCAL_PER_GRAM.protein;
  const fat = fit((room - usualProteinKcal) / KCAL_PER_GRAM.fat, kg, FAT_PER_KG);
  const fatKcal = fat.grams * KCAL_PER_GRAM.fat;
  const protein = fit((room - fatKcal) / KCAL_PER_GRAM.protein, kg, PROTEIN_PER_KG);
  const left = kcal - protein.grams * KCAL_PER_GRAM.protein - fatKcal;
  const carbs_g = Math.max(0, Math.round(left / KCAL_PER_GRAM.carbs));

  return {
    target: { kcal, protein_g: protein.grams, carbs_g, fat_g: fat.grams },
    proteinPerKg: protein.perKg,
    fatPerKg: fat.perKg,
    referenceKg: Math.round(kg) === Math.round(weightKg) ? null : kg,
    limit,
  };
}

/** I grammi interi che ci stanno in `room`, tra il solito e il minimo per chilo. */
function fit(
  room: number,
  kg: number,
  { usual, least }: { usual: number; least: number },
): { grams: number; perKg: number } {
  const most = Math.round(usual * kg);
  if (room >= most) return { grams: most, perKg: usual };
  const fewest = Math.round(least * kg);
  const grams = Math.floor(room);
  return grams > fewest ? { grams, perKg: grams / kg } : { grams: fewest, perKg: least };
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
      ? `, ridotta del 20% per il ${label}`
      : goal === 'bulk'
        ? `, aumentata del 10% per il ${label}`
        : '';
  const lines = [
    `Stima con la formula di Mifflin-St Jeor e ${SESSIONS[activity]} allenamenti a settimana${shift}. ` +
      `Proteine: ${perKg(proteinPerKg)} g per kg. Grassi: ${perKg(fatPerKg)} g per kg.` +
      (target.carbs_g > 0 ? ' Carboidrati: calorie restanti.' : ''),
  ];
  if (limit === 'basal') {
    lines.push('Nel Cut il target di calorie non scende sotto il consumo a riposo (metabolismo basale).');
  }
  if (limit === 'minimum') {
    lines.push(`Nel Cut il target di calorie non scende sotto ${target.kcal} kcal.`);
  }
  if (limit === 'maintenance') {
    lines.push(
      'Le calorie del Mantenimento sono già sotto il limite minimo del Cut: i target proposti sono quelli del Mantenimento.',
    );
  }
  if (limit === 'lowWeight') {
    lines.push(
      'Il rapporto tra peso e altezza è sotto la soglia per il Cut: i target proposti sono quelli del Mantenimento.',
    );
  }
  if (referenceKg !== null) {
    lines.push(
      `Proteine e grassi sono calcolati su ${formatNumber(referenceKg, 0)} kg, in base all’altezza.`,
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
  return written.length === 0 ? null : `Target attuali: ${written.join(', ')}.`;
}
