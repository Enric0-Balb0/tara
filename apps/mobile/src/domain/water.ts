/**
 * Acqua (RF-60, RF-61): quantità in ml, mostrate in litri; gli incrementi dei pulsanti sono
 * da uno a tre valori scelti dall'utente. Niente Intl: si usa formatNumber.
 */

import { formatNumber } from './format';
import { goalFigures, parseTargetInput } from './targets';

export const DEFAULT_INCREMENTS: readonly number[] = [250, 500];
export const MIN_INCREMENT = 50;
export const MAX_INCREMENT = 2000;
export const MAX_INCREMENTS = 3;

/** Litri come si dicono: "1,25", "0,5", "3"; al massimo due decimali, senza zeri in coda. */
export function formatLitres(ml: number): string {
  return formatNumber(ml / 1000, 2).replace(/,?0+$/, '');
}

/** I litri a parole, per il lettore dello schermo: "1 litro", "1,25 litri". */
export function spokenLitres(ml: number): string {
  const litres = formatLitres(ml);
  return `${litres} ${litres === '1' ? 'litro' : 'litri'}`;
}

/** "1,25 di 3 litri" con il target del giorno, "1,25 litri" senza: per il lettore dello schermo. */
export function waterText(ml: number, target: number | null): string {
  return target === null ? spokenLitres(ml) : `${formatLitres(ml)} di ${spokenLitres(target)}`;
}

/**
 * Come si scrive in Oggi: "**1,25** / 3 l" con il target, "**1,25** l" senza. Il registrato ha
 * sempre almeno un decimale ("0,0", "1,0", "1,25"): in cifre larghe "0 l" si leggerebbe "O |",
 * e così zero e un litro si scrivono allo stesso modo. Il target resta "3".
 */
export function waterFigures(ml: number, target: number | null): { value: string; rest: string } {
  const litres = formatLitres(ml);
  const value = litres.includes(',') ? litres : formatNumber(ml / 1000, 1);
  return goalFigures(value, target === null ? null : formatLitres(target), 'l', 'omit');
}

/** I ml che mancano, contati ai 10 ml come si scrivono i litri. Zero o meno: raggiunto. */
export function waterLeft(target: number, ml: number): number {
  return (Math.round(target / 10) - Math.round(ml / 10)) * 10;
}

/** La frazione del target bevuta, tra 0 e 1; 0 senza target. */
export function waterFraction(ml: number, target: number | null): number {
  return target === null || target <= 0 ? 0 : Math.min(ml / target, 1);
}

/** Da uno a tre interi tra 50 e 2000 ml. */
export function validIncrements(values: readonly number[]): boolean {
  return (
    values.length >= 1 &&
    values.length <= MAX_INCREMENTS &&
    values.every(
      (value) => Number.isInteger(value) && value >= MIN_INCREMENT && value <= MAX_INCREMENT,
    )
  );
}

/**
 * I campi degli incrementi scritti a mano: i vuoti si saltano, il resto va ordinato e senza
 * doppioni. Undefined se un campo non è valido o non ne resta nessuno.
 */
export function parseIncrements(texts: readonly string[]): number[] | undefined {
  const values: number[] = [];
  for (const text of texts) {
    const parsed = parseTargetInput(text);
    if (parsed === undefined) return undefined;
    if (parsed !== null) values.push(parsed);
  }
  const unique = [...new Set(values)].sort((a, b) => a - b);
  return validIncrements(unique) ? unique : undefined;
}

const MAX_TARGET_ML = 99_999;

/**
 * Il target dell'acqua scritto a mano in litri ("3", "2,5") come ml interi: null se vuoto (non
 * impostato), undefined se non è un numero maggiore di zero. Chi scrive i ml per abitudine
 * ("3000") supera il massimo e lo scopre subito.
 */
export function parseLitres(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return undefined;
  const ml = Math.round(Number(trimmed.replace(',', '.')) * 1000);
  return ml > 0 && ml <= MAX_TARGET_ML ? ml : undefined;
}

/** Il contrario di `parseLitres`, per riempire il campo: fino al millilitro, senza zeri in coda. */
export function formatLitresInput(ml: number | null): string {
  return ml === null ? '' : formatNumber(ml / 1000, 3).replace(/,?0+$/, '');
}
