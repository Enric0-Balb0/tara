/**
 * Dalle dosi da ricordare alle notifiche di Android (RF-150, RF-157, RNF-11): che cosa dicono e
 * che cosa cambia in quelle già programmate. Il testo finisce fuori dal database cifrato e può
 * comparire a schermo bloccato: niente quantità, e i nomi solo se l'utente li ha scelti.
 */

import {
  arrivalKey,
  dayReminders,
  type Reminder,
  type ReminderDay,
  type ReminderSettings,
  upcomingReminders,
} from './reminders';

/** Una notifica da programmare. */
export interface ReminderNotice {
  id: string;
  /** L'istante, in millisecondi. */
  at: number;
  silent: boolean;
  /** Con «Sveglie e promemoria» Android la consegna all'ora esatta. */
  exact: boolean;
  title: string;
  body: string;
}

/**
 * Una notifica con le dosi che porta. Resta nel database anche dopo l'arrivo, che Android non
 * racconta: senza, una dose arrivata prima del suo orario suonerebbe due volte.
 */
export interface PlannedNotice extends ReminderNotice {
  date: string;
  doses: { doseId: string; time: string }[];
}

/** Le notifiche salvate; se non si leggono, come se non ce ne fossero. */
export function parseNotices(text: string | null): PlannedNotice[] {
  try {
    const stored: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(stored) && stored.every((one) => Array.isArray(one?.doses)) ? stored : [];
  } catch {
    return [];
  }
}

/** "Colazione", "Colazione e Cena", "Colazione, Pranzo e Cena". */
const listed = (words: readonly string[]): string =>
  words.length < 2 ? words.join() : `${words.slice(0, -1).join(', ')} e ${words.at(-1)}`;

const counted = (doses: number): string => `${doses} ${doses === 1 ? 'previsto' : 'previsti'}`;

function noticeOf(
  { date, at, silent, items }: Reminder,
  names: boolean,
  exact: boolean,
): PlannedNotice {
  const doses = items.flatMap((item) => item.doses);
  return {
    id: `integratori-${date}-${at.getTime()}`,
    at: at.getTime(),
    silent,
    exact,
    title: `Integratori · ${listed(items.map(({ place }) => place))}`,
    body: names
      ? [...new Set(doses.map(({ name }) => name))].join(', ')
      : counted(doses.length),
    date,
    doses: doses.map(({ doseId, time }) => ({ doseId, time })),
  };
}

/** Il giorno delle dosi di una notifica, da mostrare quando la si tocca: anche ieri. */
export const reminderDay = (id: string): string | null =>
  /^integratori-(\d{4}-\d{2}-\d{2})-/.exec(id)?.[1] ?? null;

export interface ChangesInput {
  /** Da ieri in avanti (`reminderDates`). */
  days: readonly ReminderDay[];
  settings: ReminderSettings;
  now: Date;
  /** Se Android permette l'ora esatta. */
  exact: boolean;
  /** Ciò che si era programmato l'ultima volta. */
  known: readonly PlannedNotice[];
  /** Gli id che Android deve ancora consegnare, anche in ritardo. */
  waiting: readonly string[];
  /** Gli id sullo schermo. */
  shown: readonly string[];
  /** All'avvio: dopo un arresto forzato Android ha l'elenco ma non le sveglie. */
  rearm: boolean;
}

export interface ReminderChanges {
  /** Da programmare; una con l'istante già passato va consegnata subito. */
  schedule: PlannedNotice[];
  /** Da togliere, in programma o sullo schermo. */
  remove: string[];
  /** Ciò che resta da ricordare per la prossima volta. */
  planned: PlannedNotice[];
}

const MINUTE = 60_000;

/**
 * Che cosa cambiare perché Android ricordi le dosi di adesso.
 *
 * Una notifica scaduta può non essere ancora arrivata: Android si prende anche un'ora. Riscriverla
 * la perderebbe, quindi resta com'è finché le rimane una dose da prendere a quell'orario.
 *
 * Spenti i nomi, una scaduta che li porta non aspetta: se deve ancora arrivare parte subito senza,
 * se è già arrivata si toglie dallo schermo.
 */
export function reminderChanges(input: ChangesInput): ReminderChanges {
  const { days, settings, now, exact, known, waiting, shown, rearm } = input;
  const since = days[0]?.date ?? '';
  const past = known.filter(({ at, date }) => at <= now.getTime() && date >= since);
  const keys = ({ date, doses }: PlannedNotice) =>
    doses.map(({ doseId, time }) => arrivalKey(date, doseId, time));

  const next = upcomingReminders(days, settings, now, new Set(past.flatMap(keys))).map((reminder) =>
    noticeOf(reminder, settings.names, exact),
  );
  const open = new Set(
    days.flatMap((day) =>
      dayReminders(day, settings).flatMap(({ items }) =>
        items.flatMap(({ doses }) =>
          doses.map(({ doseId, time }) => arrivalKey(day.date, doseId, time)),
        ),
      ),
    ),
  );

  const named = new Set(
    settings.names
      ? []
      : past.filter(({ body, doses }) => body !== counted(doses.length)).map(({ id }) => id),
  );
  const unnamed = (notice: PlannedNotice): PlannedNotice =>
    named.has(notice.id) ? { ...notice, body: counted(notice.doses.length) } : notice;

  const before = new Map(known.map((notice) => [notice.id, JSON.stringify(notice)]));
  const inPlace = (notice: PlannedNotice) =>
    waiting.includes(notice.id) &&
    before.get(notice.id) === JSON.stringify(notice) &&
    // Se intanto scade, Android la butta via invece di consegnarla.
    !(rearm && notice.at - now.getTime() > MINUTE);
  const keep = new Set([
    ...next.map(({ id }) => id),
    ...past
      .filter(({ id }) => waiting.includes(id) || !named.has(id))
      .filter((notice) => keys(notice).some((key) => open.has(key)))
      .map(({ id }) => id),
  ]);
  // Tolta prima dell'arrivo: le sue dosi non le ha ricordate nessuno.
  const undelivered = ({ id }: PlannedNotice) => waiting.includes(id) && !keep.has(id);
  // Dopo un ricalcolo interrotto può essercene una che non si ricorda, e può avere i nomi.
  const ours = (id: string) => before.has(id) || (!settings.names && reminderDay(id) !== null);
  return {
    schedule: [
      ...past.filter(({ id }) => named.has(id) && keep.has(id)).map(unnamed),
      ...next.filter((notice) => !inPlace(notice)),
    ],
    remove: [...new Set([...waiting, ...named, ...shown.filter(ours)])].filter(
      (id) => !keep.has(id),
    ),
    planned: [...past.filter((notice) => !undelivered(notice)).map(unnamed), ...next],
  };
}
