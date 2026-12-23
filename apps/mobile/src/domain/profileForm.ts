/**
 * I campi di "Obiettivo e dati personali" (RF-160): come partono, come si leggono e che cosa non va. Un
 * campo vuoto non ha un valore predefinito: niente sesso o allenamenti scelti al posto dell'utente.
 */

import { dayLabel, DEFAULT_MEAL_SLOTS } from './diary';
import { formatNumber } from './format';
import {
  type Activity,
  ageIn,
  birthYearFrom,
  cleanName,
  type Goal,
  type Profile,
  type Sex,
} from './profile';
import type { Measures } from './startingTargets';
import type { WeightPoint } from './weight';

export type MealCount = 3 | 4 | 5 | 6;

export const MEAL_COUNTS: readonly MealCount[] = [3, 4, 5, 6];

export interface ProfileForm {
  name: string;
  goal: Goal | null;
  sex: Sex | null;
  age: string;
  height: string;
  weight: string;
  activity: Activity | null;
  meals: MealCount;
}

const MIN_AGE = 18;
const MAX_AGE = 100;
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 230;
const MIN_WEIGHT = 30;
const MAX_WEIGHT = 300;

/** Un peso come lo mostra il campo: "82,4", "80". */
export function weightText(kg: number | null): string {
  return kg === null ? '' : formatNumber(kg, 1).replace(/,0$/, '');
}

/** I campi di partenza: ciò che è salvato, e il peso della pesata recente se c'è. */
export function startProfileForm(
  profile: Profile | null,
  recentKg: number | null,
  year: number,
): ProfileForm {
  const birthYear = profile?.birth_year ?? null;
  return {
    name: profile?.name ?? '',
    goal: profile?.goal ?? null,
    sex: profile?.sex ?? null,
    age: birthYear === null ? '' : String(ageIn(birthYear, year)),
    height: profile?.height_cm == null ? '' : String(profile.height_cm),
    weight: weightText(recentKg),
    activity: profile?.activity ?? null,
    meals: 5,
  };
}

export type MeasureField = 'sex' | 'age' | 'height' | 'weight' | 'activity';

/** Un intero scritto a mano; null se non lo è. */
const parseInteger = (text: string) => (/^\d{1,4}$/.test(text.trim()) ? Number(text) : null);

/** Un peso con al massimo un decimale, con la virgola o il punto; null se non lo è. */
function parseWeight(text: string): number | null {
  const trimmed = text.trim();
  return /^\d{1,3}([.,]\d)?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : null;
}

/** Il peso scritto è ancora quello della pesata recente. */
function sameWeight(form: ProfileForm, recentKg: number | null): boolean {
  return recentKg !== null && parseWeight(form.weight) === parseWeight(weightText(recentKg));
}

/** Le misure scritte, o che cosa non va in ogni campo. */
export function readMeasures(
  form: ProfileForm,
  recentKg: number | null,
): { measures: Measures | null; errors: Partial<Record<MeasureField, string>> } {
  const errors: Partial<Record<MeasureField, string>> = {};
  if (form.sex === null) errors.sex = 'Seleziona un’opzione: è necessaria per il calcolo.';
  const age = parseInteger(form.age);
  if (age === null) errors.age = 'Inserisci l’età in anni.';
  else if (age < MIN_AGE) errors.age = 'Tara è riservata a chi ha almeno 18 anni.';
  else if (age > MAX_AGE) errors.age = `Inserisci un’età tra ${MIN_AGE} e ${MAX_AGE} anni.`;
  const height = parseInteger(form.height);
  if (height === null) errors.height = 'Inserisci l’altezza in centimetri, ad esempio 178.';
  else if (height < MIN_HEIGHT || height > MAX_HEIGHT) {
    errors.height = `Inserisci un’altezza tra ${MIN_HEIGHT} e ${MAX_HEIGHT} cm.`;
  }
  const weight = sameWeight(form, recentKg) ? recentKg : parseWeight(form.weight);
  if (weight === null) errors.weight = 'Inserisci il peso in chili, ad esempio 82,4.';
  else if (weight < MIN_WEIGHT || weight > MAX_WEIGHT) {
    errors.weight = `Inserisci un peso tra ${MIN_WEIGHT} e ${MAX_WEIGHT} kg.`;
  }
  if (form.activity === null) errors.activity = 'Seleziona il numero di allenamenti a settimana.';
  if (
    Object.keys(errors).length > 0 ||
    form.sex === null ||
    age === null ||
    height === null ||
    weight === null ||
    form.activity === null
  ) {
    return { measures: null, errors };
  }
  return {
    measures: {
      sex: form.sex,
      ageYears: age,
      heightCm: height,
      weightKg: weight,
      activity: form.activity,
    },
    errors,
  };
}

/** Il peso da segnare come pesata di oggi; null se è ancora quello della pesata recente. */
export function weightToSave(form: ProfileForm, recentKg: number | null): number | null {
  return sameWeight(form, recentKg) ? null : parseWeight(form.weight);
}

/** Sotto le misure: da quale pesata viene il peso, o che cosa diventa. */
export function weightNote(form: ProfileForm, recent: WeightPoint | null): string {
  return recent !== null && sameWeight(form, recent.kg)
    ? `Il peso è quello della pesata di ${dayLabel(recent.date)}.`
    : 'Il peso verrà registrato come pesata di oggi.';
}

/** Arriva un'altra pesata: il campo la segue solo se non è stato toccato. */
export function refreshWeight(
  form: ProfileForm,
  shownKg: number | null,
  recentKg: number | null,
): ProfileForm {
  return form.weight === weightText(shownKg) ? { ...form, weight: weightText(recentKg) } : form;
}

/** Il profilo da salvare: l'anno di nascita al posto dell'età, il peso resta fuori. */
export function profileFromForm(
  form: ProfileForm,
  goal: Goal,
  measures: Measures,
  year: number,
): Omit<Profile, 'done_at'> {
  return {
    name: cleanName(form.name),
    goal,
    sex: measures.sex,
    birth_year: birthYearFrom(measures.ageYears, year),
    height_cm: measures.heightCm,
    activity: measures.activity,
  };
}

/** I predefiniti che non ci sono con tre o quattro pasti. */
const LEFT_OUT: Partial<Record<MealCount, readonly string[]>> = {
  3: ['Spuntino', 'Merenda'],
  4: ['Spuntino'],
};

const SIXTH_MEAL = { name: 'Spuntino serale', time: '22:00' };

/** I pasti della giornata per quanti se ne fanno: cinque sono i predefiniti. */
export function mealsFor(count: MealCount): readonly { name: string; time: string }[] {
  const kept = DEFAULT_MEAL_SLOTS.filter((meal) => !LEFT_OUT[count]?.includes(meal.name));
  return count === 6 ? [...kept, SIXTH_MEAL] : kept;
}
