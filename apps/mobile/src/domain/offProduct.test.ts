import { describe, expect, it } from 'vitest';

import { parseProduct, prefillFromProduct, provenancesOf, serializeProduct } from './offProduct';

const NUTELLA = {
  barcode: '3017620422003',
  name: 'Nutella',
  brand: 'Ferrero',
  base_unit: 'g',
  serving_g: 15,
  provenance: 'open_food_facts',
  values: {
    energy_kj: 2252,
    energy_kcal: 539,
    fat_g: 30.9,
    sat_fat_g: 10.6,
    carbs_g: 57.5,
    sugars_g: 56.3,
    protein_g: 6.3,
    salt_g: 0.107,
    sodium_mg: 42.8,
  },
  missing_macros: [],
};

describe('parseProduct', () => {
  it('legge la risposta del backend', () => {
    expect(parseProduct(NUTELLA)).toMatchObject({ barcode: '3017620422003', name: 'Nutella' });
  });

  it('rifiuta ciò che non è un prodotto', () => {
    expect(parseProduct(null)).toBeNull();
    expect(parseProduct({ ...NUTELLA, base_unit: 'kg' })).toBeNull();
    expect(parseProduct({ ...NUTELLA, values: 3 })).toBeNull();
    expect(parseProduct({ ...NUTELLA, barcode: 5 })).toBeNull();
  });

  it('ignora i valori non numerici o negativi e i codici sconosciuti', () => {
    const product = parseProduct({ ...NUTELLA, values: { fat_g: 'x', protein_g: -1, boh: 3, carbs_g: 4 } });
    expect(product?.values).toEqual({ carbs_g: 4 });
  });
});

describe('categoria del prodotto (RF-05)', () => {
  it('un server che non la manda è diverso da uno che non la sa', () => {
    expect(parseProduct(NUTELLA)).not.toHaveProperty('group');
    expect(parseProduct({ ...NUTELLA, food_group: null })?.group).toBeNull();
  });

  it('una categoria che l’app non conosce, o di un altro tipo, vale come non saputa', () => {
    for (const bad of ['spazio', '', 3, ['sweets'], {}]) {
      expect(parseProduct({ ...NUTELLA, food_group: bad })?.group).toBeNull();
    }
  });
});

describe('prefillFromProduct (RF-11, RF-12)', () => {
  it('riempie nome, marca, unità, porzione e i valori dell\'etichetta', () => {
    const product = parseProduct(NUTELLA);
    expect(product).not.toBeNull();
    const prefill = prefillFromProduct(product!);
    expect(prefill.name).toBe('Nutella');
    expect(prefill.brand).toBe('Ferrero');
    expect(prefill.unit).toBe('g');
    expect(prefill.servingGrams).toBe('15');
    expect(prefill.servingName).toBe('');
    expect(prefill.texts).toMatchObject({
      energy_kj: '2252',
      energy_kcal: '539',
      fat_g: '30,9',
      carbs_g: '57,5',
      protein_g: '6,3',
      salt_g: '0,11',
    });
    expect(prefill.missing).toEqual([]);
    expect(prefill.notice).toBeNull();
  });

  it('segna come open_food_facts ogni campo riempito', () => {
    const prefill = prefillFromProduct(parseProduct(NUTELLA)!);
    expect(prefill.baseline.fat_g).toEqual({ text: '30,9', provenance: 'open_food_facts' });
    expect(prefill.baseline.fiber_g).toBeUndefined();
  });

  it('con solo i kJ, kcal non manca: si ricavano', () => {
    const product = parseProduct({
      ...NUTELLA,
      values: { energy_kj: 1000, fat_g: 1, carbs_g: 2, protein_g: 3 },
      missing_macros: [],
    })!;
    const prefill = prefillFromProduct(product);
    expect(prefill.texts.energy_kcal).toBe('');
    expect(prefill.missing).toEqual([]);
  });

  it('con macro mancanti li evidenzia e avvisa (RF-12)', () => {
    const product = parseProduct({
      ...NUTELLA,
      values: { fat_g: 1 },
      missing_macros: ['energy_kcal', 'protein_g', 'carbs_g'],
    })!;
    const prefill = prefillFromProduct(product);
    expect(prefill.missing).toEqual(['energy_kcal', 'protein_g', 'carbs_g']);
    expect(prefill.notice).toBe(
      'Dati di Open Food Facts incompleti. Completa con i valori dell’etichetta.',
    );
  });

  it('una scheda senza nome lascia il nome vuoto e senza porzione i campi vuoti', () => {
    const prefill = prefillFromProduct(
      parseProduct({ ...NUTELLA, name: null, brand: null, serving_g: null })!,
    );
    expect(prefill.name).toBe('');
    expect(prefill.brand).toBe('');
    expect(prefill.servingGrams).toBe('');
  });

  it('in ml la unità è ml', () => {
    expect(prefillFromProduct(parseProduct({ ...NUTELLA, base_unit: 'ml' })!).unit).toBe('ml');
  });
});

describe('provenancesOf: per campo, da Open Food Facts o scritto a mano', () => {
  const baseline = {
    fat_g: { text: '30,9', provenance: 'open_food_facts' as const },
    carbs_g: { text: '57,5', provenance: 'open_food_facts' as const },
  };

  it('un valore non toccato resta open_food_facts', () => {
    expect(provenancesOf({ fat_g: '30,9', carbs_g: '57,5' }, baseline)).toEqual({
      fat_g: 'open_food_facts',
      carbs_g: 'open_food_facts',
    });
  });

  it('un valore corretto o scritto da zero è manual', () => {
    expect(provenancesOf({ fat_g: '31', carbs_g: '57,5', protein_g: '6' }, baseline)).toEqual({
      fat_g: 'manual',
      carbs_g: 'open_food_facts',
      protein_g: 'manual',
    });
  });

  it('un campo svuotato non ha provenienza', () => {
    expect(provenancesOf({ fat_g: '', carbs_g: '57,5' }, baseline)).toEqual({
      carbs_g: 'open_food_facts',
    });
  });

  it('senza base tutto è manual', () => {
    expect(provenancesOf({ fat_g: '1' }, {})).toEqual({ fat_g: 'manual' });
  });
});

describe('serializeProduct: il prodotto passa tra le schermate come testo', () => {
  it('rilegge ciò che ha scritto', () => {
    const product = parseProduct(NUTELLA)!;
    expect(parseProduct(JSON.parse(serializeProduct(product)))).toEqual(product);
  });

  it.each([['drinks'], [null]])('anche la categoria (%s)', (group) => {
    const product = parseProduct({ ...NUTELLA, food_group: group })!;
    expect(product.group).toBe(group);
    expect(parseProduct(JSON.parse(serializeProduct(product)))).toEqual(product);
  });
});
