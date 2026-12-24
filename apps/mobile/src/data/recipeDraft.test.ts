import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addItem,
  clearDraft,
  draftChanged,
  getDraft,
  readYield,
  removeItem,
  setItemAmount,
  setName,
  setYieldMode,
  setYieldText,
  startDraft,
  subscribeDraft,
} from './recipeDraft';

const OATS = { id: 'avena', name: 'Avena', state: 'raw' as const, baseUnit: 'g' as const };
const EGG = { id: 'albume', name: "Albume d'uovo", state: 'raw' as const, baseUnit: 'g' as const };
const MILK = {
  id: 'latte',
  name: 'Latte',
  state: 'not_applicable' as const,
  baseUnit: 'ml' as const,
};

const grams = (quantity: number) => ({ quantity, pieces: null });

beforeEach(() => clearDraft());

describe('bozza della ricetta (RF-20)', () => {
  it('parte vuota: nessun id, una porzione, nessun ingrediente', () => {
    expect(getDraft()).toEqual({
      recipeId: null,
      name: '',
      yield: { mode: 'portions', text: '1' },
      items: [],
    });
  });

  it('aggiunge gli ingredienti in ordine, ognuno con la sua chiave', () => {
    addItem(OATS, grams(50));
    addItem(OATS, grams(30));
    const { items } = getDraft();
    expect(
      items.map((item) => [item.foodId, item.foodName, item.foodState, item.gramsRaw]),
    ).toEqual([
      ['avena', 'Avena', 'raw', 50],
      ['avena', 'Avena', 'raw', 30],
    ]);
    expect(items[0]?.key).not.toBe(items[1]?.key);
  });

  it("ricorda l'unità dell'ingrediente: un liquido resta in ml", () => {
    addItem(MILK, grams(200));
    addItem(OATS, grams(40));
    expect(getDraft().items.map((item) => [item.foodId, item.baseUnit])).toEqual([
      ['latte', 'ml'],
      ['avena', 'g'],
    ]);
  });

  it('cambia i grammi di un solo ingrediente e ne toglie uno', () => {
    addItem(OATS, grams(50));
    addItem(EGG, grams(200));
    const [first, second] = getDraft().items;
    setItemAmount(first?.key ?? '', grams(60));
    expect(getDraft().items.map((item) => item.gramsRaw)).toEqual([60, 200]);
    removeItem(second?.key ?? '');
    expect(getDraft().items.map((item) => item.foodId)).toEqual(['avena']);
  });

  it('tiene i pezzi di un ingrediente, e li toglie se si torna ai grammi', () => {
    const eggs = { quantity: 120, pieces: { count: 2, name: 'uovo' } };
    addItem(EGG, eggs);
    const [item] = getDraft().items;
    expect(item).toMatchObject({ gramsRaw: 120, pieces: eggs.pieces });
    setItemAmount(item?.key ?? '', grams(100));
    expect(getDraft().items[0]).toMatchObject({ gramsRaw: 100, pieces: null });
  });

  it('cambiando modo di resa il testo riparte: porzioni a 1, peso cotto vuoto', () => {
    setYieldText('3');
    setYieldMode('weight');
    expect(getDraft().yield).toEqual({ mode: 'weight', text: '' });
    setYieldText('400');
    setYieldMode('weight');
    expect(getDraft().yield.text).toBe('400');
    setYieldMode('portions');
    expect(getDraft().yield).toEqual({ mode: 'portions', text: '1' });
  });

  it('parte da una ricetta esistente e clearDraft la butta', () => {
    startDraft({ recipeId: 'r1', name: 'Pancake', items: [] });
    expect(getDraft()).toMatchObject({ recipeId: 'r1', name: 'Pancake' });
    clearDraft();
    expect(getDraft().recipeId).toBeNull();
    expect(getDraft().name).toBe('');
  });

  it('avvisa chi è iscritto a ogni cambiamento, finché non si disiscrive', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeDraft(listener);
    setName('Torta');
    addItem(OATS, grams(10));
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    setName('Altro');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('ogni modifica produce una bozza nuova, così React rilegge', () => {
    const before = getDraft();
    setName('Torta');
    expect(getDraft()).not.toBe(before);
    expect(before.name).toBe('');
  });
});

describe('readYield', () => {
  it('legge porzioni e peso cotto, anche con la virgola', () => {
    expect(readYield({ mode: 'portions', text: '2,5' })).toEqual({
      mode: 'portions',
      portions: 2.5,
    });
    expect(readYield({ mode: 'weight', text: '450' })).toEqual({
      mode: 'weight',
      cookedWeightG: 450,
    });
  });

  it('rifiuta vuoto, zero e testo non numerico', () => {
    for (const text of ['', '0', 'abc', '-1']) {
      expect(readYield({ mode: 'portions', text })).toBeNull();
    }
  });
});

describe('bozza da salvare', () => {
  it('una ricetta nuova è cambiata appena si scrive qualcosa', () => {
    expect(draftChanged()).toBe(false);
    setName('Pancake');
    expect(draftChanged()).toBe(true);
    setName('');
    expect(draftChanged()).toBe(false);
    addItem(OATS, grams(50));
    expect(draftChanged()).toBe(true);
  });

  it("una ricetta esistente si confronta con com'era all'apertura", () => {
    const item = {
      key: 'r1',
      foodId: 'avena',
      foodName: 'Avena',
      foodState: 'raw' as const,
      baseUnit: 'g' as const,
      gramsRaw: 40,
      pieces: null,
    };
    startDraft({ recipeId: 'r', name: 'Pancake', items: [item] });
    expect(draftChanged()).toBe(false);
    setItemAmount('r1', grams(60));
    expect(draftChanged()).toBe(true);
    setItemAmount('r1', grams(40));
    expect(draftChanged()).toBe(false);
    setYieldText('4');
    expect(draftChanged()).toBe(true);
    clearDraft();
    expect(draftChanged()).toBe(false);
  });
});
