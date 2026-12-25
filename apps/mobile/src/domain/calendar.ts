/**
 * Calendario di Oggi (RF-48): i giorni di un mese in settimane da lunedì a domenica e, per ogni
 * giorno, quanto del target di calorie è stato registrato. Le date sono testo "AAAA-MM-GG" e i
 * mesi "AAAA-MM", come nel diario: niente ore, quindi niente sorprese con l'ora legale.
 */

import { dayLabel, formatTotal, MONTHS, type Total } from './diary';
import { formatAmount } from './format';
import { goalFigures } from './targets';

export const CALENDAR_WEEKDAYS: readonly string[] = [
  'lun',
  'mar',
  'mer',
  'gio',
  'ven',
  'sab',
  'dom',
];

const twoDigits = (value: number) => String(value).padStart(2, '0');

function parts(month: string): { year: number; index: number } {
  const [year = 1970, number = 1] = month.split('-').map(Number);
  return { year, index: number - 1 };
}

/** Il mese di una data. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function addMonths(month: string, months: number): string {
  const { year, index } = parts(month);
  const total = year * 12 + index + months;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${twoDigits((total % 12) + 1)}`;
}

/** "Dicembre 2026". */
export function monthLabel(month: string): string {
  const { year, index } = parts(month);
  const name = MONTHS[index] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}

/** Il primo e l'ultimo giorno del mese. */
export function monthRange(month: string): { first: string; last: string } {
  const { year, index } = parts(month);
  // Il giorno 0 del mese dopo è l'ultimo di questo; in UTC, come le altre date del diario.
  const days = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${twoDigits(days)}` };
}

/** Un mese occupa al massimo sei settimane. */
const GRID_WEEKS = 6;

/**
 * Le settimane del mese, da lunedì a domenica; null dove il giorno è di un altro mese. Sempre
 * sei, le ultime anche vuote: la griglia ha la stessa altezza in ogni mese e le frecce del
 * calendario non si spostano sotto il dito.
 */
export function monthWeeks(month: string): (string | null)[][] {
  const { year, index } = parts(month);
  const days = Number(monthRange(month).last.slice(8));
  // getUTCDay parte da domenica: qui lunedì è 0 e domenica 6.
  const lead = (new Date(Date.UTC(year, index, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, day) => `${month}-${twoDigits(day + 1)}`),
  ];
  while (cells.length < GRID_WEEKS * 7) cells.push(null);
  return Array.from({ length: GRID_WEEKS }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
}

/** Un giorno del calendario: ciò che è registrato e il target di calorie di quel giorno. */
export interface CalendarDay {
  date: string;
  kcal: Total;
  /** Quanti pasti hanno voci; 0 in un giorno vuoto. */
  meals: number;
  /** Il target in vigore quel giorno per il suo tipo di giornata (RF-53); null se non c'è. */
  targetKcal: number | null;
}

/**
 * Il segno sotto il numero: una barretta con la parte di target registrata (piena dal 100% in
 * su, senza dire se è tanto o poco), un punto se il giorno ha voci ma non un target con cui
 * confrontarle, niente se è vuoto.
 */
export type CalendarMark = { kind: 'none' } | { kind: 'dot' } | { kind: 'bar'; fraction: number };

export function calendarMark(day: CalendarDay | undefined): CalendarMark {
  if (day === undefined || day.meals === 0) return { kind: 'none' };
  if (day.targetKcal === null || day.targetKcal <= 0) return { kind: 'dot' };
  return { kind: 'bar', fraction: Math.min(day.kcal.amount / day.targetKcal, 1) };
}

/**
 * Un giorno come lo legge il lettore dello schermo: "sabato 19 dicembre, 57% delle calorie". Di
 * un giorno futuro vuoto si dice solo la data.
 */
export function calendarDayLabel(
  date: string,
  day: CalendarDay | undefined,
  today: string,
): string {
  const label = date === today ? `${dayLabel(date)}, oggi` : dayLabel(date);
  // Non ancora letto: niente da dire sul giorno.
  if (day === undefined) return label;
  const mark = calendarMark(day);
  if (mark.kind === 'none') return date > today ? label : `${label}, nessuna registrazione`;
  if (mark.kind === 'dot') return `${label}, registrazioni presenti, nessun target`;
  const percent = Math.round((day.kcal.amount / (day.targetKcal ?? 1)) * 100);
  return `${label}, ${day.kcal.incomplete ? 'almeno ' : ''}${percent}% del target di calorie`;
}

/** Il riepilogo del giorno scelto, sotto la griglia: "**1590** / 2790 kcal" e "4 pasti". */
export function calendarSummary(day: CalendarDay): {
  value: string;
  rest: string;
  meals: string;
  spoken: string;
} {
  const logged = formatTotal(day.kcal, 'kcal');
  const target = day.targetKcal === null ? null : formatAmount(day.targetKcal, 'kcal');
  const spokenTarget = target === null ? '' : ` di ${target}`;
  const meals =
    day.meals === 0 ? 'nessuna registrazione' : day.meals === 1 ? '1 pasto' : `${day.meals} pasti`;
  return {
    ...goalFigures(logged, target, 'kcal', 'omit'),
    meals,
    spoken: `${dayLabel(day.date)}: ${logged} kcal${spokenTarget}, ${meals}`,
  };
}
