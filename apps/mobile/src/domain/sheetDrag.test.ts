import { describe, expect, it } from 'vitest';

import { sheetCloses, SHEET_FLICK } from './sheetDrag';

const HEIGHT = 600;

describe('sheetCloses', () => {
  it('chiude oltre un quarto dell altezza, anche lasciando il foglio da fermi', () => {
    expect(sheetCloses({ offset: 151, height: HEIGHT, velocity: 0 })).toBe(true);
    expect(sheetCloses({ offset: 150, height: HEIGHT, velocity: 0 })).toBe(false);
  });

  it('chiude con uno scatto verso il basso anche dopo pochi punti', () => {
    expect(sheetCloses({ offset: 12, height: HEIGHT, velocity: SHEET_FLICK })).toBe(true);
    expect(sheetCloses({ offset: 12, height: HEIGHT, velocity: SHEET_FLICK - 1 })).toBe(false);
  });

  it('uno scatto verso l alto lo tiene aperto anche se è sceso molto', () => {
    expect(sheetCloses({ offset: 400, height: HEIGHT, velocity: -SHEET_FLICK })).toBe(false);
    expect(sheetCloses({ offset: 400, height: HEIGHT, velocity: -100 })).toBe(true);
  });

  it('riportato in cima, o non ancora misurato, resta aperto', () => {
    expect(sheetCloses({ offset: 0, height: HEIGHT, velocity: 2000 })).toBe(false);
    expect(sheetCloses({ offset: 40, height: 0, velocity: 2000 })).toBe(false);
  });
});
