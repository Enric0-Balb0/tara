/**
 * Promemoria degli integratori (RF-150, RF-157): quando arrivano, che cosa contano e se suonano.
 * Le dosi sono quelle di Oggi (`dayDoses`), quindi tipi di giornata, periodi e sospensioni
 * valgono da soli. Qui non si programma niente: si calcola che cosa programmare.
 *
 * Gli orari sono quelli dell'orologio del telefono: restano gli stessi anche dopo il cambio
 * dell'ora.
 */

import { addDays, minutesOfDay, toLocalDate } from './diary';
import { isTimeOfDay } from './mealTime';
import { storedObject } from './storedJson';
import { type DayInput, dayDoses, type DoseTime, type Moment, versionOn } from './supplements';

/** Le scelte dell'utente (`user_setting`, chiave `reminders`). Gli orari sono "HH:MM". */
export interface ReminderSettings
  extends Readonly<Record<Exclude<Moment, 'meal'>, string | null>> {
  /** La fascia di silenzio, dal primo minuto compreso all'ultimo escluso. */
  quiet_from: string;
  quiet_to: string;
  /** I nomi degli integratori nella notifica: dati di salute, visibili a schermo bloccato. */
  names: boolean;
}

/** L'orario dell'allenamento non si propone: lo sceglie l'utente. */
export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  wake: '07:00',
  pre_workout: null,
  post_workout: null,
  bedtime: '22:30',
  quiet_from: '23:00',
  quiet_to: '07:00',
  names: false,
};

/** Un orario tolto si salva così: senza niente tornerebbe quello proposto. */
export const NO_TIME = '';

/** Le scelte salvate: ciò che non si legge vale come non scelto. */
export function parseReminderSettings(text: string | null): ReminderSettings {
  const stored = storedObject(text) ?? {};
  const time = (key: 'quiet_from' | 'quiet_to') =>
    isTimeOfDay(stored[key]) ? stored[key] : DEFAULT_REMINDER_SETTINGS[key];
  const moment = (key: Exclude<Moment, 'meal'>) =>
    stored[key] === NO_TIME
      ? null
      : isTimeOfDay(stored[key])
        ? stored[key]
        : DEFAULT_REMINDER_SETTINGS[key];
  return {
    wake: moment('wake'),
    pre_workout: moment('pre_workout'),
    post_workout: moment('post_workout'),
    bedtime: moment('bedtime'),
    quiet_from: time('quiet_from'),
    quiet_to: time('quiet_to'),
    names: stored.names === true,
  };
}

/** Un giorno di Oggi, con l'orario dei pasti. */
export interface ReminderDay extends DayInput {
  meals: readonly { id: string; name: string; expectedTime: string | null }[];
}

export interface ReminderItem {
  /** Il pasto o il momento, come in Oggi. */
  place: string;
  /**
   * Le dosi ancora senza segno, con l'orario di ognuna ("HH:MM"): nel gruppo possono arrivare
   * prima. Mai la quantità: Android conserva il testo in chiaro.
   */
  doses: { doseId: string; name: string; time: string }[];
}

export interface Reminder {
  /** Il giorno delle dosi: dopo mezzanotte non è quello in cui il promemoria arriva. */
  date: string;
  at: Date;
  /** Nella fascia di silenzio: arriva alla sua ora, senza suono né vibrazione. */
  silent: boolean;
  /** Più di uno se i promemoria erano vicini. */
  items: ReminderItem[];
}

/** Per quanti giorni si programma: se Tara non si apre per tutto questo tempo, si fermano. */
export const REMINDER_DAYS = 14;

/** Promemoria a questa distanza dal primo arrivano insieme a lui. */
const GROUP_MS = 15 * 60_000;

/** L'orario di una dose ("HH:MM"); null se il suo momento non ne ha uno. */
function clockTime(
  { moment, meal }: DoseTime,
  meals: ReminderDay['meals'],
  settings: ReminderSettings,
): string | null {
  const time =
    moment === 'meal' ? meals.find(({ id }) => id === meal)?.expectedTime : settings[moment];
  return isTimeOfDay(time) ? time : null;
}

/** L'istante di un orario in quel giorno. */
function arrival(date: string, moment: Moment, time: string, settings: ReminderSettings): Date {
  // Chi va a dormire dopo mezzanotte lo fa la notte dopo: un sonno prima del risveglio è quello.
  const wake = settings.wake ?? DEFAULT_REMINDER_SETTINGS.wake!;
  const [year = 1970, month = 1, day = 1] = (
    moment === 'bedtime' && time < wake ? addDays(date, 1) : date
  )
    .split('-')
    .map(Number);
  return new Date(year, month - 1, day, 0, minutesOfDay(time));
}

