import { describe, expect, it } from 'vitest';

import { type KeypadKey, pressKey } from './gramEntry';
import type { Amount, PieceWeight } from './pieces';
import {
  amountOf,
  canConfirm,
  countText,
  openQuantity,
  pickLast,
  pickShortcut,
  pressCountKey,
  pressGramKey,
  type QuantityEntry,
  shownQuantity,
  startQuantity,
  switchUnit,
} from './quantityEntry';
import type { WeightKey } from './weight';

const EGG: PieceWeight = { grams: 60, name: 'uovo' };
const eggs = (count: number, quantity = count * 60): Amount => ({
  quantity,
  pieces: { count, name: 'uovo' },
});
const grams = (quantity: number): Amount => ({ quantity, pieces: null });

const count = (entry: QuantityEntry, ...keys: WeightKey[]) => keys.reduce(pressCountKey, entry);
const weigh = (entry: QuantityEntry, ...keys: KeypadKey[]) => keys.reduce(pressGramKey, entry);
const empty = (unit: 'grams' | 'pieces') => startQuantity(undefined, unit, EGG);

describe('startQuantity', () => {
  it('vuoto, nell’unità chiesta', () => {
    expect(amountOf(empty('grams'), EGG)).toEqual(grams(0));
    expect(amountOf(empty('pieces'), EGG)).toEqual(grams(0));
    expect(empty('pieces').unit).toBe('pieces');
    expect(canConfirm(empty('pieces'), EGG)).toBe(false);
  });

  it('parte dai pezzi di prima, con il peso del pezzo di adesso', () => {
    const entry = startQuantity(eggs(2), 'pieces', { grams: 65, name: 'uovo' });
    expect(countText(entry)).toBe('2');
    expect(amountOf(entry, { grams: 65, name: 'uovo' })).toEqual(eggs(2, 130));
  });

  it('converte una quantità in grammi se si apre a pezzi', () => {
    expect(amountOf(startQuantity(grams(90), 'pieces', EGG), EGG)).toEqual(eggs(1.5, 90));
  });

  it('senza il peso di un pezzo si apre in grammi', () => {
    const entry = startQuantity(eggs(2), 'pieces', null);
    expect(entry.unit).toBe('grams');
    expect(amountOf(entry, null)).toEqual(grams(120));
  });
});

describe('pressCountKey', () => {
  it('scrive i decimali con la virgola', () => {
    expect(amountOf(count(empty('pieces'), '1', 'comma', '5'), EGG)).toEqual(eggs(1.5, 90));
    expect(countText(count(empty('pieces'), 'comma', '5'))).toBe('0,5');
    expect(countText(count(empty('pieces'), '2', 'comma'))).toBe('2,');
    expect(amountOf(count(empty('pieces'), '2', 'comma'), EGG)).toEqual(eggs(2));
  });

  it('una virgola sola, due decimali, tre cifre intere, niente zeri davanti', () => {
    expect(countText(count(empty('pieces'), '1', 'comma', '2', 'comma', '5', '7'))).toBe('1,25');
    expect(countText(count(empty('pieces'), '1', '2', '3', '4'))).toBe('123');
    expect(countText(count(empty('pieces'), '0', '7'))).toBe('7');
  });

  it('la prima cifra sostituisce il valore proposto, cancella lo toglie', () => {
    const start = startQuantity(eggs(12), 'pieces', EGG);
    expect(countText(count(start, '3'))).toBe('3');
    expect(countText(count(start, 'delete'))).toBe('');
    expect(countText(count(empty('pieces'), '1', '2', 'delete'))).toBe('1');
  });

  it('zero pezzi non si conferma', () => {
    expect(canConfirm(count(empty('pieces'), '0'), EGG)).toBe(false);
    expect(canConfirm(count(empty('pieces'), '0', 'comma', '0'), EGG)).toBe(false);
    // Un decimo di un chicco da 1 g non pesa neanche un grammo.
    expect(canConfirm(count(empty('pieces'), 'comma', '1'), { grams: 1, name: null })).toBe(false);
    expect(canConfirm(count(empty('pieces'), '1'), EGG)).toBe(true);
  });
});

