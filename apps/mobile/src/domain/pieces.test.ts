import { describe, expect, it } from 'vitest';

import {
  type Amount,
  amountText,
  entryPieceRule,
  formatPieces,
  ingredientAmount,
  fullAmountText,
  parsePieceWeight,
  type PieceRule,
  piecesOf,
  pieceWeightText,
  quantityFor,
  readPieceForm,
  spokenAmount,
  suggestedPieceName,
} from './pieces';

const eggs = (count: number, quantity = count * 60): Amount => ({
  quantity,
  pieces: { count, name: 'uovo' },
});
const grams = (quantity: number): Amount => ({ quantity, pieces: null });

describe('piecesOf', () => {
  it('legge le due colonne: senza numero non ci sono pezzi', () => {
    expect(piecesOf(2, 'uovo')).toEqual({ count: 2, name: 'uovo' });
    expect(piecesOf(1.5, null)).toEqual({ count: 1.5, name: null });
    expect(piecesOf(null, null)).toBeNull();
  });
});

describe('formatPieces', () => {
  it.each([
    [1, 'uovo', '1 uovo'],
    [2, 'uovo', '2 uova'],
    [1.5, 'uovo', '1,5 uova'],
    [0.5, 'uovo', '0,5 uovo'],
    [0.25, 'fetta di pane', '0,25 fetta di pane'],
    [3, 'fetta di pane', '3 fette di pane'],
    [1, null, '1 pezzo'],
    [2, null, '2 pezzi'],
    [10, '  ', '10 pezzi'],
    [4 / 3, 'uovo', '1,33 uova'],
    // Si legge "1": il nome segue il numero che si vede.
    [1.001, 'uovo', '1 uovo'],
  ])('%s %s → %s', (count, name, text) => {
    expect(formatPieces({ count, name })).toBe(text);
  });
});

describe('testo di una quantità', () => {
  it('a pezzi dice i pezzi, altrimenti grammi o millilitri', () => {
    expect(amountText(eggs(2), 'g')).toBe('2 uova');
    expect(amountText(grams(119.6), 'g')).toBe('120 g');
    expect(amountText(grams(200), 'ml')).toBe('200 ml');
  });

  it('per esteso affianca i grammi ai pezzi', () => {
    expect(fullAmountText(eggs(2), 'g')).toBe('2 uova · 120 g');
    expect(fullAmountText(grams(120), 'g')).toBe('120 g');
  });

  it('il lettore dello schermo legge i pezzi e poi i grammi', () => {
    expect(spokenAmount(eggs(2), 'g')).toBe('2 uova, 120 grammi');
    expect(spokenAmount({ quantity: 200, pieces: { count: 1, name: 'bicchiere' } }, 'ml')).toBe(
      '1 bicchiere, 200 millilitri',
    );
    expect(spokenAmount(grams(120), 'g')).toBe('120 grammi');
  });

  it('il peso di un pezzo', () => {
    expect(pieceWeightText({ grams: 60, name: 'uovo' }, 'g')).toBe('1 uovo = 60 g');
    expect(pieceWeightText({ grams: 12.5, name: null }, 'g')).toBe('1 pezzo = 12,5 g');
    expect(pieceWeightText({ grams: 100 / 3, name: 'porzione' }, 'g')).toBe('1 porzione = 33 g');
  });
});

describe('ingredientAmount', () => {
  it('legge la quantità di un ingrediente, pesato a crudo', () => {
    const pieces = { count: 2, name: 'uovo' };
    expect(ingredientAmount({ gramsRaw: 120, pieces })).toEqual(eggs(2));
  });
});

describe('quantityFor', () => {
  it('dà grammi interi, senza residui', () => {
    expect(quantityFor(2, { grams: 60, name: null })).toBe(120);
    expect(quantityFor(1.5, { grams: 61, name: null })).toBe(92);
    expect(quantityFor(3, { grams: 100 / 3, name: null })).toBe(100);
    expect(quantityFor(1.15, { grams: 100, name: null })).toBe(115);
    // 0,35 × 130 è 45,499999… in binario: vale 45,5 e arrotonda a 46.
    expect(quantityFor(0.35, { grams: 130, name: null })).toBe(46);
  });
});

describe('suggestedPieceName', () => {
  it.each([
    ['Uovo di gallina', 'uovo'],
    ["Albume d'uovo", 'uovo'],
    ['Tuorlo d’uovo', 'uovo'],
    ['Pane nuovo', null],
    ['Riso bianco', null],
  ])('%s → %s', (food, name) => {
    expect(suggestedPieceName(food)).toBe(name);
  });
});

describe('parsePieceWeight', () => {
  it('legge il valore delle impostazioni', () => {
    expect(parsePieceWeight('{"g":60,"name":"uovo"}')).toEqual({ grams: 60, name: 'uovo' });
    expect(parsePieceWeight('{"g":12.5,"name":null}')).toEqual({ grams: 12.5, name: null });
    expect(parsePieceWeight('{"g":60}')).toEqual({ grams: 60, name: null });
    expect(parsePieceWeight('{"g":60,"name":" "}')).toEqual({ grams: 60, name: null });
  });

  it.each([null, '', 'x', 'null', '60', '[]', '{}', '{"g":"60"}', '{"g":0}', '{"g":-1}', '{"g":1e999}'])(
    'un valore illeggibile vale come assente: %s',
    (value) => {
      expect(parsePieceWeight(value)).toBeNull();
    },
  );
});

describe('readPieceForm', () => {
  it('accetta i decimali e un nome vuoto', () => {
    expect(readPieceForm('60', ' uovo ')).toEqual({ grams: 60, name: 'uovo' });
    expect(readPieceForm('12,5', '')).toEqual({ grams: 12.5, name: null });
  });

  it.each(['', '0', '0,00', 'abc', '-3', '1,234'])('rifiuta il peso «%s»', (text) => {
    expect(readPieceForm(text, 'uovo')).toBeNull();
  });
});

describe('entryPieceRule', () => {
  const free: PieceRule = { kind: 'free', weight: { grams: 65, name: 'uovo' } };
  const portions: PieceRule = { kind: 'fixed', weight: { grams: 85, name: 'porzione' } };
  const none: PieceRule = { kind: 'none', weight: null };

  it('una voce a pezzi tiene il peso di quando è stata registrata', () => {
    expect(entryPieceRule(free, eggs(2))).toEqual({
      kind: 'free',
      weight: { grams: 60, name: 'uovo' },
    });
  });

  it('una voce in grammi usa il peso ricordato', () => {
    expect(entryPieceRule(free, grams(100))).toEqual(free);
    expect(entryPieceRule(undefined, grams(100))).toEqual({ kind: 'free', weight: null });
  });

  it('una ricetta non cambia il peso della porzione, nemmeno se la resa è diventata a peso', () => {
    const entry: Amount = { quantity: 160, pieces: { count: 2, name: 'porzione' } };
    const fixed = { kind: 'fixed', weight: { grams: 80, name: 'porzione' } };
    expect(entryPieceRule(portions, entry, true)).toEqual(fixed);
    expect(entryPieceRule(none, entry, true)).toEqual(fixed);
    expect(entryPieceRule(none, grams(160), true)).toEqual(none);
  });

  it('una ricetta che non c’è più non si conta a pezzi', () => {
    expect(entryPieceRule(undefined, grams(160), true)).toEqual(none);
    expect(entryPieceRule(free, grams(160), true)).toEqual(none);
  });
});
