import { describe, expect, it } from 'vitest';

import {
  type Amount,
  amountSteps,
  amountText,
  entryPieceRule,
  formatPieces,
  ingredientAmount,
  fullAmountText,
  parsePieceWeight,
  pieceToRemember,
  pieceWeightField,
  type PieceRule,
  piecesOf,
  type PieceWeight,
  pieceWeightText,
  quantityFor,
  readPieceForm,
  reusableAmount,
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
    // Mai "0 pezzi" per una quantità che c'è.
    [0.002, null, '0,01 pezzo'],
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
    expect(pieceWeightText({ grams: 38 / 3, name: 'biscotto' }, 'g')).toBe('1 biscotto = 12,67 g');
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

  it.each(['', '0', '0,00', 'abc', '-3', '1,234', '100000', '99999999999'])('rifiuta il peso «%s»', (text) => {
    expect(readPieceForm(text, 'uovo')).toBeNull();
  });
});

describe('cambiare il peso di un pezzo dal modulo', () => {
  const save = (weight: PieceWeight, weightText = pieceWeightField(weight), name = weight.name) =>
    readPieceForm(weightText, name ?? '', weight);

  it.each([60, 12.5, 38 / 3, 92 / 1.5, 1.2, 99999])('%s g: salvare senza toccare niente', (g) => {
    const weight = { grams: g, name: 'pezzo' };
    // Lo stesso oggetto: chi lo riceve sa che non c'è niente da scrivere.
    expect(save(weight)).toBe(weight);
    const unnamed = { grams: g, name: null };
    expect(save(unnamed)).toBe(unnamed);
  });

  it('propone il peso con due decimali, non arrotondato all’intero', () => {
    expect(pieceWeightField({ grams: 38 / 3, name: null })).toBe('12,67');
    expect(pieceWeightField({ grams: 12.5, name: null })).toBe('12,5');
    expect(pieceWeightField({ grams: 60, name: null })).toBe('60');
    expect(pieceWeightField({ grams: 12345, name: null })).toBe('12345');
    expect(pieceWeightField(null)).toBe('');
  });

  it('cambiato solo il nome, il peso resta quello preciso', () => {
    expect(save({ grams: 38 / 3, name: 'biscoto' }, '12,67', 'biscotto')).toEqual({
      grams: 38 / 3,
      name: 'biscotto',
    });
  });

  it('accetta fino a 99999, come il tastierino dei grammi', () => {
    expect(readPieceForm('99999', '')).toEqual({ grams: 99999, name: null });
  });
});

describe('pieceToRemember', () => {
  const now = { grams: 65, name: 'uovo' };
  const then = { grams: 60, name: 'uovo' };

  it('un peso scritto si ricorda', () => {
    expect(pieceToRemember({ grams: 70, name: 'uovo' }, then, now)).toEqual({
      grams: 70,
      name: 'uovo',
    });
    expect(pieceToRemember(then, null, null)).toEqual(then);
  });

  it('correggere solo il nome su una voce vecchia non riporta il peso di allora', () => {
    const renamed = { grams: 60, name: 'uovo grande' };
    expect(pieceToRemember(renamed, then, now)).toEqual({ grams: 65, name: 'uovo grande' });
    expect(pieceToRemember(renamed, then, null)).toEqual(renamed);
  });
});

