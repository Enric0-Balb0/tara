/**
 * Quantità a pezzi (RF-41): "2 uova" invece di 120 g. I grammi (o millilitri) restano la verità
 * e tutti i calcoli usano solo quelli; i pezzi dicono come si è inserita la quantità e si
 * salvano accanto, come il nome dell'alimento: cambiare poi il peso di un uovo non li tocca.
 */

import type { BaseUnit } from './food';
import { parseLabelValue } from './foodForm';
import { formatAmount, formatNumber } from './format';
import { MAX_DIGITS } from './gramEntry';
import { pluralizeServing } from './serving';

export interface Pieces {
  count: number;
  /** Nome al singolare ("uovo"); null vale "pezzo". */
  name: string | null;
}

/** La quantità di una voce: i grammi (o ml) e, se si è inserita così, i pezzi. */
export interface Amount {
  quantity: number;
  pieces: Pieces | null;
}

/** Quanto pesa un pezzo, in grammi o ml. */
export interface PieceWeight {
  grams: number;
  name: string | null;
}

/**
 * Come si conta a pezzi un alimento:
 * - `free`: il peso lo dice l'utente; null finché non l'ha detto;
 * - `fixed`: la porzione di una ricetta, calcolata dalla resa;
 * - `none`: una ricetta con la resa a peso, che si registra solo in grammi.
 */
export type PieceRule =
  | { kind: 'free'; weight: PieceWeight | null }
  | { kind: 'fixed'; weight: PieceWeight }
  | { kind: 'none'; weight: null };

const NO_PIECES: PieceRule = { kind: 'none', weight: null };

/** I pezzi dalle due colonne `pieces` e `piece_name`. */
export function piecesOf(count: number | null, name: string | null): Pieces | null {
  return count === null ? null : { count, name };
}

/** La quantità di un ingrediente, che si chiama `gramsRaw`: si pesa a crudo. */
export function ingredientAmount(item: { gramsRaw: number; pieces: Pieces | null }): Amount {
  return { quantity: item.gramsRaw, pieces: item.pieces };
}

const nameOr = (name: string | null, missing: string) => name?.trim() || missing;
const spokenUnit = (unit: BaseUnit) => (unit === 'ml' ? 'millilitri' : 'grammi');

/**
 * Il numero dei pezzi: due decimali al massimo, senza zeri in coda ("2", "1,5", "0,25"). Un
 * pezzettino si legge almeno "0,01": mai "0 pezzi" accanto a dei grammi.
 */
export function formatCount(count: number): string {
  return formatNumber(count > 0 ? Math.max(count, 0.01) : count, 2).replace(/,?0+$/, '');
}

/** "uovo" o "uova": singolare fino a 1, sul numero che si legge. */
export function pieceWord(count: number, name: string | null): string {
  const single = nameOr(name, 'pezzo');
  return Math.round(count * 100) / 100 <= 1 ? single : pluralizeServing(single);
}

/** "2 uova", "0,5 uovo", "3 pezzi". */
export function formatPieces({ count, name }: Pieces): string {
  return `${formatCount(count)} ${pieceWord(count, name)}`;
}

const gramsText = (quantity: number, unit: BaseUnit) =>
  `${formatAmount(quantity, 'grams')} ${unit}`;

/** Come si scrive una quantità nel piano e nell'immagine della giornata: "2 uova" o "120 g". */
export function amountText({ quantity, pieces }: Amount, unit: BaseUnit): string {
  return pieces ? formatPieces(pieces) : gramsText(quantity, unit);
}

/** Con i grammi accanto ai pezzi: "2 uova · 120 g". */
export function fullAmountText(amount: Amount, unit: BaseUnit): string {
  return amount.pieces
    ? `${formatPieces(amount.pieces)} · ${gramsText(amount.quantity, unit)}`
    : gramsText(amount.quantity, unit);
}

/** Per il lettore dello schermo: "2 uova, 120 grammi". */
export function spokenAmount({ quantity, pieces }: Amount, unit: BaseUnit): string {
  const grams = `${formatAmount(quantity, 'grams')} ${spokenUnit(unit)}`;
  return pieces ? `${formatPieces(pieces)}, ${grams}` : grams;
}

/** "1 uovo = 60 g", con i decimali se il peso ne ha: "1 biscotto = 12,5 g". */
export function pieceWeightText(weight: PieceWeight, unit: BaseUnit): string {
  return `1 ${nameOr(weight.name, 'pezzo')} = ${weightDigits(weight.grams)} ${unit}`;
}

// Due decimali al massimo, senza zeri in coda.
const weightDigits = (grams: number) => formatNumber(grams, 2).replace(/,?0+$/, '');

/** I grammi di tanti pezzi, interi come quelli del tastierino: mai 119,99 g. */
export function quantityFor(count: number, weight: PieceWeight): number {
  // toPrecision toglie l'errore binario prima di arrotondare, come formatNumber.
  return Math.round(Number((count * weight.grams).toPrecision(12)));
}

/** Il nome proposto per il pezzo: "uovo" se l'alimento lo nomina, altrimenti niente. */
export function suggestedPieceName(foodName: string): string | null {
  return /(^|[^a-zàèéìòù])uovo(?![a-zàèéìòù])/i.test(foodName) ? 'uovo' : null;
}

