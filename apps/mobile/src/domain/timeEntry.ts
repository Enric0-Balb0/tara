/** Il tastierino degli orari (RF-150): quattro cifre, i due punti si mettono da soli. */

export type TimeKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'delete';

export interface TimeInput {
  /** Le cifre inserite, da zero a quattro: sono sempre l'inizio di un orario che esiste. */
  digits: string;
  /** È ancora l'orario salvato: la prima cifra lo sostituisce. */
  untouched: boolean;
}

/** Si parte dall'orario salvato ("HH:MM"), o da vuoto. */
export const startTimeInput = (time: string | null): TimeInput => ({
  digits: time?.replace(':', '') ?? '',
  untouched: true,
});

const START_OF_TIME = /^([01]?|[01]\d|2|2[0-3])$|^([01]\d|2[0-3])[0-5]\d?$/;

export function pressTimeKey({ digits, untouched }: TimeInput, key: TimeKey): TimeInput {
  if (key === 'delete') return { digits: digits.slice(0, -1), untouched: false };
  const before = untouched ? '' : digits;
  // "7" può essere solo le sette.
  const next = before === '' && key > '2' ? `0${key}` : before + key;
  return START_OF_TIME.test(next) ? { digits: next, untouched: false } : { digits, untouched };
}

/** "17:30", con un trattino per ogni cifra che manca. */
export function shownTime({ digits }: TimeInput): string {
  const all = digits.padEnd(4, '-');
  return `${all.slice(0, 2)}:${all.slice(2)}`;
}

/** L'orario da salvare; null se è a metà. Le sole ore valgono all'ora in punto. */
export function timeFromInput({ digits }: TimeInput): string | null {
  if (digits.length !== 2 && digits.length !== 4) return null;
  return shownTime({ digits: digits.padEnd(4, '0'), untouched: false });
}
