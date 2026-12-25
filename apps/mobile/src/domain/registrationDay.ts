/**
 * In che giorno si registra (RF-42): dalla ricerca e dallo scanner il giorno in vista in Oggi,
 * dalle altre tab oggi.
 */

import { addDays, dayLabel, toLocalDate } from './diary';

/** Il giorno in vista in Oggi e quale giorno era "oggi" quando lo si è scelto. */
export interface ViewedDay {
  date: string;
  today: string;
}

/** Il nome della route della tab Oggi. */
export const TODAY_TAB = 'index';

/**
 * Il giorno da passare a ricerca e scanner; undefined dalle altre tab, dove vale oggi. Chi
 * guarda Oggi resta su oggi anche se intanto è passata la mezzanotte, come l'intestazione; un
 * altro giorno resta quello scelto.
 */
export function searchDay(
  tab: string | undefined,
  viewed: ViewedDay | null,
  now: string,
): string | undefined {
  if (tab !== TODAY_TAB || viewed === null) return undefined;
  return viewed.date === viewed.today ? now : viewed.date;
}

/** "ieri", "domani" o la data, con l'anno se è un altro; null se è oggi. */
export function registrationDay(date: string, today: string): string | null {
  if (date === today) return null;
  if (date === addDays(today, -1)) return 'ieri';
  if (date === addDays(today, 1)) return 'domani';
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`;
  return `${dayLabel(date)}${year}`;
}

/**
 * Il giorno in cui si registra adesso, e come si dice. `date` è quello scelto; senza vale oggi,
 * anche se la schermata era aperta da prima di mezzanotte.
 */
export function registrationNow(
  date: string | undefined,
  now: Date,
): { date: string; label: string | null } {
  const today = toLocalDate(now);
  const chosen = date ?? today;
  return { date: chosen, label: registrationDay(chosen, today) };
}

/** "Registrazione per ieri", sulla scheda; null se è oggi. */
export function registrationDayLabel(date: string, today: string): string | null {
  const day = registrationDay(date, today);
  return day === null ? null : `Registrazione per ${day}`;
}