/** Il peso di un pezzo salvato nelle impostazioni; un valore illeggibile vale come assente. */
export function parsePieceWeight(value: string | null): PieceWeight | null {
  if (value === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { g, name } = parsed as { g?: unknown; name?: unknown };
  if (typeof g !== 'number' || !Number.isFinite(g) || g <= 0) return null;
  return { grams: g, name: typeof name === 'string' && name.trim() !== '' ? name.trim() : null };
}

/** Il peso massimo di un pezzo: cinque cifre, come i grammi del tastierino. */
export const MAX_PIECE_GRAMS = 10 ** MAX_DIGITS - 1;

/** Il peso nel campo del mini modulo, senza il separatore delle migliaia; vuoto se non c'è. */
export function pieceWeightField(weight: PieceWeight | null): string {
  return weight ? weightDigits(weight.grams).replace(/\s/g, '') : '';
}

/**
 * Il mini modulo "peso di un pezzo": null se il peso non è un numero tra zero e il massimo.
 * Se il campo del peso è ancora quello proposto vale il peso preciso di `previous`, non quello
 * con due decimali; se non è cambiato niente restituisce proprio `previous`.
 */
export function readPieceForm(
  weightText: string,
  nameText: string,
  previous: PieceWeight | null = null,
): PieceWeight | null {
  const name = nameText.trim() || null;
  if (previous && weightText.trim() === pieceWeightField(previous)) {
    return samePieceName(name, previous.name) ? previous : { grams: previous.grams, name };
  }
  const grams = parseLabelValue(weightText);
  if (grams === null || grams === undefined || grams <= 0 || grams > MAX_PIECE_GRAMS) return null;
  return { grams, name };
}

const samePieceName = (a: string | null, b: string | null) =>
  nameOr(a, 'pezzo') === nameOr(b, 'pezzo');

/**
 * Il peso da ricordare dopo il modulo: quello scritto. Se si è corretto solo il nome di un
 * pezzo che allora pesava altro (`shown`), il peso ricordato adesso resta com'è.
 */
export function pieceToRemember(
  next: PieceWeight,
  shown: PieceWeight | null,
  remembered: PieceWeight | null,
): PieceWeight {
  return shown && remembered && next.grams === shown.grams
    ? { grams: remembered.grams, name: next.name }
    : next;
}

/**
 * L'ultima quantità come si può registrare di nuovo: a pezzi solo se il pezzo è ancora quello,
 * nome e peso; altrimenti i grammi di allora, che sono la verità.
 */
export function reusableAmount(last: Amount, weight: PieceWeight | null): Amount {
  const { quantity, pieces } = last;
  const same =
    pieces !== null &&
    weight !== null &&
    samePieceName(pieces.name, weight.name) &&
    quantityFor(pieces.count, weight) === quantity;
  return same ? last : { quantity, pieces: null };
}

/**
 * Come si conta a pezzi una voce già registrata: se è a pezzi, con il peso che il pezzo aveva
 * allora, altrimenti come il suo alimento adesso. Il peso di allora è quello ricordato, se dà
 * gli stessi grammi; se no si ricava da grammi / pezzi, che è approssimato perché i grammi
 * salvati sono interi. `recipe`: la voce è di una ricetta, la cui porzione non si pesa a mano.
 */
export function entryPieceRule(
  rule: PieceRule | undefined,
  { quantity, pieces }: Amount,
  recipe = false,
): PieceRule {
  const fixed = recipe || (rule !== undefined && rule.kind !== 'free');
  if (pieces) {
    const now = rule?.weight ?? null;
    const unchanged = now !== null && quantityFor(pieces.count, now) === quantity;
    return {
      kind: fixed ? 'fixed' : 'free',
      weight: { grams: unchanged ? now.grams : quantity / pieces.count, name: pieces.name },
    };
  }
  if (rule === undefined || (recipe && rule.kind === 'free')) {
    return recipe ? NO_PIECES : { kind: 'free', weight: null };
  }
  return rule;
}

/** Di quanto cambia un tocco: sotto 20 g uno per volta, sotto 100 cinque, poi dieci. */
const gramStep = (quantity: number) => (quantity < 20 ? 1 : quantity < 100 ? 5 : 10);

/**
 * Le quantità a un tocco da quella di una voce (RF-41): un passo in meno e uno in più; null se non
 * si può andare oltre, cioè sotto 1 g o mezzo pezzo, o sopra le cifre del tastierino. A pezzi il
 * passo è 1, mezzo sotto l'unità, e i grammi seguono `weight` (`entryPieceRule`).
 */
export function amountSteps(
  { quantity, pieces }: Amount,
  weight: PieceWeight | null,
): { less: Amount | null; more: Amount | null } {
  if (pieces === null) {
    const less = quantity > 1 ? Math.max(1, quantity - gramStep(quantity - 1)) : null;
    const more = quantity + gramStep(quantity);
    return {
      less: less === null ? null : { quantity: less, pieces: null },
      more: more <= MAX_PIECE_GRAMS ? { quantity: more, pieces: null } : null,
    };
  }
  const { count, name } = pieces;
  const each = weight ?? { grams: quantity / count, name };
  const at = (next: number): Amount | null => {
    const grams = quantityFor(next, each);
    // Un pezzo leggerissimo arrotonda a zero grammi, che non è una quantità.
    if (grams < 1 || grams > MAX_PIECE_GRAMS) return null;
    return { quantity: grams, pieces: { count: next, name } };
  };
  return {
    less: count > 0.5 ? at(Math.max(0.5, count - (count <= 1 ? 0.5 : 1))) : null,
    more: at(count + (count < 1 ? 0.5 : 1)),
  };
}
