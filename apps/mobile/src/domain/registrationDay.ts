/**
 * In che giorno si registra (RF-42): dalla ricerca e dallo scanner il giorno in vista in Oggi,
 * dalle altre tab oggi.
 */

import { addDays, dayLabel } from './diary';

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

/** "Registrazione per ieri", con la data per gli altri giorni; null se è oggi. */
export function registrationDayLabel(date: string, today: string): string | null {
  if (date === today) return null;
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`;
  const day =
    date === addDays(today, -1)
      ? 'ieri'
      : date === addDays(today, 1)
        ? 'domani'
        : `${dayLabel(date)}${year}`;
  return `Registrazione per ${day}`;
}
