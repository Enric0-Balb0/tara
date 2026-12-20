import {
  dayLabel,
  DIARY_NUTRIENTS,
  type DiaryNutrient,
  formatTotal,
  isRecipeSnapshot,
  type NutrientSnapshot,
  totals,
} from './diary';
import type { BaseUnit } from './food';
import { formatAmount, MISSING } from './format';
import { CIQUAL_ATTRIBUTION } from './sources';
import { waterText } from './water';

/**
 * Immagine della giornata (RF-47): il contenuto dell'etichetta da condividere, costruito dalle
 * voci del diario. Solo contenuto nutrizionale: nessuna email, nome o id dell'utente. Le fonti
 * vengono dalla provenienza salvata negli snapshot (principio 2), non dall'alimento di oggi.
 */

export interface DayImageInput {
  date: string;
  dayTypeName?: string | undefined;
  target?:
    | {
        kcal: number | null;
        protein_g: number | null;
        carbs_g: number | null;
        fat_g: number | null;
      }
    | undefined;
  slots: readonly { id: string; name: string }[];
  entries: readonly {
    mealSlotId: string;
    foodName: string;
    quantity: number;
    unit: BaseUnit;
    snapshot: NutrientSnapshot;
  }[];
  waterMl: number;
  waterTarget: number | null;
}

export interface DayImage {
  title: string;
  dayType: string | null;
  hasPlan: boolean;
  totals: { label: string; total: string; plan: string | null }[];
  meals: {
    name: string;
    summary: string;
    items: { name: string; quantity: string }[];
  }[];
  water: string | null;
  sources: string[];
  canShare: boolean;
}

const ROWS: Record<
  DiaryNutrient,
  { label: string; plan: 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' }
> = {
  energy_kcal: { label: 'Energia', plan: 'kcal' },
  protein_g: { label: 'Proteine', plan: 'protein_g' },
  carbs_g: { label: 'Carboidrati', plan: 'carbs_g' },
  fat_g: { label: 'Grassi', plan: 'fat_g' },
};

// Provenienza salvata nello snapshot, e la fonte da citare, nell'ordine in cui compare.
const SOURCES: { provenances: readonly string[]; text: string }[] = [
  { provenances: ['reference'], text: CIQUAL_ATTRIBUTION },
  {
    provenances: ['open_food_facts'],
    text: '© Open Food Facts contributors, ODbL',
  },
  { provenances: ['manual', 'label'], text: 'Inserito a mano' },
  { provenances: ['estimated'], text: 'Calcolato da ricette' },
];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function buildDayImage(input: DayImageInput): DayImage {
  const sum = totals(input.entries);
  const rows = DIARY_NUTRIENTS.map((code) => {
    const { label, plan } = ROWS[code];
    const kind = code === 'energy_kcal' ? 'kcal' : 'macro';
    const goal = input.target?.[plan];
    return {
      label,
      total: formatTotal(sum[code], kind) + (kind === 'macro' ? ' g' : ''),
      plan:
        input.target === undefined
          ? null
          : goal === null || goal === undefined
            ? MISSING
            : `${formatAmount(goal, 'grams')} ${kind === 'kcal' ? 'kcal' : 'g'}`,
    };
  });

  const meals = input.slots
    .map((slot) => ({
      slot,
      own: input.entries.filter((entry) => entry.mealSlotId === slot.id),
    }))
    .filter(({ own }) => own.length > 0)
    .map(({ slot, own }) => {
      const mealSum = totals(own);
      return {
        name: slot.name,
        summary: `${formatTotal(mealSum.energy_kcal, 'kcal')} kcal, ${formatTotal(mealSum.protein_g, 'macro')} g prot.`,
        items: own.map((entry) => ({
          name: entry.foodName,
          quantity: `${formatAmount(entry.quantity, 'grams')} ${entry.unit}`,
        })),
      };
    });

  // "Calcolato da ricette" solo per una ricetta: il sodio ricavato dal sale di un alimento
  // inserito a mano è `estimated` anche lui, ma la fonte di quell'alimento è l'etichetta.
  const present = new Set(
    input.entries.flatMap((entry) =>
      isRecipeSnapshot(entry.snapshot)
        ? ['estimated']
        : Object.values(entry.snapshot)
            .map((value) => value.provenance)
            .filter((provenance) => provenance !== 'estimated'),
    ),
  );
  const sources = SOURCES.filter((source) =>
    source.provenances.some((provenance) => present.has(provenance)),
  ).map((source) => source.text);

  return {
    title: capitalize(dayLabel(input.date)),
    dayType: input.dayTypeName ?? null,
    hasPlan: input.target !== undefined,
    totals: rows,
    meals,
    water: input.waterMl > 0 ? waterText(input.waterMl, input.waterTarget) : null,
    sources,
    canShare: input.entries.length > 0 || input.waterMl > 0,
  };
}