function isQuiet(at: Date, { quiet_from, quiet_to }: ReminderSettings): boolean {
  const minutes = at.getHours() * 60 + at.getMinutes();
  const [from, to] = [minutesOfDay(quiet_from), minutesOfDay(quiet_to)];
  return from <= to ? from <= minutes && minutes < to : from <= minutes || minutes < to;
}

interface PlannedDose {
  at: Date;
  silent: boolean;
  place: string;
  doseId: string;
  name: string;
  time: string;
}

/** Le dosi previste quel giorno che hanno un orario, segnate o no, in ordine di orario. */
function plannedDoses(day: ReminderDay, settings: ReminderSettings): PlannedDose[] {
  const { date, meals, supplements } = day;
  const times = new Map(
    supplements
      .flatMap(({ schedule }) => versionOn(schedule, date)?.times ?? [])
      .map((time) => [time.id, time]),
  );
  return dayDoses({ ...day, marks: [] })
    .flatMap(({ doses }) => doses)
    .flatMap(({ doseId, name, place }) => {
      const dose = times.get(doseId);
      const time = dose ? clockTime(dose, meals, settings) : null;
      if (!dose || time === null) return [];
      const at = arrival(date, dose.moment, time, settings);
      return [{ at, silent: isQuiet(at, settings), place, doseId, name, time }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * I gruppi si fanno anche con le dosi già segnate, e solo dopo si tolgono queste: così segnare
 * una dose non sposta il promemoria delle altre.
 */
function grouped({ date, marks }: ReminderDay, planned: readonly PlannedDose[]): Reminder[] {
  const groups: PlannedDose[][] = [];
  for (const next of planned) {
    const group = groups.at(-1);
    const first = group?.[0];
    const near = first && next.at.getTime() - first.at.getTime() <= GROUP_MS;
    // Unito a uno muto, un promemoria che deve suonare non si sentirebbe.
    if (near && (next.silent || !first.silent)) group.push(next);
    else groups.push([next]);
  }

  const marked = new Set(marks.map(({ doseId }) => doseId));
  return groups.flatMap((group) => {
    const items: ReminderItem[] = [];
    for (const { place, doseId, name, time } of group) {
      if (marked.has(doseId)) continue;
      const item = items.find((one) => one.place === place);
      if (item) item.doses.push({ doseId, name, time });
      else items.push({ place, doses: [{ doseId, name, time }] });
    }
    const { at, silent } = group[0]!;
    return items.length > 0 ? [{ date, at, silent, items }] : [];
  });
}

/** I promemoria di un giorno, in ordine di arrivo e già raggruppati, anche quelli passati. */
export function dayReminders(day: ReminderDay, settings: ReminderSettings): Reminder[] {
  return grouped(day, plannedDoses(day, settings));
}

/**
 * Una dose ricordata, in quel giorno e per quell'orario. Conta l'ora dell'orologio, non
 * l'istante: spostando l'orario il promemoria torna, cambiando fuso no.
 */
export const arrivalKey = (date: string, doseId: string, time: string): string =>
  `${date} ${doseId} ${time}`;

/**
 * I giorni da leggere per i prossimi promemoria. Si parte da ieri: chi va a dormire dopo
 * mezzanotte può avere ancora davanti quello di ieri sera.
 */
export function reminderDates(now: Date): string[] {
  const today = toLocalDate(now);
  return Array.from({ length: REMINDER_DAYS + 1 }, (_, index) => addDays(today, index - 1));
}

/**
 * I promemoria che devono ancora arrivare, in ordine. `arrived` sono le dosi (`arrivalKey`) dei
 * promemoria già arrivati davvero: in un gruppo una dose può arrivare prima del suo orario, e poi
 * non torna. Le altre con l'orario ancora davanti ci sono sempre, anche vicino a uno passato.
 */
export function upcomingReminders(
  days: readonly ReminderDay[],
  settings: ReminderSettings,
  now: Date,
  arrived: ReadonlySet<string> = new Set(),
): Reminder[] {
  return days
    .flatMap((day) =>
      grouped(
        day,
        plannedDoses(day, settings).filter(
          ({ at, doseId, time }) => at > now && !arrived.has(arrivalKey(day.date, doseId, time)),
        ),
      ),
    )
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
