/**
 * Traguardi (RF-163): conteggi che crescono e basta. Niente serie che si azzerano, punti o
 * confronti, e niente premi per il peso, i chili persi o l'aver mangiato meno: con una dieta
 * spingerebbero nella direzione sbagliata. Si ricavano dai dati sul telefono (`achievementsStore`).
 */

import { dayAndMonth, shortDayLabel } from './diary';
import { goalFigures } from './targets';

interface Track {
  /** Le soglie, crescenti. */
  steps: readonly number[];
  /** L'unità al singolare e al plurale, accanto al numero. */
  one: string;
  many: string;
  /** Il traguardo da solo, senza il titolo della famiglia accanto: per uno e per molti. */
  first?: string;
  suffix?: string;
}

const DAYS = { one: 'giornata', many: 'giornate' } as const;

export const TRACKS = {
  diary: {
    ...DAYS,
    steps: [1, 7, 30, 100, 365],
    first: 'Prima giornata registrata',
    suffix: ' registrate',
  },
  protein: { ...DAYS, steps: [5, 25, 100], suffix: ' con il target di proteine raggiunto' },
  water: { ...DAYS, steps: [5, 25, 100], suffix: ' con il target di acqua raggiunto' },
  weight: { one: 'pesata', many: 'pesate', steps: [1, 10, 50, 200], first: 'Prima pesata' },
  recipes: {
    one: 'ricetta',
    many: 'ricette',
    steps: [1, 5, 20],
    first: 'Prima ricetta creata',
    suffix: ' create',
  },
  meals: {
    one: 'pasto salvato',
    many: 'pasti salvati',
    steps: [1, 5],
    first: 'Primo pasto salvato',
  },
} as const satisfies Record<string, Track>;
export type TrackKey = keyof typeof TRACKS;

export const TRACK_KEYS = Object.keys(TRACKS) as TrackKey[];

/** Le famiglie della schermata, nell'ordine in cui si leggono, con che cosa conta. */
export const ACHIEVEMENT_GROUPS: readonly {
  title: string;
  note: string;
  tracks: readonly TrackKey[];
}[] = [
  {
    title: 'Diario',
    note: 'Giornate con almeno un alimento registrato, anche non consecutive.',
    tracks: ['diary'],
  },
  {
    title: 'Proteine',
    note: 'Giornate con il target di proteine raggiunto. Quelle senza target non contano.',
    tracks: ['protein'],
  },
  {
    title: 'Acqua',
    note: 'Giornate con il target di acqua raggiunto. Quelle senza target non contano.',
    tracks: ['water'],
  },
  { title: 'Peso', note: 'Pesate registrate, indipendentemente dal valore.', tracks: ['weight'] },
  {
    title: 'Dispensa',
    note: 'Ricette create e pasti salvati.',
    tracks: ['recipes', 'meals'],
  },
];

/** Un traguardo: la famiglia e la soglia. */
export interface Milestone {
  track: TrackKey;
  step: number;
}

/** Per ogni famiglia le date "AAAA-MM-GG" di ciò che conta (giornate, pesate…), in ordine. */
export type AchievementDates = Readonly<Record<TrackKey, readonly string[]>>;

export interface TrackProgress {
  count: number;
  /** La prossima soglia; null quando sono finite. */
  next: number | null;
  /** Le soglie raggiunte con il loro giorno, dalla più recente. */
  reached: { step: number; date: string }[];
}

export function trackProgress(track: TrackKey, dates: readonly string[]): TrackProgress {
  const steps: readonly number[] = TRACKS[track].steps;
  return {
    count: dates.length,
    next: steps.find((step) => step > dates.length) ?? null,
    reached: steps
      .flatMap((step) => {
        const date = dates[step - 1];
        return date === undefined ? [] : [{ step, date }];
      })
      .reverse(),
  };
}

/** Quanti traguardi ci sono in tutto. */
export const TOTAL_STEPS = TRACK_KEYS.reduce((sum, key) => sum + TRACKS[key].steps.length, 0);

/** "7 di 20 raggiunti", per la riga del Profilo. */
export function reachedSummary(dates: AchievementDates): string {
  const reached = TRACK_KEYS.reduce(
    (sum, key) => sum + trackProgress(key, dates[key]).reached.length,
    0,
  );
  return `${reached} di ${TOTAL_STEPS} raggiunti`;
}

const unit = (track: Track, count: number): string => (count === 1 ? track.one : track.many);

/** "30 giornate", "1 pesata": sotto il titolo della famiglia basta così. */
export function stepText(track: TrackKey, step: number): string {
  return `${step} ${unit(TRACKS[track], step)}`;
}

/** Il traguardo da solo, come lo dice Oggi: "30 giornate registrate", "Prima pesata". */
export function milestoneText({ track, step }: Milestone): string {
  const { first, suffix = '' }: Track = TRACKS[track];
  return step === 1 && first !== undefined ? first : `${stepText(track, step)}${suffix}`;
}

/** Come si leggono i due tasti della riga di Oggi: insieme possono arrivarne più d'uno. */
export function noticeLabels(milestones: readonly Milestone[]): { open: string; close: string } {
  const texts = milestones.map(milestoneText).join(', ');
  return milestones.length === 1
    ? { open: `Traguardo raggiunto: ${texts}`, close: 'Chiudi l’avviso del traguardo' }
    : { open: `Traguardi raggiunti: ${texts}`, close: 'Chiudi l’avviso dei traguardi' };
}

/** "**37** / 100 giornate", come gli obiettivi di Oggi, e come lo legge lo schermo. */
export function nextText(
  track: TrackKey,
  count: number,
  next: number,
): { value: string; rest: string; spoken: string } {
  const goal = stepText(track, next);
  return {
    ...goalFigures(String(count), goal),
    spoken: `Prossimo traguardo: ${count} di ${goal}`,
  };
}

/** "12 nov" (con l'anno se non è quello di oggi) e come lo legge lo schermo. */
export function reachedDate(date: string, today: string): { text: string; spoken: string } {
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`;
  const { day, month } = dayAndMonth(date);
  const on = day === 1 ? 'il 1°' : day === 8 || day === 11 ? `l’${day}` : `il ${day}`;
  return { text: `${shortDayLabel(date)}${year}`, spoken: `raggiunto ${on} ${month}${year}` };
}
