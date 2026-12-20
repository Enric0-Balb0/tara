/**
 * La scheda di un tipo di giornata nel Piano (RF-50, RF-61): i campi come testo, la loro
 * lettura e ciò che si è scritto e non ancora salvato. Un campo vuoto è un target non impostato.
 */

import { formatTargetInput, type MacroTargets, parseTargetInput } from './targets';
import { formatLitresInput, parseLitres } from './water';

/** Un tipo di giornata com'è salvato, o come lo si vuole salvare. */
export interface DayTypeValues {
  name: string;
  target: MacroTargets;
  waterMl: number | null;
}

/** I campi della scheda; l'acqua è in litri. */
export interface DayTypeForm {
  name: string;
  kcal: string;
  protein_g: string;
  carbs_g: string;
  fat_g: string;
  water: string;
}

export type DayTypeField = keyof DayTypeForm;

/** Solo i campi toccati: gli altri seguono ciò che è salvato, anche se cambia da fuori. */
export type DayTypeDraft = Partial<DayTypeForm>;

export const NO_TARGET: MacroTargets = {
  kcal: null,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
};

const TARGET_FIELDS = ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;

/**
 * I campi della scheda: ciò che è salvato, con sopra ciò che si sta scrivendo. Con `nameShown`
 * false (un tipo solo, niente campo del nome) un nome scritto prima e non salvato non conta:
 * vuoto bloccherebbe "Salva" senza farsi vedere, a metà si salverebbe di nascosto.
 */
export function dayTypeForm(
  saved: DayTypeValues,
  draft: DayTypeDraft = {},
  nameShown = true,
): DayTypeForm {
  const form = {
    name: saved.name,
    kcal: formatTargetInput(saved.target.kcal),
    protein_g: formatTargetInput(saved.target.protein_g),
    carbs_g: formatTargetInput(saved.target.carbs_g),
    fat_g: formatTargetInput(saved.target.fat_g),
    water: formatLitresInput(saved.waterMl),
    ...draft,
  };
  return nameShown ? form : { ...form, name: saved.name };
}

export interface DayTypeReading {
  /** I valori scritti; un campo non valido vale null. */
  values: DayTypeValues;
  invalid: ReadonlySet<DayTypeField>;
  /** Cosa non va, in parole; null se si può salvare. */
  error: string | null;
  /** C'è qualcosa di diverso da ciò che è salvato. */
  changed: boolean;
}

export function readDayTypeForm(form: DayTypeForm, saved: DayTypeValues): DayTypeReading {
  const invalid = new Set<DayTypeField>();
  const target = { ...NO_TARGET };
  for (const field of TARGET_FIELDS) {
    const parsed = parseTargetInput(form[field]);
    if (parsed === undefined) invalid.add(field);
    else target[field] = parsed;
  }
  const badTarget = invalid.size > 0;
  const waterMl = parseLitres(form.water);
  if (waterMl === undefined) invalid.add('water');
  const name = form.name.trim();
  if (name === '') invalid.add('name');
  const values = { name, target, waterMl: waterMl ?? null };
  return {
    values,
    invalid,
    error: badTarget
      ? 'Scrivi solo numeri, con la virgola per i decimali.'
      : invalid.has('water')
        ? 'L’acqua si scrive in litri, per esempio 2,5.'
        : invalid.has('name')
          ? 'Il tipo di giornata ha bisogno di un nome.'
          : null,
    changed: invalid.size > 0 || !sameDayType(values, saved),
  };
}

export function sameTarget(a: MacroTargets, b: MacroTargets): boolean {
  return TARGET_FIELDS.every((field) => a[field] === b[field]);
}

function sameDayType(a: DayTypeValues, b: DayTypeValues): boolean {
  return a.name === b.name && a.waterMl === b.waterMl && sameTarget(a.target, b.target);
}

/**
 * Le modifiche dell'utente portate sui valori di adesso: un campo che non ha cambiato rispetto a
 * ciò che vedeva (`shown`) resta com'è in `current`, anche se nel frattempo la sincronizzazione
 * l'ha aggiornato.
 */
export function applyDayTypeChanges(
  current: DayTypeValues,
  shown: DayTypeValues,
  values: DayTypeValues,
): DayTypeValues {
  const target = { ...current.target };
  for (const field of TARGET_FIELDS) {
    if (values.target[field] !== shown.target[field]) target[field] = values.target[field];
  }
  return {
    name: values.name === shown.name ? current.name : values.name,
    target,
    waterMl: values.waterMl === shown.waterMl ? current.waterMl : values.waterMl,
  };
}

/**
 * Ciò che resta da salvare dopo un salvataggio riuscito: i campi ancora come quando è partito
 * sono salvati, quelli riscritti nel frattempo no.
 */
export function draftAfterSave(draft: DayTypeDraft, submitted: DayTypeDraft): DayTypeDraft {
  return Object.fromEntries(
    Object.entries(draft).filter(([field, text]) => submitted[field as DayTypeField] !== text),
  );
}
