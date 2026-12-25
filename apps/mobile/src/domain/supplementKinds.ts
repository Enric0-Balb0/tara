/**
 * I tipi di integratore da cui scegliere (RF-80): nome, sinonimi, categoria e forma più comune.
 * **Nessuna dose**: quella la copia chi usa l'app dalla sua confezione.
 *
 * I nomi vengono dalle vitamine e dai minerali ammessi negli integratori (allegato I della
 * direttiva 2002/46/CE, come sostituito dal regolamento (CE) 1170/2009) e dall'elenco del
 * Ministero della Salute «Altri nutrienti e altre sostanze ad effetto nutritivo o fisiologico»
 * (ottobre 2022), più le piante e le combinazioni più comuni. L'elenco non è completo e non dice
 * che un integratore serva: ciò che manca si aggiunge con il suo nome. Tra i sinonimi niente
 * disturbi né effetti: cercare «sonno» e trovare un prodotto sarebbe un consiglio.
 */

import { searchKey, searchWords } from './search';
import type { DoseUnit } from './supplements';

export const KIND_GROUPS = [
  { key: 'vitamins', label: 'Vitamine' },
  { key: 'minerals', label: 'Minerali' },
  { key: 'sport', label: 'Sport e aminoacidi' },
  { key: 'gut', label: 'Grassi, fibre e digestione' },
  { key: 'other', label: 'Altre sostanze e piante' },
] as const;

export type KindGroup = (typeof KIND_GROUPS)[number]['key'];

export interface SupplementKind {
  key: string;
  name: string;
  group: KindGroup;
  /** La forma più comune, solo per partire: si cambia nella scheda. */
  unit: DoseUnit;
}

