/**
 * Inserimento di una quantità nel foglio (RF-41), in grammi con la tara o a pezzi con i
 * decimali. Passando da un'unità all'altra il valore si converte e i grammi non cambiano.
 */

import {
  type GramEntry,
  type KeypadKey,
  netGrams,
  pressKey,
  startEntry,
} from './gramEntry';
import {
  type Amount,
  formatCount,
  type PieceWeight,
  quantityFor,
  reusableAmount,
} from './pieces';
import type { WeightKey } from './weight';

export type QuantityUnit = 'grams' | 'pieces';

interface CountInput {
  /** I pezzi come si leggono, con la virgola: "1,5". */
  text: string;
  /**
   * Il numero intero di cifre quando viene da una conversione o da una voce: 100 g di uova sono
   * 1,666… e si leggono "1,67", ma i grammi devono restare 100. Null dopo un tasto.
   */
  exact: number | null;
  /** La prossima cifra sostituisce il valore proposto. */
  replaceNext: boolean;
}

export interface QuantityEntry {
  unit: QuantityUnit;
  grams: GramEntry;
  count: CountInput;
}

const NO_COUNT: CountInput = { text: '', exact: null, replaceNext: false };
const MAX_INTEGER_DIGITS = 3;
const MAX_DECIMALS = 2;

function startCount(count: number): CountInput {
  if (count <= 0) return NO_COUNT;
  return { text: formatCount(count), exact: count, replaceNext: true };
}

/** Il foglio appena aperto: la quantità di partenza nell'unità chiesta, se si sa il peso. */
export function startQuantity(
  start: Amount | undefined,
  unit: QuantityUnit,
  weight: PieceWeight | null,
): QuantityEntry {
  if (unit === 'pieces' && weight !== null) {
    return {
      unit,
      grams: startEntry(),
      count: start ? startCount(start.pieces?.count ?? start.quantity / weight.grams) : NO_COUNT,
    };
  }
  return { unit: 'grams', grams: startEntry(start?.quantity), count: NO_COUNT };
}

interface QuantityOpening {
  start?: Amount | undefined;
  last?: Amount | undefined;
  /** L'alimento l'ultima volta si è contato a pezzi, in qualunque pasto. */
  openInPieces: boolean;
  weight: PieceWeight | null;
}

/**
 * Il foglio appena aperto su una voce da modificare (`start`), o per una nuova sull'ultima
 * quantità. Se da allora il pezzo è cambiato resta a pezzi, vuoto: tornare in grammi farebbe
 * leggere un "3" battuto subito come 3 g, e i grammi di allora li dà "Ultima volta".
 */
export function openQuantity(options: QuantityOpening): QuantityEntry {
  const { start, last, openInPieces, weight } = options;
  if (start) return startQuantity(start, start.pieces ? 'pieces' : 'grams', weight);
  if (last?.pieces && !reusableAmount(last, weight).pieces) {
    return openInPieces && weight
      ? startQuantity(undefined, 'pieces', weight)
      : pickLast(last, weight);
  }
  return startQuantity(last, openInPieces ? 'pieces' : 'grams', weight);
}

/**
 * La quantità in vista: quella toccata (`typed`) o, finché è null, quella proposta. Così cambiando
 * pasto passa all'ultima quantità del nuovo, ma non si perde ciò che si è digitato. Scegliere solo
 * l'unità (`chosen`) non è toccarla: la proposta si legge convertita.
 */
export function shownQuantity(
  typed: QuantityEntry | null,
  opening: QuantityOpening,
  chosen: QuantityUnit | null = null,
): QuantityEntry {
  if (typed) return typed;
  const proposed = openQuantity(opening);
  return chosen ? switchUnit(proposed, chosen, opening.weight) : proposed;
}

/** "Ultima volta": com'era stata inserita, se il pezzo è ancora quello, o i suoi grammi. */
export function pickLast(last: Amount, weight: PieceWeight | null): QuantityEntry {
  const amount = reusableAmount(last, weight);
  return startQuantity(amount, amount.pieces ? 'pieces' : 'grams', weight);
}

export function pressGramKey(entry: QuantityEntry, key: KeypadKey): QuantityEntry {
  return { ...entry, grams: pressKey(entry.grams, key) };
}

function pressedText(current: string, key: WeightKey): string {
  if (key === 'delete') return current.slice(0, -1);
  if (key === 'comma') return current.includes(',') ? current : `${current || '0'},`;
  const [integer = '', decimals] = current.split(',');
  if (decimals !== undefined) return decimals.length >= MAX_DECIMALS ? current : current + key;
  if (integer === '0') return key;
  return integer.length >= MAX_INTEGER_DIGITS ? current : current + key;
}

/** Un tasto del tastierino con la virgola. */
export function pressCountKey(entry: QuantityEntry, key: WeightKey): QuantityEntry {
  const current = entry.count.replaceNext ? '' : entry.count.text;
  return {
    ...entry,
    count: { text: pressedText(current, key), exact: null, replaceNext: false },
  };
}

/** I pezzi come si leggono nel foglio; vuoto se non c'è ancora niente. */
export function countText(entry: QuantityEntry): string {
  return entry.count.text;
}

function countOf({ text, exact }: CountInput): number {
  return exact ?? (text === '' ? 0 : Number(text.replace(',', '.')));
}

/** La quantità da salvare. A zero pezzi non ci sono pezzi: il database li vuole positivi. */
export function amountOf(entry: QuantityEntry, weight: PieceWeight | null): Amount {
  if (entry.unit === 'grams' || weight === null) {
    return { quantity: netGrams(entry.grams), pieces: null };
  }
  const count = countOf(entry.count);
  return {
    quantity: quantityFor(count, weight),
    pieces: count > 0 ? { count, name: weight.name } : null,
  };
}

export function canConfirm(entry: QuantityEntry, weight: PieceWeight | null): boolean {
  return amountOf(entry, weight).quantity > 0;
}

/** Cambia unità convertendo il valore; senza il peso di un pezzo resta in grammi. */
export function switchUnit(
  entry: QuantityEntry,
  unit: QuantityUnit,
  weight: PieceWeight | null,
): QuantityEntry {
  if (unit === entry.unit || weight === null) return entry;
  const { quantity } = amountOf(entry, weight);
  const start = quantity > 0 ? { quantity, pieces: null } : undefined;
  // I pezzi restano da parte: se i grammi sono ancora i loro, tornando indietro 1,5 è 1,5.
  if (unit === 'grams') return { ...startQuantity(start, unit, weight), count: entry.count };
  const count = countOf(entry.count);
  const kept = count > 0 && quantityFor(count, weight) === quantity;
  return kept
    ? { ...entry, unit, count: { ...entry.count, replaceNext: true } }
    : startQuantity(start, unit, weight);
}

/**
 * Una scorciatoia: con `count` la quantità è a pezzi ("2 vasetti"), senza ("Tutta") resta
 * nell'unità in uso.
 */
export function pickShortcut(
  entry: QuantityEntry,
  shortcut: { grams: number; count?: number },
  weight: PieceWeight | null,
): QuantityEntry {
  const { grams, count } = shortcut;
  if (count !== undefined && weight !== null) {
    return startQuantity(
      { quantity: grams, pieces: { count, name: weight.name } },
      'pieces',
      weight,
    );
  }
  return startQuantity({ quantity: grams, pieces: null }, entry.unit, weight);
}
