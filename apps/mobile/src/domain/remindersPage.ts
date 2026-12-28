/** Che cosa mostra la pagina «Promemoria» (RF-150, RF-157), senza React. */

import { minutesOfDay } from './diary';
import {
  dayReminders,
  DEFAULT_REMINDER_SETTINGS,
  type ReminderDay,
  type ReminderSettings,
} from './reminders';
import { type Place, placeKey, placeOptions } from './supplementDraft';
import { type DayInput, daysText, lastChoice, supplementState } from './supplements';

type Named = { id: string; name: string };

export interface ReminderSlot extends Place {
  key: string;
  name: string;
  /** null: da scegliere, e intanto il promemoria non arriva. */
  time: string | null;
  /** "2 integratori", "1 integratore, solo Allenamento". */
  detail: string;
  /** Da dove viene l'orario; null se l'ha scelto l'utente o manca. */
  source: 'Orario del pasto' | 'Orario proposto' | null;
}

export interface SlotsInput {
  supplements: DayInput['supplements'];
  meals: ReminderDay['meals'];
  types: readonly Named[];
  settings: ReminderSettings;
  today: string;
}

/** I pasti e i momenti in cui si prende qualcosa, in ordine di orario; quelli senza, in fondo. */
export function reminderSlots(input: SlotsInput): ReminderSlot[] {
  const { supplements, meals, types, settings, today } = input;
  const inUse = supplements.flatMap(({ schedule }) => {
    const version = lastChoice(schedule);
    return version && supplementState(schedule, today) !== 'stopped' ? [version] : [];
  });
  const slots = placeOptions(meals).flatMap(({ key, label, place }): ReminderSlot[] => {
    const here = inUse.filter(({ times }) => times.some((time) => placeKey(time) === key));
    if (here.length === 0) return [];
    const { moment, meal } = place;
    const time =
      moment === 'meal'
        ? (meals.find(({ id }) => id === meal)?.expectedTime ?? null)
        : settings[moment];
    const days = new Set(here.map((version) => daysText(version.days, types)));
    const [only] = days;
    const count = `${here.length} ${here.length === 1 ? 'integratore' : 'integratori'}`;
    const proposed = moment !== 'meal' && time === DEFAULT_REMINDER_SETTINGS[moment];
    return [
      {
        moment,
        meal,
        key,
        name: label,
        time,
        detail:
          days.size > 1 || !only || only === 'Ogni giorno'
            ? count
            : `${count}, ${only.charAt(0).toLowerCase()}${only.slice(1)}`,
        source:
          time === null
            ? null
            : moment === 'meal'
              ? 'Orario del pasto'
              : proposed
                ? 'Orario proposto'
                : null,
      },
    ];
  });
  const wake = settings.wake ?? DEFAULT_REMINDER_SETTINGS.wake!;
  // Andare a dormire dopo mezzanotte chiude la giornata, non la apre.
  const rank = ({ moment, time }: ReminderSlot) =>
    time === null ? '99' : moment === 'bedtime' && time < wake ? `24 ${time}` : time;
  return slots.sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
}

const hoursOf = (time: string) => minutesOfDay(time) / 60;

/** Le ore di silenzio sul righello, da mezzanotte a mezzanotte. */
export function quietBands({ quiet_from, quiet_to }: ReminderSettings): [number, number][] {
  const [from, to] = [hoursOf(quiet_from), hoursOf(quiet_to)];
  if (from === to) return [];
  const bands: [number, number][] =
    from < to
      ? [[from, to]]
      : [
          [0, to],
          [from, 24],
        ];
  return bands.filter(([start, end]) => start < end);
}

export const quietText = ({ quiet_from, quiet_to }: ReminderSettings): string =>
  quiet_from === quiet_to ? 'Nessuna' : `${quiet_from}–${quiet_to}`;

export interface DayRuler {
  title: string;
  count: string;
  /** Le ore dei promemoria, da 0 a 24. */
  hours: number[];
  spoken: string;
}

/** La giornata di oggi sul righello: com'è prevista, anche se qualche dose è già segnata. */
export function dayRuler(
  day: ReminderDay,
  settings: ReminderSettings,
  types: readonly Named[],
  granted: boolean,
): DayRuler {
  const times = dayReminders({ ...day, marks: [] }, settings).map(
    ({ at }) =>
      `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`,
  );
  const type = types.length > 1 ? types.find(({ id }) => id === day.dayTypeId) : undefined;
  const title = type ? `Oggi, ${type.name}` : 'Oggi';
  // "Promemoria" è uguale al singolare e al plurale.
  const count = times.length === 0 ? 'Nessun promemoria' : `${times.length} promemoria`;
  const quiet =
    settings.quiet_from === settings.quiet_to
      ? 'Nessun silenzio.'
      : `Silenzio ${quietText(settings)}.`;
  const shown = granted ? count : 'Non arrivano';
  return {
    title,
    count: shown,
    hours: times.map(hoursOf),
    spoken: `${title}: ${shown.charAt(0).toLowerCase()}${shown.slice(1)}${
      times.length === 0 ? '' : `, alle ${times.join(', ')}`
    }. ${quiet}`,
  };
}

/** La riga «Promemoria» in Impostazioni. */
export function remindersStatus(on: boolean, granted: boolean): string {
  if (!on) return 'Disattivati';
  return granted ? 'Attivi per gli integratori' : 'Non arrivano: notifiche disattivate';
}