/** Codice, nome, categoria, forma, sinonimi. */
const ROWS: readonly (readonly [string, string, KindGroup, DoseUnit, string])[] = [
  ['vitamin_a', 'Vitamina A', 'vitamins', 'softgel', 'retinolo betacarotene'],
  ['vitamin_b1', 'Vitamina B1', 'vitamins', 'tablet', 'tiamina'],
  ['vitamin_b2', 'Vitamina B2', 'vitamins', 'tablet', 'riboflavina'],
  ['niacin', 'Vitamina B3', 'vitamins', 'tablet', 'niacina nicotinamide pp'],
  ['pantothenic_acid', 'Vitamina B5', 'vitamins', 'tablet', 'acido pantotenico'],
  ['vitamin_b6', 'Vitamina B6', 'vitamins', 'tablet', 'piridossina'],
  ['biotin', 'Biotina', 'vitamins', 'tablet', 'vitamina b7 h b8'],
  ['folic_acid', 'Acido folico', 'vitamins', 'tablet', 'vitamina b9 folato folati'],
  ['vitamin_b12', 'Vitamina B12', 'vitamins', 'tablet', 'cobalamina metilcobalamina'],
  ['b_complex', 'Complesso B', 'vitamins', 'tablet', 'vitamine del gruppo b'],
  ['vitamin_c', 'Vitamina C', 'vitamins', 'tablet', 'acido ascorbico'],
  ['vitamin_d', 'Vitamina D', 'vitamins', 'capsule', 'd3 colecalciferolo'],
  ['vitamin_d_k', 'Vitamina D e K', 'vitamins', 'capsule', 'd3 k2'],
  ['vitamin_e', 'Vitamina E', 'vitamins', 'softgel', 'tocoferolo'],
  ['vitamin_k', 'Vitamina K', 'vitamins', 'capsule', 'k2 menachinone'],
  ['multivitamin', 'Multivitaminico', 'vitamins', 'tablet', 'vitamine e minerali multiminerale'],
  ['calcium', 'Calcio', 'minerals', 'tablet', ''],
  ['magnesium', 'Magnesio', 'minerals', 'tablet', 'citrato bisglicinato supremo'],
  ['magnesium_potassium', 'Magnesio e potassio', 'minerals', 'sachet', 'sali minerali'],
  ['magnesium_b6', 'Magnesio e vitamina B6', 'minerals', 'tablet', ''],
  ['iron', 'Ferro', 'minerals', 'capsule', 'bisglicinato'],
  ['zinc', 'Zinco', 'minerals', 'tablet', 'picolinato'],
  ['zma', 'ZMA', 'minerals', 'capsule', 'zinco magnesio b6'],
  ['selenium', 'Selenio', 'minerals', 'tablet', ''],
  ['iodine', 'Iodio', 'minerals', 'tablet', ''],
  ['copper', 'Rame', 'minerals', 'tablet', ''],
  ['manganese', 'Manganese', 'minerals', 'tablet', ''],
  ['chromium', 'Cromo', 'minerals', 'tablet', 'picolinato'],
  ['molybdenum', 'Molibdeno', 'minerals', 'tablet', ''],
  ['potassium', 'Potassio', 'minerals', 'tablet', 'citrato cloruro'],
  ['potassium_salt', 'Sale arricchito di potassio', 'minerals', 'g', 'sale iposodico'],
  ['sodium', 'Sodio', 'minerals', 'capsule', 'sale pastiglie'],
  ['chloride', 'Cloruro', 'minerals', 'tablet', ''],
  ['fluoride', 'Fluoruro', 'minerals', 'tablet', 'fluoro'],
  ['phosphorus', 'Fosforo', 'minerals', 'tablet', ''],
  ['boron', 'Boro', 'minerals', 'tablet', ''],
  ['silicon', 'Silicio', 'minerals', 'capsule', 'equiseto'],
  ['electrolytes', 'Elettroliti', 'minerals', 'sachet', 'sali minerali'],
  ['creatine', 'Creatina', 'sport', 'g', 'monoidrato creapure'],
  ['beta_alanine', 'Beta alanina', 'sport', 'g', ''],
  ['caffeine', 'Caffeina', 'sport', 'tablet', 'caffe'],
  ['pre_workout', 'Pre-workout', 'sport', 'scoop', 'pre allenamento'],
  ['citrulline', 'Citrullina', 'sport', 'g', 'citrullina malato'],
  ['arginine', 'Arginina', 'sport', 'g', 'aakg'],
  ['bcaa', 'Aminoacidi ramificati', 'sport', 'g', 'bcaa leucina isoleucina valina'],
  ['eaa', 'Aminoacidi essenziali', 'sport', 'g', 'eaa'],
  ['glutamine', 'Glutammina', 'sport', 'g', ''],
  ['taurine', 'Taurina', 'sport', 'g', ''],
  ['glycine', 'Glicina', 'sport', 'g', ''],
  ['tyrosine', 'Tirosina', 'sport', 'capsule', ''],
  ['leucine', 'Leucina', 'sport', 'g', ''],
  ['carnitine', 'Carnitina', 'sport', 'capsule', 'l-carnitina acetil'],
  ['carnosine', 'Carnosina', 'sport', 'capsule', ''],
  ['hmb', 'HMB', 'sport', 'capsule', 'idrossimetilbutirrato'],
  ['betaine', 'Betaina', 'sport', 'g', 'trimetilglicina tmg'],
  ['ribose', 'Ribosio', 'sport', 'g', ''],
  ['ornithine', 'Ornitina', 'sport', 'capsule', 'okg'],
  ['alpha_ketoglutarate', 'Alfa-chetoglutarato', 'sport', 'capsule', 'akg'],
  ['aspartic_acid', 'Acido D-aspartico', 'sport', 'g', 'daa'],
  ['bicarbonate', 'Bicarbonato di sodio', 'sport', 'g', ''],
  ['nitrates', 'Nitrati da barbabietola', 'sport', 'ml', 'barbabietola succo'],
  ['glycerol', 'Glicerolo', 'sport', 'g', ''],
  ['omega3', 'Omega 3', 'gut', 'softgel', 'olio di pesce epa dha krill'],
  ['fish_oil_cod', 'Olio di fegato di merluzzo', 'gut', 'ml', ''],
  ['algae_oil', 'Omega 3 da alghe', 'gut', 'softgel', 'dha vegano'],
  ['cla', 'CLA', 'gut', 'softgel', 'acido linoleico coniugato'],
  ['mct', 'Olio MCT', 'gut', 'ml', ''],
  ['evening_primrose', 'Olio di enotera', 'gut', 'softgel', 'gla'],
  ['phytosterols', 'Fitosteroli', 'gut', 'vial', 'steroli vegetali'],
  ['lecithin', 'Lecitina', 'gut', 'softgel', 'fosfatidilcolina'],
  ['psyllium', 'Psillio', 'gut', 'g', 'fibra'],
  ['inulin', 'Inulina', 'gut', 'g', 'fibra prebiotico'],
  ['glucomannan', 'Glucomannano', 'gut', 'capsule', 'konjac'],
  ['guar', 'Gomma di guar', 'gut', 'g', 'fibra'],
  ['beta_glucans', 'Beta-glucani', 'gut', 'g', 'avena'],
  ['pectin', 'Pectine', 'gut', 'g', ''],
  ['probiotics', 'Probiotici', 'gut', 'capsule', 'fermenti lattici'],
  ['digestive_enzymes', 'Enzimi digestivi', 'gut', 'capsule', 'bromelina papaina'],
  ['lactase', 'Lattasi', 'gut', 'tablet', 'lattosio'],
  ['lactulose', 'Lattulosio', 'gut', 'ml', ''],
  ['butyrate', 'Butirrato', 'gut', 'capsule', ''],
  ['red_yeast_rice', 'Riso rosso fermentato', 'gut', 'capsule', 'monacolina k'],
  ['melatonin', 'Melatonina', 'other', 'tablet', ''],
  ['collagen', 'Collagene', 'other', 'g', 'peptidi'],
  ['hyaluronic_acid', 'Acido ialuronico', 'other', 'capsule', ''],
  ['glucosamine', 'Glucosamina', 'other', 'tablet', ''],
  ['chondroitin', 'Condroitina', 'other', 'tablet', 'condroitinsolfato'],
  ['msm', 'MSM', 'other', 'tablet', 'metilsulfonilmetano'],
  ['coenzyme_q10', 'Coenzima Q10', 'other', 'softgel', 'ubichinolo'],
  ['lipoic_acid', 'Acido alfa-lipoico', 'other', 'capsule', 'ala'],
  ['nac', 'N-acetilcisteina', 'other', 'capsule', 'nac'],
  ['glutathione', 'Glutatione', 'other', 'capsule', ''],
  ['inositol', 'Inositolo', 'other', 'g', 'mio-inositolo'],
  ['choline', 'Colina', 'other', 'capsule', 'cdp citicolina alfa gpc'],
  ['phosphatidylserine', 'Fosfatidilserina', 'other', 'capsule', ''],
  ['theanine', 'Teanina', 'other', 'capsule', 'l-teanina'],
  ['gaba', 'GABA', 'other', 'capsule', ''],
  ['tryptophan', 'Triptofano', 'other', 'capsule', '5-htp griffonia'],
  ['astaxanthin', 'Astaxantina', 'other', 'softgel', ''],
  ['lutein', 'Luteina e zeaxantina', 'other', 'softgel', ''],
  ['lycopene', 'Licopene', 'other', 'softgel', ''],
  ['resveratrol', 'Resveratrolo', 'other', 'capsule', ''],
  ['quercetin', 'Quercetina', 'other', 'capsule', ''],
  ['polyphenols', 'Polifenoli da olivo', 'other', 'capsule', 'idrossitirosolo'],
  ['spermidine', 'Spermidina', 'other', 'capsule', ''],
  ['pea', 'Palmitoiletanolamide', 'other', 'tablet', 'pea'],
  ['same', 'SAMe', 'other', 'tablet', 's-adenosilmetionina'],
  ['lactoferrin', 'Lattoferrina', 'other', 'capsule', ''],
  ['colostrum', 'Colostro', 'other', 'capsule', ''],
  ['isoflavones', 'Isoflavoni', 'other', 'tablet', 'soia'],
  ['d_mannose', 'D-mannosio', 'other', 'sachet', ''],
  ['ashwagandha', 'Ashwagandha', 'other', 'capsule', 'withania ksm-66'],
  ['rhodiola', 'Rodiola', 'other', 'capsule', 'rhodiola rosea'],
  ['ginseng', 'Ginseng', 'other', 'capsule', 'eleuterococco'],
  ['turmeric', 'Curcuma', 'other', 'capsule', 'curcumina'],
  ['green_tea', 'Tè verde', 'other', 'capsule', 'egcg catechine'],
  ['milk_thistle', 'Cardo mariano', 'other', 'capsule', 'silimarina'],
  ['valerian', 'Valeriana', 'other', 'tablet', ''],
  ['ginkgo', 'Ginkgo biloba', 'other', 'capsule', ''],
  ['garlic', 'Aglio', 'other', 'capsule', ''],
  ['ginger', 'Zenzero', 'other', 'capsule', ''],
  ['spirulina', 'Spirulina', 'other', 'tablet', 'alga'],
  ['chlorella', 'Clorella', 'other', 'tablet', 'alga'],
  ['maca', 'Maca', 'other', 'capsule', ''],
  ['echinacea', 'Echinacea', 'other', 'capsule', ''],
  ['propolis', 'Propoli', 'other', 'spray', ''],
  ['royal_jelly', 'Pappa reale', 'other', 'vial', ''],
];

