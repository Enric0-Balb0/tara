import { describe, expect, it } from 'vitest';

import { normalizeBarcode } from './barcode';

describe('normalizeBarcode (come il backend)', () => {
  it('lascia com\'è un EAN-13 e un EAN-8', () => {
    expect(normalizeBarcode('3017620422003')).toBe('3017620422003');
    expect(normalizeBarcode('96385074')).toBe('96385074');
  });

  it("porta un UPC-A di 12 cifre a EAN-13 con lo zero davanti", () => {
    expect(normalizeBarcode('036000291452')).toBe('0036000291452');
  });

  it('porta un GTIN-14 con lo zero davanti a EAN-13, ma non uno senza', () => {
    expect(normalizeBarcode('03017620422003')).toBe('3017620422003');
    expect(normalizeBarcode('13017620422003')).toBe('13017620422003');
  });

  it('toglie spazi e trattini scritti a mano', () => {
    expect(normalizeBarcode(' 3017 6204 22003 ')).toBe('3017620422003');
    expect(normalizeBarcode('8-001-505-005-707')).toBe('8001505005707');
  });

  it('rifiuta ciò che non è da 8 a 14 cifre', () => {
    expect(normalizeBarcode('1234567')).toBeNull();
    expect(normalizeBarcode('123456789012345')).toBeNull();
    expect(normalizeBarcode('30176204220ab')).toBeNull();
    expect(normalizeBarcode('')).toBeNull();
  });
});
