/** Fonti dei valori nutrizionali, come si nominano nella scheda e in "Fonti dei dati" (RNF-10). */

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

/** Le condizioni di Open Food Facts: nome, licenze e link (world.openfoodfacts.org/terms-of-use). */
export const OPEN_FOOD_FACTS_ATTRIBUTION =
  '© Open Food Facts contributors. Banca dati con Open Database License (ODbL), contenuti con Database Contents License (DbCL).';

export interface DataSource {
  source: FoodSource;
  name: string;
  /** Che cosa viene da qui. */
  use: string;
  citation: string;
  link?: { label: string; url: string };
}

/** La pagina "Fonti dei dati": tutte le banche dati da cui Tara prende valori. */
export const DATA_SOURCES: readonly DataSource[] = [
  {
    source: 'ciqual',
    name: 'CIQUAL',
    use: 'Valori nutrizionali degli alimenti generici',
    citation: CIQUAL_ATTRIBUTION,
  },
  {
    source: 'bls',
    name: 'BLS',
    use: 'Alcuni alimenti e valori',
    citation: BLS_ATTRIBUTION,
  },
  {
    source: 'usda',
    name: 'USDA',
    use: 'Pochi alimenti che mancano alle altre tabelle',
    citation:
      'U.S. Department of Agriculture. FoodData Central, SR Legacy. CC0 1.0. Nomi tradotti in italiano da Tara.',
  },
  {
    source: 'open_food_facts',
    name: 'Open Food Facts',
    use: 'Prodotti trovati con il codice a barre',
    citation: OPEN_FOOD_FACTS_ATTRIBUTION,
    link: { label: 'openfoodfacts.org', url: 'https://world.openfoodfacts.org/' },
  },
];

/** "CIQUAL, BLS, USDA, Open Food Facts", per la riga in Impostazioni. */
export const SOURCES_SUMMARY = DATA_SOURCES.map(({ name }) => name).join(', ');