export const SUPPLEMENT_KINDS: readonly SupplementKind[] = ROWS.map(([key, name, group, unit]) => ({
  key,
  name,
  group,
  unit,
}));

const SEARCH = ROWS.map(([, name, , , aliases], index) => ({
  kind: SUPPLEMENT_KINDS[index]!,
  name: searchKey(name),
  text: ` ${searchKey(`${name} ${aliases}`).replace(/-/g, ' ')}`,
}));

export function kindOf(key: string | null): SupplementKind | undefined {
  return SUPPLEMENT_KINDS.find((kind) => kind.key === key);
}

export function kindGroupLabel(group: KindGroup): string {
  return KIND_GROUPS.find(({ key }) => key === group)!.label;
}

/** I tipi con ogni parola cercata a inizio parola; prima quelli il cui nome comincia così. */
export function searchKinds(query: string): SupplementKind[] {
  const words = searchWords(query.replace(/-/g, ' '));
  if (words.length === 0) return [];
  const start = words.join(' ');
  return SEARCH.filter(({ text }) => words.every((word) => text.includes(` ${word}`)))
    .sort(
      (a, b) =>
        Number(b.name.startsWith(start)) - Number(a.name.startsWith(start)) ||
        a.name.localeCompare(b.name),
    )
    .map(({ kind }) => kind);
}