describe('reusableAmount: "Ultima volta" con il pezzo di adesso', () => {
  it('riusa i pezzi se nome e peso sono quelli di allora', () => {
    expect(reusableAmount(eggs(2), { grams: 60, name: 'uovo' })).toEqual(eggs(2));
    const biscuits: Amount = { quantity: 38, pieces: { count: 3, name: null } };
    expect(reusableAmount(biscuits, { grams: 12.5, name: null })).toEqual(biscuits);
    expect(reusableAmount(biscuits, { grams: 12.5, name: ' ' })).toEqual(biscuits);
  });

  it('altrimenti restano i grammi di allora', () => {
    const jar: Amount = { quantity: 170, pieces: { count: 1, name: 'vasetto' } };
    expect(reusableAmount(jar, { grams: 15, name: 'cucchiaio' })).toEqual(grams(170));
    expect(reusableAmount(jar, { grams: 170, name: 'coppetta' })).toEqual(grams(170));
    expect(reusableAmount(eggs(2), { grams: 55, name: 'uovo' })).toEqual(grams(120));
    expect(reusableAmount(eggs(2), null)).toEqual(grams(120));
    expect(reusableAmount(grams(100), { grams: 60, name: 'uovo' })).toEqual(grams(100));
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

  it('se il peso ricordato dà gli stessi grammi è quello, con il nome della voce', () => {
    const almond: PieceRule = { kind: 'free', weight: { grams: 1.2, name: 'mandorla' } };
    const one: Amount = { quantity: 1, pieces: { count: 1, name: 'mandorla' } };
    const { weight } = entryPieceRule(almond, one);
    expect(weight).toEqual({ grams: 1.2, name: 'mandorla' });
    // Dieci mandorle sono 12 g, quanto una voce nuova, non 10.
    expect(quantityFor(10, weight!)).toBe(12);

    const biscuit: PieceRule = { kind: 'free', weight: { grams: 12.5, name: 'biscotto' } };
    const three: Amount = { quantity: 38, pieces: { count: 3, name: 'frollino' } };
    expect(entryPieceRule(biscuit, three)).toEqual({
      kind: 'free',
      weight: { grams: 12.5, name: 'frollino' },
    });
    const portion: PieceRule = { kind: 'fixed', weight: { grams: 100 / 3, name: 'porzione' } };
    const part: Amount = { quantity: 33, pieces: { count: 1, name: 'porzione' } };
    expect(entryPieceRule(portion, part, true)).toEqual(portion);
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

describe('amountSteps', () => {
  const steps = (amount: Amount, weight: PieceWeight | null = null) => {
    const { less, more } = amountSteps(amount, weight);
    return [less?.quantity ?? null, more?.quantity ?? null];
  };

  it.each([
    [200, 190, 210],
    [250, 240, 260],
    // Oltre 100 il passo è 10, da 20 a 100 è 5, sotto è 1.
    [100, 95, 110],
    [95, 90, 100],
    [21, 16, 26],
    [20, 19, 25],
    [10, 9, 11],
    [2, 1, 3],
  ])('%s g → %s e %s', (quantity, less, more) => {
    expect(steps(grams(quantity))).toEqual([less, more]);
  });

  it('mai sotto 1 g, né oltre le cifre del tastierino', () => {
    expect(steps(grams(1))).toEqual([null, 2]);
    expect(steps(grams(0.5))).toEqual([null, 1.5]);
    expect(steps(grams(1.5))).toEqual([1, 2.5]);
    expect(steps(grams(99_995))).toEqual([99_985, null]);
  });

  const EGG = { grams: 60, name: 'uovo' };
  const counts = (count: number) => {
    const { less, more } = amountSteps(eggs(count), EGG);
    return [less?.pieces?.count ?? null, more?.pieces?.count ?? null];
  };

  it('a pezzi il passo è 1, mezzo sotto l’unità, mai sotto mezzo pezzo', () => {
    expect(counts(2)).toEqual([1, 3]);
    expect(counts(1.5)).toEqual([0.5, 2.5]);
    expect(counts(1)).toEqual([0.5, 2]);
    expect(counts(0.5)).toEqual([null, 1]);
    expect(counts(1.25)).toEqual([0.5, 2.25]);
    expect(counts(0.25)).toEqual([null, 0.75]);
  });

  it('a pezzi cambiano anche i grammi, e il nome del pezzo resta', () => {
    expect(amountSteps(eggs(2), EGG).more).toEqual(eggs(3));
    // Senza un peso ricordato vale quello della voce.
    expect(steps(eggs(2, 130))).toEqual([65, 195]);
    expect(steps(eggs(1500, 90_000), EGG)).toEqual([89_940, 90_060]);
    expect(steps(eggs(1666, 99_960), EGG)).toEqual([99_900, null]);
  });

  it('un pezzo che pesa meno di mezzo grammo non arriva a zero grammi', () => {
    expect(steps({ quantity: 1, pieces: { count: 2, name: null } }, { grams: 0.4, name: null })).toEqual([
      null, 1,
    ]);
  });

  it('con il peso scritto nel foglio più passi non scivolano: 1 fetta = 12,5 g', () => {
    // Come nel menù della voce: il peso tenuto è quello con cui il foglio ha salvato 3 fette.
    const slice = { grams: 12.5, name: 'fetta' };
    const walk = (start: Amount, way: 'less' | 'more', taps: number) => {
      const seen: number[] = [];
      let now = start;
      for (let tap = 0; tap < taps; tap += 1) {
        now = amountSteps(now, entryPieceRule({ kind: 'free', weight: slice }, now).weight)[way]!;
        seen.push(now.quantity);
      }
      return { now, seen };
    };
    const up = walk({ quantity: 38, pieces: { count: 3, name: 'fetta' } }, 'more', 4);
    expect(up.seen).toEqual([50, 63, 75, 88]);
    expect(walk(up.now, 'less', 4).seen).toEqual([75, 63, 50, 38]);
  });

  it('avanti e indietro con lo stesso peso si torna alla quantità di prima', () => {
    const weight = { grams: 33.4, name: null };
    const start = { quantity: quantityFor(3, weight), pieces: { count: 3, name: null } };
    const down = amountSteps(start, weight).less!;
    expect(amountSteps(down, weight).more).toEqual(start);
  });
});
