import { describe, expect, it } from 'vitest';

import { copiedInto, planCopies, steppedText, stepSpoken, stepText } from './entryMenu';

const grams = (quantity: number) => ({ quantity, pieces: null });
const eggs = (count: number) => ({ quantity: count * 60, pieces: { count, name: 'uovo' } });

describe('i pulsanti della quantità nel menù della voce', () => {
  it('mostrano la quantità di arrivo: i grammi o i pezzi, senza unità', () => {
    expect(stepText(grams(190))).toBe('190');
    expect(stepText(eggs(1.5))).toBe('1,5');
  });

  it('il lettore dello schermo dice la quantità di arrivo con l’unità', () => {
    expect(stepSpoken(grams(210), 'g')).toBe('Porta a 210 grammi');
    expect(stepSpoken(grams(250), 'ml')).toBe('Porta a 250 millilitri');
    expect(stepSpoken(eggs(3), 'g')).toBe('Porta a 3 uova, 180 grammi');
  });

  it('dopo il tocco si annuncia la voce con la quantità nuova', () => {
    expect(steppedText({ name: 'Albume d’uovo', state: 'raw' }, grams(210), 'g')).toBe(
      'Albume d’uovo, 210 grammi',
    );
    expect(steppedText({ name: 'Riso', state: 'cooked' }, grams(80), 'g')).toBe(
      'Riso, cotto, 80 grammi',
    );
  });
});

describe('i pasti in cui la voce è già stata copiata', () => {
  const entries = [{ id: 'copia' }];
  const copy = (id: string | null, slotId = 'cena', entryId = 'voce') => ({ entryId, slotId, id });

  it('la spunta c’è mentre si scrive e finché la copia è nella giornata', () => {
    expect(copiedInto([copy(null)], 'voce', entries)).toEqual(new Set(['cena']));
    expect(copiedInto([copy('copia')], 'voce', entries)).toEqual(new Set(['cena']));
  });

  it('annullata la copia, il pasto si può scegliere di nuovo', () => {
    expect(copiedInto([copy('copia')], 'voce', [])).toEqual(new Set());
  });

  it('valgono solo le copie della voce aperta', () => {
    expect(copiedInto([copy('copia', 'cena', 'altra')], 'voce', entries)).toEqual(new Set());
  });
});

describe('dove un alimento c’è già nel piano', () => {
  const spot = (dayTypeId: string, mealSlotId: string, foodId = 'albume') => ({
    foodId,
    dayTypeId,
    mealSlotId,
  });
  const item = spot('allenamento', 'pranzo');

  it('segna i pasti dello stesso tipo e i tipi che lo hanno nello stesso pasto', () => {
    const { meals, types } = planCopies(item, [
      item,
      spot('allenamento', 'cena'),
      spot('riposo', 'pranzo'),
    ]);
    expect(meals).toEqual(new Set(['pranzo', 'cena']));
    expect(types).toEqual(new Set(['allenamento', 'riposo']));
  });

  it('non conta un altro alimento, né un altro pasto di un altro tipo', () => {
    const { meals, types } = planCopies(item, [
      spot('allenamento', 'cena', 'riso'),
      spot('riposo', 'pranzo', 'riso'),
      spot('riposo', 'cena'),
    ]);
    expect(meals).toEqual(new Set());
    expect(types).toEqual(new Set());
  });
});