/** Polveri e barrette con calorie da contare: si registrano come alimento. */
const FOODS = [
  'whey',
  'protein',
  'caseina',
  'gainer',
  'maltodestrin',
  'destrosio',
  'ciclodestrin',
  'barrett',
];

export const FOOD_INSTEAD =
  'Proteine in polvere, barrette e carboidrati hanno calorie: registrali come alimento, così vengono conteggiati con i macro.';

export function isFoodInstead(query: string): boolean {
  return searchWords(query).some((word) => FOODS.some((food) => word.startsWith(food)));
}

/**
 * I valori che si possono copiare dall'etichetta, con l'unità dell'allegato I del regolamento
 * (CE) 1170/2009, più le sostanze dei prodotti per lo sport e gli omega 3.
 */
export const LABEL_VALUES = [
  { code: 'vitamin_a_ug', label: 'Vitamina A', unit: 'µg' },
  { code: 'vitamin_d_ug', label: 'Vitamina D', unit: 'µg' },
  { code: 'vitamin_e_mg', label: 'Vitamina E', unit: 'mg' },
  { code: 'vitamin_k_ug', label: 'Vitamina K', unit: 'µg' },
  { code: 'vitamin_c_mg', label: 'Vitamina C', unit: 'mg' },
  { code: 'vitamin_b1_mg', label: 'Vitamina B1', unit: 'mg' },
  { code: 'vitamin_b2_mg', label: 'Vitamina B2', unit: 'mg' },
  { code: 'niacin_mg', label: 'Niacina', unit: 'mg' },
  { code: 'pantothenic_acid_mg', label: 'Acido pantotenico', unit: 'mg' },
  { code: 'vitamin_b6_mg', label: 'Vitamina B6', unit: 'mg' },
  { code: 'folic_acid_ug', label: 'Acido folico', unit: 'µg' },
  { code: 'vitamin_b12_ug', label: 'Vitamina B12', unit: 'µg' },
  { code: 'biotin_ug', label: 'Biotina', unit: 'µg' },
  { code: 'calcium_mg', label: 'Calcio', unit: 'mg' },
  { code: 'magnesium_mg', label: 'Magnesio', unit: 'mg' },
  { code: 'iron_mg', label: 'Ferro', unit: 'mg' },
  { code: 'copper_ug', label: 'Rame', unit: 'µg' },
  { code: 'iodine_ug', label: 'Iodio', unit: 'µg' },
  { code: 'zinc_mg', label: 'Zinco', unit: 'mg' },
  { code: 'manganese_mg', label: 'Manganese', unit: 'mg' },
  { code: 'sodium_mg', label: 'Sodio', unit: 'mg' },
  { code: 'potassium_mg', label: 'Potassio', unit: 'mg' },
  { code: 'selenium_ug', label: 'Selenio', unit: 'µg' },
  { code: 'chromium_ug', label: 'Cromo', unit: 'µg' },
  { code: 'molybdenum_ug', label: 'Molibdeno', unit: 'µg' },
  { code: 'fluoride_mg', label: 'Fluoruro', unit: 'mg' },
  { code: 'chloride_mg', label: 'Cloruro', unit: 'mg' },
  { code: 'phosphorus_mg', label: 'Fosforo', unit: 'mg' },
  { code: 'boron_mg', label: 'Boro', unit: 'mg' },
  { code: 'silicon_mg', label: 'Silicio', unit: 'mg' },
  { code: 'caffeine_mg', label: 'Caffeina', unit: 'mg' },
  { code: 'creatine_g', label: 'Creatina', unit: 'g' },
  { code: 'epa_mg', label: 'EPA', unit: 'mg' },
  { code: 'dha_mg', label: 'DHA', unit: 'mg' },
] as const;

export interface LabelValues {
  /** Per quante unità di dose sono i valori: "2 compresse". */
  per: number;
  /** Quantità per codice, nell'unità di `LABEL_VALUES`. Ciò che manca non è zero. */
  values: Readonly<Record<string, number>>;
}

/** I valori salvati; null se non ci sono o non si leggono. */
export function parseLabelValues(text: string | null): LabelValues | null {
  if (text === null) return null;
  try {
    const { per, values } = JSON.parse(text) as {
      per: unknown;
      values: Record<string, unknown>;
    };
    if (typeof per !== 'number' || !(per > 0)) return null;
    const clean = Object.entries(values).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] >= 0,
    );
    return clean.length === 0 ? null : { per, values: Object.fromEntries(clean) };
  } catch {
    return null;
  }
}

/** Una quantità scritta a mano, con virgola o punto; null se vuota, undefined se non è valida. */
export function parseLabelAmount(text: string): number | null | undefined {
  const clean = text.trim().replace(',', '.');
  if (clean === '') return null;
  return /^\d{1,6}(\.\d{1,3})?$/.test(clean) ? Number(clean) : undefined;
}
