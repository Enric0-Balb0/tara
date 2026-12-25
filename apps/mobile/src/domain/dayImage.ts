import {
  dayLabel,
  type DiaryNutrient,
  formatTotal,
  isRecipeSnapshot,
  type NutrientSnapshot,
  totals,
} from './diary';
import type { BaseUnit } from './food';
import { formatAmount } from './format';
import { amountText, type Pieces } from './pieces';
import { type RulerGeometry, rulerGeometry } from './ruler';
import { BLS_ATTRIBUTION, CIQUAL_ATTRIBUTION } from './sources';
import { goalFigures } from './targets';
import { waterFigures } from './water';

/**
 * Immagine della giornata (RF-47): il contenuto da condividere, costruito dalle voci del
 * diario. Solo contenuto nutrizionale: nessuna email, nome o id dell'utente. Le fonti vengono
 * dalla provenienza salvata negli snapshot (principio 2), non dall'alimento di oggi, e si
 * citano per intero, come chiedono le loro licenze.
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
    /** "2 uova" al posto dei grammi, se la voce è a pezzi (RF-41). */
    pieces: Pieces | null;
    unit: BaseUnit;
    snapshot: NutrientSnapshot;
  }[];
  waterMl: number;
  waterTarget: number | null;
}

/** Una riga con la barra: "**101** / 160 g"; senza target solo il valore, senza barra. */
export interface DayImageGoal {
  value: string;
  rest: string;
  bar: RulerGeometry | null;
}

type Macro = Exclude<DiaryNutrient, 'energy_kcal'>;

export interface DayImage {
  /** "Sabato" e "19 dicembre", su due righe. */
  title: { weekday: string; day: string };
  dayType: string | null;
  kcal: { value: string; rest: string };
  macros: (DayImageGoal & { code: Macro; label: string })[];
  water: DayImageGoal | null;
  meals: {
    name: string;
    kcal: string;
    protein: string;
    items: { name: string; quantity: string }[];
  }[];
  sources: string[];
  canShare: boolean;
}

const MACROS: readonly { code: Macro; label: string }[] = [
  { code: 'protein_g', label: 'Proteine' },
  { code: 'carbs_g', label: 'Carboidrati' },
  { code: 'fat_g', label: 'Grassi' },
];

// Provenienza salvata nello snapshot, e la fonte da citare, nell'ordine in cui compare.
const SOURCES: { provenances: readonly string[]; text: string }[] = [
  // Lo snapshot non dice da quale tabella viene un valore di riferimento: si citano entrambe.
  { provenances: ['reference'], text: CIQUAL_ATTRIBUTION },
  { provenances: ['reference'], text: BLS_ATTRIBUTION },
  {
    provenances: ['open_food_facts'],
    text: '© Open Food Facts contributors, ODbL',
  },
  { provenances: ['manual', 'label'], text: 'Valori inseriti a mano' },
  { provenances: ['estimated'], text: 'Valori calcolati da ricette' },
];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const bar = (amount: number, target: number | null): RulerGeometry | null =>
  target === null ? null : rulerGeometry(amount, 0, target);

export function buildDayImage(input: DayImageInput): DayImage {
  const sum = totals(input.entries);
  const [weekday = '', ...day] = dayLabel(input.date).split(' ');
  const kcalTarget = input.target?.kcal ?? null;
  const macros = MACROS.map(({ code, label }) => {
    const target = input.target?.[code] ?? null;
    return {
      code,
      label,
      // Grammi interi, come il target: i decimali stanno nei pasti.
      ...goalFigures(
        formatTotal(sum[code], 'grams'),
        target === null ? null : formatAmount(target, 'grams'),
        'g',
        'omit',
      ),
      bar: bar(sum[code].amount, target),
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
        kcal: formatTotal(mealSum.energy_kcal, 'kcal'),
        protein: formatTotal(mealSum.protein_g, 'macro'),
        items: own.map((entry) => ({
          name: entry.foodName,
          quantity: amountText(entry, entry.unit),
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
    title: { weekday: capitalize(weekday), day: day.join(' ') },
    dayType: input.dayTypeName ?? null,
    kcal: goalFigures(
      formatTotal(sum.energy_kcal, 'kcal'),
      kcalTarget === null ? null : formatAmount(kcalTarget, 'kcal'),
      'kcal',
      'omit',
    ),
    macros,
    water:
      input.waterMl > 0
        ? {
            ...waterFigures(input.waterMl, input.waterTarget),
            bar: bar(input.waterMl, input.waterTarget),
          }
        : null,
    meals,
    sources,
    canShare: input.entries.length > 0 || input.waterMl > 0,
  };
}