describe('switchUnit', () => {
  it('da grammi a pezzi e ritorno il valore è lo stesso, senza residui', () => {
    const typed = weigh(empty('grams'), '1', '2', '0');
    const pieces = switchUnit(typed, 'pieces', EGG);
    expect(countText(pieces)).toBe('2');
    expect(amountOf(pieces, EGG)).toEqual(eggs(2));
    expect(amountOf(switchUnit(pieces, 'grams', EGG), EGG)).toEqual(grams(120));
  });

  it.each([
    [100, 60, '1,67'],
    [100, 900, '0,11'],
    [85, 33, '2,58'],
    [1, 60, '0,02'],
  ])('%s g con pezzi da %s g: %s pezzi, e i grammi restano quelli', (g, piece, text) => {
    const weight = { grams: piece, name: null };
    const pieces = switchUnit(startQuantity(grams(g), 'grams', weight), 'pieces', weight);
    expect(countText(pieces)).toBe(text);
    expect(amountOf(pieces, weight).quantity).toBe(g);
    expect(amountOf(switchUnit(pieces, 'grams', weight), weight)).toEqual(grams(g));
  });

  it('guardare i grammi e tornare indietro non cambia i pezzi', () => {
    const typed = count(empty('pieces'), '1', 'comma', '5');
    const weight = { grams: 33, name: null };
    // 1,5 × 33 = 49,5, cioè 50 g, che da soli sarebbero 1,52 pezzi.
    const back = switchUnit(switchUnit(typed, 'grams', weight), 'pieces', weight);
    expect(countText(back)).toBe('1,5');
    expect(amountOf(back, weight)).toEqual({ quantity: 50, pieces: { count: 1.5, name: null } });
    // La prossima cifra sostituisce, come dopo ogni cambio di unità.
    expect(countText(pressCountKey(back, '2'))).toBe('2');
    // Se invece i grammi cambiano, si converte da quelli.
    const other = weigh(switchUnit(typed, 'grams', weight), '6', '6');
    expect(countText(switchUnit(other, 'pieces', weight))).toBe('2');
  });

  it('una quantità maggiore di zero non diventa mai zero', () => {
    const weight = { grams: 500, name: null };
    const pieces = switchUnit(startQuantity(grams(1), 'grams', weight), 'pieces', weight);
    expect(countText(pieces)).toBe('0,01');
    expect(amountOf(pieces, weight).quantity).toBe(1);
    expect(amountOf(switchUnit(pieces, 'grams', weight), weight)).toEqual(grams(1));
  });

  it('un pezzo che pesa meno di un grammo resta scritto passando dai grammi', () => {
    const weight = { grams: 0.3, name: null };
    const one = count(empty('pieces'), '1');
    const back = switchUnit(switchUnit(one, 'grams', weight), 'pieces', weight);
    expect(countText(back)).toBe('1');
  });

  it('se si cancellano i grammi i pezzi di prima non tornano', () => {
    const typed = switchUnit(count(empty('pieces'), '2'), 'grams', EGG);
    expect(countText(switchUnit(weigh(typed, 'delete'), 'pieces', EGG))).toBe('');
  });

  it('porta il netto, e nei grammi la tara riparte da zero', () => {
    const tared = weigh(empty('grams'), '1', '5', '8', 'tare', '3', '8');
    const pieces = switchUnit(tared, 'pieces', EGG);
    expect(amountOf(pieces, EGG)).toEqual(eggs(2));
    expect(switchUnit(pieces, 'grams', EGG).grams).toMatchObject({ gross: '120', tare: '' });
  });

  it('un campo vuoto resta vuoto', () => {
    expect(countText(switchUnit(empty('grams'), 'pieces', EGG))).toBe('');
    expect(switchUnit(empty('pieces'), 'grams', EGG).grams.gross).toBe('');
  });

  it('senza il peso di un pezzo, o verso la stessa unità, non cambia niente', () => {
    const typed = weigh(empty('grams'), '5');
    expect(switchUnit(typed, 'pieces', null)).toBe(typed);
    expect(switchUnit(typed, 'grams', EGG)).toBe(typed);
  });
});

describe('cambiare il peso di un pezzo', () => {
  it('tiene i pezzi e rifà i grammi', () => {
    const entry = count(empty('pieces'), '2');
    expect(amountOf(entry, { grams: 65, name: 'uovo' })).toEqual(eggs(2, 130));
  });
});

describe('pickShortcut', () => {
  it('una scorciatoia a pezzi passa a pezzi', () => {
    const picked = pickShortcut(empty('grams'), { grams: 120, count: 2 }, EGG);
    expect(picked.unit).toBe('pieces');
    expect(amountOf(picked, EGG)).toEqual(eggs(2));
  });

  it('"Tutta" resta nell’unità in uso', () => {
    const portion = { grams: 60, name: 'porzione' };
    const whole = { grams: 240 };
    expect(amountOf(pickShortcut(empty('grams'), whole, portion), portion)).toEqual(grams(240));
    expect(amountOf(pickShortcut(empty('pieces'), whole, portion), portion)).toEqual({
      quantity: 240,
      pieces: { count: 4, name: 'porzione' },
    });
  });
});

