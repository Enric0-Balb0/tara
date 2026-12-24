import { describe, expect, it } from 'vitest';

import { emptyFoodTexts } from './foodForm';
import { parseProduct, prefillFromProduct } from './offProduct';
import { formChanged } from './unsavedForm';

const EMPTY = { name: '', brand: '', unit: 'g', texts: emptyFoodTexts() };

describe('formChanged', () => {
  it('un modulo appena aperto non è cambiato', () => {
    expect(formChanged(EMPTY, { ...EMPTY, texts: emptyFoodTexts() })).toBe(false);
  });

  it('un testo, una scelta o un valore diverso è una modifica', () => {
    expect(formChanged(EMPTY, { ...EMPTY, name: 'Skyr' })).toBe(true);
    expect(formChanged(EMPTY, { ...EMPTY, unit: 'ml' })).toBe(true);
    expect(formChanged(EMPTY, { ...EMPTY, texts: { ...EMPTY.texts, fat_g: '0' } })).toBe(true);
  });

  it("tornare a com'era non è una modifica, e gli spazi intorno non contano", () => {
    const opened = { ...EMPTY, name: 'Skyr' };
    expect(formChanged(opened, { ...opened, name: 'Skyr ' })).toBe(false);
    expect(formChanged(EMPTY, { ...EMPTY, brand: '  ' })).toBe(false);
  });

  it('un campo che manca vale come vuoto', () => {
    expect(formChanged({ texts: {} }, { texts: { fat_g: '' } })).toBe(false);
    expect(formChanged({ texts: {} }, { texts: { fat_g: '1' } })).toBe(true);
  });

  it('precompilato da Open Food Facts conta solo ciò che si tocca', () => {
    const product = parseProduct({
      barcode: '3017620422003',
      name: 'Nutella',
      brand: 'Ferrero',
      base_unit: 'g',
      serving_g: 15,
      provenance: 'open_food_facts',
      values: { energy_kcal: 539, fat_g: 30.9, carbs_g: 57.5, protein_g: 6.3 },
      missing_macros: [],
    });
    if (product === null) throw new Error('prodotto non letto');
    const { name, texts } = prefillFromProduct(product);
    const opened = { name, texts };
    expect(formChanged(opened, { name, texts: { ...texts } })).toBe(false);
    expect(formChanged(opened, { name, texts: { ...texts, fat_g: '31' } })).toBe(true);
  });

  it('un elenco cambia con gli elementi, le quantità e l’ordine', () => {
    const oats = { foodId: 'avena', gramsRaw: 40, pieces: null };
    const eggs = { foodId: 'uovo', gramsRaw: 120, pieces: { count: 2, name: 'uovo' } };
    const opened = { items: [oats, eggs] };
    expect(formChanged(opened, { items: [{ ...oats }, { ...eggs }] })).toBe(false);
    expect(formChanged(opened, { items: [oats] })).toBe(true);
    expect(formChanged(opened, { items: [eggs, oats] })).toBe(true);
    expect(formChanged(opened, { items: [oats, { ...eggs, gramsRaw: 60 }] })).toBe(true);
    expect(formChanged(opened, { items: [oats, { ...eggs, pieces: null }] })).toBe(true);
  });
});
