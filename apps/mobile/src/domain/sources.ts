/** Fonti dei valori nutrizionali, come si nominano nella scheda e nel profilo (RNF-10). */

import type { FoodSource } from './food';

const LABELS: Record<FoodSource, string> = {
  ciqual: 'CIQUAL 2025 (Anses)',
  bls: 'BLS 4.0 (Max Rubner-Institut)',
  usda: 'USDA FoodData Central',
  open_food_facts: 'Open Food Facts',
  label: 'Etichetta',
  manual: 'Inserito a mano',
  recipe: 'Ricetta',
};

export function sourceLabel(source: FoodSource | null): string | null {
  return source === null ? null : LABELS[source];
}

/** Citazione richiesta dalla Licence Ouverte / Etalab 2.0 (docs/requisiti.md, Fonti dati). */
export const CIQUAL_ATTRIBUTION =
  'Anses. 2025. Table de composition nutritionnelle des aliments Ciqual. Licence Ouverte / Etalab 2.0. Nomi tradotti in italiano da Tara.';

/** Citazione richiesta dalla CC BY 4.0, per gli alimenti e i valori che CIQUAL non ha. */
export const BLS_ATTRIBUTION =
  'Max Rubner-Institut. 2025. Bundeslebensmittelschlüssel (BLS) 4.0. CC BY 4.0. Nomi tradotti in italiano da Tara.';