describe('openQuantity', () => {
  const open = (last: Amount | undefined, weight: PieceWeight | null, openInPieces = true) =>
    amountOf(openQuantity({ last, openInPieces, weight }), weight);
  const jar: Amount = { quantity: 170, pieces: { count: 1, name: 'vasetto' } };

  it("riparte dall'ultima volta, nell'unità usata per ultima", () => {
    expect(open(eggs(2), EGG)).toEqual(eggs(2));
    expect(open(eggs(2), EGG, false)).toEqual(grams(120));
    // In questo pasto in grammi, altrove a pezzi: stessi grammi, contati.
    expect(open(grams(90), EGG)).toEqual(eggs(1.5, 90));
    expect(open(undefined, EGG)).toEqual(grams(0));
    expect(openQuantity({ last: undefined, openInPieces: true, weight: EGG }).unit).toBe('pieces');
  });

  it.each([
    ['nome e peso', jar, { grams: 15, name: 'cucchiaio' }],
    ['solo il peso', eggs(2), { grams: 55, name: 'uovo' }],
  ])('se del pezzo è cambiato %s resta a pezzi ma vuoto: non propone altri grammi', (_, last, weight) => {
    const entry = openQuantity({ last, openInPieces: true, weight });
    expect(entry.unit).toBe('pieces');
    expect(countText(entry)).toBe(countText(empty('pieces')));
    expect(canConfirm(entry, weight)).toBe(false);
    // "3" vuol dire tre pezzi, non tre grammi.
    expect(amountOf(count(entry, '3'), weight).pieces?.count).toBe(3);
  });

  it('se il pezzo è cambiato e si usavano i grammi, o non c’è più, parte dai grammi di allora', () => {
    expect(open(eggs(2), { grams: 55, name: 'uovo' }, false)).toEqual(grams(120));
    expect(open(eggs(2), null)).toEqual(grams(120));
  });

  it('una voce da modificare si apre com’è, e vince sull’ultima volta', () => {
    const options = { last: eggs(2), openInPieces: true, weight: EGG };
    expect(amountOf(openQuantity({ ...options, start: eggs(3) }), EGG)).toEqual(eggs(3));
    expect(amountOf(openQuantity({ ...options, start: grams(50) }), EGG)).toEqual(grams(50));
  });
});

describe('pickLast', () => {
  it.each([
    ['stesso pezzo', eggs(2), EGG, eggs(2)],
    ['peso cambiato', eggs(2), { grams: 55, name: 'uovo' }, grams(120)],
    ['nome cambiato', eggs(2), { grams: 60, name: 'cucchiaio' }, grams(120)],
    ['in grammi', grams(100), EGG, grams(100)],
  ])('%s: registra i grammi di allora', (_, last, weight, expected) => {
    expect(amountOf(pickLast(last, weight), weight)).toEqual(expected);
  });
});

it('in grammi il tastierino è quello di sempre', () => {
  const entry = weigh(empty('grams'), '5', '0', '0');
  expect(entry.grams).toEqual(['5', '0', '0'].reduce((e, k) => pressKey(e, k as KeypadKey), empty('grams').grams));
  expect(amountOf(entry, EGG)).toEqual(grams(500));
});

describe('shownQuantity', () => {
  const opening = (last: Amount | undefined) => ({ last, openInPieces: false, weight: EGG });

  it('non toccata segue la proposta: cambiando pasto diventa la sua ultima quantità', () => {
    expect(amountOf(shownQuantity(null, opening(grams(200))), EGG)).toEqual(grams(200));
    expect(amountOf(shownQuantity(null, opening(grams(500))), EGG)).toEqual(grams(500));
    expect(canConfirm(shownQuantity(null, opening(undefined)), EGG)).toBe(false);
  });

  it('toccata resta quella, anche cambiando pasto', () => {
    const typed = weigh(shownQuantity(null, opening(grams(200))), '1', '8', '0');
    expect(amountOf(shownQuantity(typed, opening(grams(500))), EGG)).toEqual(grams(180));
  });

  it('cancellata resta vuota: la proposta non torna da sola', () => {
    const typed = weigh(shownQuantity(null, opening(grams(200))), 'delete');
    expect(canConfirm(shownQuantity(typed, opening(grams(500))), EGG)).toBe(false);
  });

  describe('scelta solo l’unità', () => {
    it('l’unità già in uso non ferma la proposta', () => {
      expect(amountOf(shownQuantity(null, opening(grams(200)), 'grams'), EGG)).toEqual(grams(200));
      expect(amountOf(shownQuantity(null, opening(grams(500)), 'grams'), EGG)).toEqual(grams(500));
    });

    it('la proposta del nuovo pasto si legge nell’unità scelta', () => {
      expect(amountOf(shownQuantity(null, opening(grams(90)), 'pieces'), EGG)).toEqual(eggs(1.5));
      expect(amountOf(shownQuantity(null, opening(grams(300)), 'pieces'), EGG)).toEqual(eggs(5));
      const inPieces = { last: eggs(2), openInPieces: true, weight: EGG };
      expect(amountOf(shownQuantity(null, inPieces, 'grams'), EGG)).toEqual(grams(120));
    });

    it('un pasto senza ultima quantità resta vuoto, nell’unità scelta', () => {
      const entry = shownQuantity(null, opening(undefined), 'pieces');
      expect(entry.unit).toBe('pieces');
      expect(canConfirm(entry, EGG)).toBe(false);
    });

    it('andata e ritorno ridà i pezzi di prima', () => {
      const weight = { grams: 33, name: null };
      const last: Amount = { quantity: 50, pieces: { count: 1.5, name: null } };
      const entry = shownQuantity(null, { last, openInPieces: true, weight }, 'pieces');
      expect(amountOf(entry, weight)).toEqual(last);
    });

    it('la quantità digitata vince, con la sua unità', () => {
      const typed = weigh(empty('grams'), '1', '8', '0');
      expect(shownQuantity(typed, opening(grams(500)), 'pieces')).toBe(typed);
    });
  });
});
