import { describe, expect, it } from 'vitest';

import { foodColumn } from './appearance';
import {
  habitLabel,
  habitNameLabel,
  habitsTitle,
  habitualFoods,
  habitValues,
  type HistoryEntry,
  MAX_HABITS,
  pastDayFoods,
  pastDayLabel,
  pastDays,
  pastDayTitle,
  pastDayTotal,
} from './mealMenu';

const NONE: ReadonlySet<string> = new Set();
let serial = 0;

/** Una voce di 100 g, disponibile, registrata nell'ordine in cui il test la scrive. */
function entry(date: string, foodId: string, more: Partial<HistoryEntry> = {}): HistoryEntry {
  serial += 1;
  return {
    id: `${date}-${foodId}-${serial}`,
    date,
    foodId,
    foodName: foodId,
    foodState: 'raw',
    quantity: 100,
    pieces: null,
    unit: 'g',
    kcal: 50,
    available: true,
    ...more,
  };
}

describe('gli abituali di un pasto', () => {
  const ids = (history: HistoryEntry[], taken = NONE) =>
    habitualFoods(history, taken).map((food) => food.foodId);

  it('dal più frequente, a pari giorni dal più recente', () => {
    const history = [
      entry('2026-12-18', 'riso'),
      entry('2026-12-19', 'olio'),
      entry('2026-12-20', 'riso'),
      entry('2026-12-21', 'pollo'),
      entry('2026-12-22', 'banana'),
    ];
    expect(ids(history)).toEqual(['riso', 'banana', 'pollo', 'olio']);
  });

  it('nello stesso giorno viene prima l’ultimo registrato', () => {
    expect(ids([entry('2026-12-22', 'riso'), entry('2026-12-22', 'olio')])).toEqual([
      'olio',
      'riso',
    ]);
  });

  it('due porzioni nello stesso giorno contano un giorno', () => {
    const history = [
      entry('2026-12-20', 'riso'),
      entry('2026-12-21', 'riso'),
      entry('2026-12-22', 'pane'),
      entry('2026-12-22', 'pane'),
      entry('2026-12-22', 'pane'),
    ];
    expect(ids(history)).toEqual(['riso', 'pane']);
  });

  it('con l’ultima quantità in quel pasto', () => {
    const history = [
      entry('2026-12-21', 'riso', { quantity: 80 }),
      entry('2026-12-22', 'riso', { quantity: 90 }),
    ];
    expect(habitualFoods(history, NONE)[0]?.quantity).toBe(90);
  });

  it('mai quelli già nel pasto o previsti, né quelli non disponibili', () => {
    const history = [
      entry('2026-12-22', 'riso'),
      entry('2026-12-22', 'pollo'),
      entry('2026-12-22', 'torta', { available: false }),
    ];
    expect(ids(history, new Set(['riso']))).toEqual(['pollo']);
  });

  it('al massimo quattro, contati dopo le esclusioni', () => {
    const history = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => entry('2026-12-22', id));
    expect(ids(history)).toHaveLength(MAX_HABITS);
    expect(ids(history, new Set(['f', 'e']))).toEqual(['d', 'c', 'b', 'a']);
  });
});

describe('i giorni da cui ripetere un pasto', () => {
  const DAY = '2026-12-23';
  const days = (
    history: HistoryEntry[],
    types: Record<string, string> = {},
    type?: string,
    taken = NONE,
  ) => pastDays(history, { date: DAY, taken, types, type }).map((day) => day.date);

  it('ieri, l’ultimo giorno dello stesso tipo, poi il più recente', () => {
    const history = ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map(
      (date) => entry(date, 'riso'),
    );
    const types = {
      '2026-12-18': 'on',
      '2026-12-19': 'on',
      '2026-12-20': 'off',
      '2026-12-21': 'off',
      '2026-12-22': 'off',
    };
    expect(days(history, types, 'on')).toEqual(['2026-12-22', '2026-12-19', '2026-12-21']);
    // Ieri è già dello stesso tipo: si va avanti con i più recenti.
    expect(days(history, types, 'off')).toEqual(['2026-12-22', '2026-12-21', '2026-12-20']);
  });

  it('senza ieri parte dal giorno dello stesso tipo', () => {
    const history = ['2026-12-19', '2026-12-21'].map((date) => entry(date, 'riso'));
    expect(days(history, { '2026-12-19': 'on', '2026-12-21': 'off' }, 'on')).toEqual([
      '2026-12-19',
      '2026-12-21',
    ]);
  });

  it('elenca solo gli alimenti che mancano, e salta un giorno già tutto nel pasto', () => {
    const history = [
      entry('2026-12-21', 'riso'),
      entry('2026-12-22', 'riso'),
      entry('2026-12-22', 'pollo'),
    ];
    const [first, ...others] = pastDays(history, {
      date: DAY,
      taken: new Set(['riso']),
      types: {},
      type: undefined,
    });
    expect(first?.entries.map((item) => item.foodId)).toEqual(['pollo']);
    expect(others).toEqual([]);
  });

  it('un alimento non più disponibile si copia lo stesso, con i valori di allora', () => {
    expect(days([entry('2026-12-22', 'torta', { available: false })])).toEqual(['2026-12-22']);
  });
});

