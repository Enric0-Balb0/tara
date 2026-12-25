import { describe, expect, it } from 'vitest';

import {
  addSpoken,
  addTitle,
  menuAddedNotice,
  menuAmounts,
  type MenuAdded,
  undoAddedLabel,
} from './foodMenu';
import type { Amount } from './pieces';

const grams = (quantity: number): Amount => ({ quantity, pieces: null });
const eggs = (count: number): Amount => ({
  quantity: count * 60,
  pieces: { count, name: 'uovo' },
});
const EGG = { grams: 60, name: 'uovo' };
const last = (mealSlotId: string, amount: Amount) => ({ mealSlotId, amount });

function labels(input: Partial<Parameters<typeof menuAmounts>[0]>) {
  return menuAmounts({
    lasts: [],
    mealSlotId: 'pranzo',
    weight: null,
    recipeWeightG: null,
    unit: 'g',
    ...input,
  }).map(({ label }) => label);
}

describe('le quantità pronte di un alimento', () => {
  it('sono al massimo due, diverse, prima quelle dello stesso pasto', () => {
    const lasts = [
      last('cena', grams(180)),
      last('pranzo', grams(200)),
      last('cena', grams(200)),
      last('pranzo', grams(250)),
    ];
    expect(labels({ lasts })).toEqual(['200 g', '250 g']);
    expect(labels({ lasts, mealSlotId: 'cena' })).toEqual(['180 g', '200 g']);
    expect(labels({ lasts, mealSlotId: 'colazione' })).toEqual(['180 g', '200 g']);
  });

  it('se se ne conosce una sola è una sola, anche sapendo quanto pesa un pezzo', () => {
    expect(labels({ lasts: [last('pranzo', grams(200))], weight: EGG })).toEqual(['200 g']);
  });

  it('a pezzi, o nei grammi di allora se il pezzo è cambiato', () => {
    const lasts = [last('pranzo', eggs(2)), last('cena', grams(120))];
    expect(labels({ lasts, weight: EGG })).toEqual(['2 uova']);
    expect(labels({ lasts, weight: { grams: 55, name: 'uovo' } })).toEqual(['120 g']);
  });

  it('mai registrato: un pezzo, se se ne sa il peso, altrimenti niente', () => {
    expect(labels({ weight: EGG })).toEqual(['1 uovo · 60 g']);
    expect(labels({})).toEqual([]);
    expect(labels({ weight: { grams: 0.2, name: 'chicco' } })).toEqual([]);
  });

  it('un liquido è in millilitri', () => {
    const [amount] = menuAmounts({
      lasts: [last('pranzo', grams(250))],
      mealSlotId: 'pranzo',
      weight: null,
      recipeWeightG: null,
      unit: 'ml',
    });
    expect(amount).toMatchObject({ label: '250 ml', spoken: '250 millilitri' });
  });
});

describe('le quantità pronte di una ricetta', () => {
  const portion = { grams: 85, name: 'porzione' };

  it('l’ultima e una porzione', () => {
    const lasts = [last('pranzo', grams(120)), last('pranzo', grams(90))];
    expect(labels({ lasts, weight: portion, recipeWeightG: 340 })).toEqual([
      '120 g',
      '1 porzione · 85 g',
    ]);
  });

  it('se manca una delle due c’è la ricetta intera', () => {
    expect(labels({ weight: portion, recipeWeightG: 340 })).toEqual([
      '1 porzione · 85 g',
      'Intera · 340 g',
    ]);
    // Con la resa a peso le porzioni non ci sono.
    const lasts = [last('pranzo', grams(120))];
    expect(labels({ lasts, recipeWeightG: 340 })).toEqual(['120 g', 'Intera · 340 g']);
    expect(labels({ recipeWeightG: 340 })).toEqual(['Intera · 340 g']);
  });

  it('non ripete la stessa quantità', () => {
    const one = { quantity: 85, pieces: { count: 1, name: 'porzione' } };
    const lasts = [last('pranzo', one)];
    expect(labels({ lasts, weight: portion, recipeWeightG: 340 })).toEqual([
      '1 porzione',
      'Intera · 340 g',
    ]);
    expect(labels({ weight: { ...portion, grams: 340 }, recipeWeightG: 340 })).toEqual([
      '1 porzione · 340 g',
    ]);
  });
});

describe('i testi del menù', () => {
  const lunch = { mealName: 'Pranzo', plan: false };
  const plan = { mealName: 'Pranzo', plan: true };
  const [two] = menuAmounts({
    lasts: [last('pranzo', eggs(2))],
    mealSlotId: 'pranzo',
    weight: EGG,
    recipeWeightG: null,
    unit: 'g',
  });

  it('dove si aggiunge, con il giorno se serve', () => {
    expect(addTitle(lunch, null)).toBe('Aggiungi a Pranzo');
    expect(addTitle(lunch, 'ieri')).toBe('Aggiungi a Pranzo, ieri');
    expect(addTitle(plan, null)).toBe('Aggiungi al piano: Pranzo');
  });

  it('la quantità a voce, con le unità per esteso', () => {
    expect(addSpoken(two!, lunch)).toBe('Aggiungi 2 uova, 120 grammi a Pranzo');
    expect(addSpoken(two!, plan)).toBe('Aggiungi 2 uova, 120 grammi al piano: Pranzo');
  });
});

describe('l’esito al posto del menù', () => {
  const added = (names: string[], plan = false): MenuAdded => ({
    food: { name: "Albume d'uovo", state: 'raw', baseUnit: 'g' },
    amount: grams(200),
    meals: names.map((name) => ({ id: name, name })),
    plan,
    ids: names,
  });

  it('dice i pasti e la quantità', () => {
    expect(menuAddedNotice(added(['Pranzo']))).toEqual({
      text: 'Aggiunto a Pranzo: 200 g',
      spoken: 'Aggiunto a Pranzo: 200 grammi',
    });
    expect(menuAddedNotice(added(['Pranzo', 'Merenda', 'Cena'])).text).toBe(
      'Aggiunto a Pranzo, Merenda e Cena: 200 g',
    );
    expect(menuAddedNotice(added(['Pranzo', 'Cena'], true)).text).toBe(
      'Aggiunto al piano: Pranzo e Cena · 200 g',
    );
  });

  it('"Annulla" dice che cosa e dove', () => {
    expect(undoAddedLabel(added(['Pranzo']))).toBe("Annulla: albume d'uovo a Pranzo");
    expect(undoAddedLabel(added(['Pranzo', 'Cena']))).toBe(
      "Annulla: albume d'uovo a Pranzo e Cena",
    );
  });
});
