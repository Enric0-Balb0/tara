/**
 * Il giorno in vista in Oggi, per la ricerca e lo scanner che stanno nel layout delle tab. Oggi
 * lo scrive, il layout lo legge solo al tocco: fuori da React, così cambiare giorno non
 * ridisegna le altre tab.
 */

import type { ViewedDay } from '@/domain/registrationDay';

let viewed: ViewedDay | null = null;

/** null quando Oggi si chiude, per esempio uscendo dall'account. */
export function setViewedDay(day: ViewedDay | null): void {
  viewed = day;
}

export function getViewedDay(): ViewedDay | null {
  return viewed;
}
