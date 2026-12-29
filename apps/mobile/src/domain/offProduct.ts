/**
 * Un prodotto di Open Food Facts (risposta di `GET /v1/products/{barcode}`) e il suo
 * passaggio nel form "Nuovo alimento" (RF-11, RF-12). L'app non calcola niente sui valori: li
 * riporta nei campi dell'etichetta, e ogni campo ricorda se è ancora quello di Open Food
 * Facts o se l'utente l'ha scritto o corretto (principio 2).
 */

import type { BaseUnit } from './food';
import { type FoodGroup, isFoodGroup } from './foodGroup';
import { type FoodTexts, foodTextsOf, LABEL_FIELDS } from './foodForm';

export interface OffProduct {
  barcode: string;
  name: string | null;
  brand: string | null;
  baseUnit: BaseUnit;
  servingG: number | null;
  /** Per 100 g o 100 ml, solo i nutrienti presenti nella scheda. */
  values: Readonly<Record<string, number>>;
  /** Tra `energy_kcal`, `protein_g`, `carbs_g`, `fat_g`, quelli assenti (kJ conta per le kcal). */
  missingMacros: readonly string[];
  /**
   * Categoria della Dispensa secondo Open Food Facts: null se non la sa o l'app non la conosce,
   * assente se il server è di una versione che non la manda.
   */
  group?: FoodGroup | null;
}

export type OffProvenance = 'open_food_facts' | 'manual';

/** Il testo con cui un campo è stato precompilato e da dove viene. */
export type FieldBaseline = Readonly<Record<string, { text: string; provenance: OffProvenance }>>;

export const MISSING_VALUES_NOTICE = "Dati di Open Food Facts incompleti. Completa con i valori dell’etichetta.";

const MACROS = ['energy_kcal', 'protein_g', 'carbs_g', 'fat_g'];
const KNOWN_CODES = new Set(LABEL_FIELDS.map((field) => field.code).concat('sodium_mg'));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/** La risposta del backend come `OffProduct`, o null se non ha la forma attesa. */
export function parseProduct(json: unknown): OffProduct | null {
  if (!isRecord(json)) return null;
  const { barcode, base_unit: baseUnit, values, serving_g: serving } = json;
  if (typeof barcode !== 'string' || (baseUnit !== 'g' && baseUnit !== 'ml') || !isRecord(values)) {
    return null;
  }
  const clean: Record<string, number> = {};
  for (const [code, amount] of Object.entries(values)) {
    if (KNOWN_CODES.has(code) && typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) {
      clean[code] = amount;
    }
  }
  const missing = Array.isArray(json.missing_macros)
    ? json.missing_macros.filter((code): code is string => MACROS.includes(code as string))
    : [];
  return {
    barcode,
    name: textOrNull(json.name),
    brand: textOrNull(json.brand),
    baseUnit,
    servingG: typeof serving === 'number' && serving > 0 ? serving : null,
    values: clean,
    missingMacros: missing,
    ...('food_group' in json ? { group: isFoodGroup(json.food_group) ? json.food_group : null } : {}),
  };
}

export interface Prefill {
  name: string;
  brand: string;
  unit: BaseUnit;
  servingName: string;
  servingGrams: string;
  texts: FoodTexts;
  /** I campi dell'etichetta precompilati, con il testo originale. */
  baseline: FieldBaseline;
  /** I campi dell'etichetta mancanti da evidenziare (RF-12). */
  missing: string[];
  notice: string | null;
  /** Da salvare con l'alimento, se il codice a barre resta questo. */
  barcode: string;
  group: FoodGroup | null | undefined;
}

export function prefillFromProduct(product: OffProduct): Prefill {
  // Il sodio si ricava dal sale nel form (RF-16): non si copia da Open Food Facts.
  const { sodium_mg: _sodium, ...values } = product.values;
  const texts = foodTextsOf(values, []);
  const baseline: Record<string, { text: string; provenance: OffProvenance }> = {};
  for (const [code, text] of Object.entries(texts)) {
    if (text !== '') baseline[code] = { text, provenance: 'open_food_facts' };
  }
  const servingGrams = foodTextsOf({ energy_kcal: product.servingG }, [])['energy_kcal'] ?? '';
  return {
    name: product.name ?? '',
    brand: product.brand ?? '',
    unit: product.baseUnit,
    servingName: '',
    servingGrams,
    texts,
    baseline,
    missing: [...product.missingMacros],
    notice: product.missingMacros.length > 0 ? MISSING_VALUES_NOTICE : null,
    barcode: product.barcode,
    group: product.group,
  };
}

/**
 * La provenienza di ogni campo scritto: quella di Open Food Facts se il testo è ancora quello
 * precompilato, `manual` se l'utente l'ha scritto o corretto. Un campo vuoto non ha provenienza.
 */
export function provenancesOf(
  texts: Readonly<Record<string, string>>,
  baseline: FieldBaseline,
): Record<string, OffProvenance> {
  const result: Record<string, OffProvenance> = {};
  for (const [code, raw] of Object.entries(texts)) {
    const text = raw.trim();
    if (text === '') continue;
    const original = baseline[code];
    result[code] = original && original.text === text ? original.provenance : 'manual';
  }
  return result;
}

/** Il prodotto come testo JSON nella forma del backend, per passarlo a un'altra schermata. */
export function serializeProduct(product: OffProduct): string {
  return JSON.stringify({
    barcode: product.barcode,
    name: product.name,
    brand: product.brand,
    base_unit: product.baseUnit,
    serving_g: product.servingG,
    values: product.values,
    missing_macros: product.missingMacros,
    ...(product.group === undefined ? {} : { food_group: product.group }),
  });
}