describe('i testi del menù', () => {
  const rice = entry('2026-12-22', 'riso', { foodName: 'Riso basmati', quantity: 80, kcal: 280.8 });
  const eggs = entry('2026-12-22', 'uova', {
    foodName: 'Uova',
    quantity: 120,
    pieces: { count: 2, name: 'uovo' },
    kcal: 168,
  });

  it('il titolo dice il pasto', () => {
    expect(habitsTitle('Pranzo')).toBe('Abituali a pranzo');
  });

  it('sotto il nome kcal e macro scelto; a pezzi prima i grammi', () => {
    const column = foodColumn('protein');
    expect(habitValues(rice, 'g', { kcal: 280.8, macro: 6 }, column)).toBe('281 kcal, 6,0 prot.');
    expect(habitValues(eggs, 'g', { kcal: 58, macro: 13.1 }, column)).toBe(
      '120 g, 58 kcal, 13,1 prot.',
    );
    expect(habitValues(rice, 'g', { kcal: null, macro: null }, column)).toBe('– kcal, – prot.');
  });

  it('al lettore dello schermo pasto e unità per esteso', () => {
    const food = { name: 'Albume d’uovo', state: 'raw', unit: 'g' } as const;
    const amount = { quantity: 200, pieces: null };
    expect(habitLabel(food, amount, 96, 'Pranzo')).toBe(
      'Aggiungi 200 grammi di albume d’uovo a Pranzo, 96 kcal',
    );
    expect(habitNameLabel(food)).toBe('Albume d’uovo, scegli la quantità');
    expect(habitNameLabel({ ...food, state: 'cooked' })).toBe(
      'Albume d’uovo, cotto, scegli la quantità',
    );
  });

  it('una sigla resta maiuscola in mezzo alla frase', () => {
    expect(
      habitLabel({ name: 'BCAA', state: 'raw', unit: 'g' }, { quantity: 5, pieces: null }, 20, 'Cena'),
    ).toBe('Aggiungi 5 grammi di BCAA a Cena, 20 kcal');
  });

  it('il giorno: ieri, oggi, o la data con il tipo di giornata', () => {
    const total = { amount: 620, incomplete: false };
    expect(pastDayTitle('2026-12-22', '2026-12-23', total)).toBe('Ieri · 620 kcal');
    expect(pastDayTitle('2026-12-23', '2026-12-23', total)).toBe('Oggi · 620 kcal');
    expect(pastDayTitle('2026-12-21', '2026-12-23', total)).toBe('Lunedì 21 dicembre · 620 kcal');
    expect(pastDayTitle('2026-12-21', '2026-12-23', total, 'Riposo')).toBe(
      'Lunedì 21 dicembre, Riposo · 620 kcal',
    );
    expect(pastDayTitle('2025-12-30', '2026-01-05', total)).toBe(
      'Martedì 30 dicembre 2025 · 620 kcal',
    );
  });

  it('le kcal del giorno sono parziali se manca un valore', () => {
    expect(pastDayTotal([rice, eggs])).toEqual({ amount: 448.8, incomplete: false });
    const partial = pastDayTotal([rice, { ...eggs, kcal: null }]);
    expect(pastDayTitle('2026-12-22', '2026-12-23', partial)).toBe('Ieri · ≥ 281 kcal');
  });

  it('gli alimenti del giorno con le quantità, senza accorciare', () => {
    expect(pastDayFoods([rice, eggs])).toBe('Riso basmati 80 g, Uova 2 uova');
    expect(pastDayFoods([{ ...rice, foodState: 'cooked' }])).toBe('Riso basmati cotto 80 g');
  });

  it('il giorno si legge come una frase', () => {
    const read = (date: string, entries: HistoryEntry[]) =>
      pastDayLabel('Pranzo', date, '2026-12-23', entries);
    expect(read('2026-12-22', [rice, eggs])).toBe(
      'Aggiungi a Pranzo gli alimenti di ieri: riso basmati 80 grammi, uova 2 uova, 120 grammi. 449 kcal',
    );
    expect(read('2026-12-21', [rice])).toBe(
      'Aggiungi a Pranzo l’alimento di lunedì 21 dicembre: riso basmati 80 grammi. 281 kcal',
    );
  });
});
