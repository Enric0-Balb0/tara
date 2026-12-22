import { describe, expect, it } from 'vitest';

import { parseMealTime, placeByTime } from './mealTime';

describe('parseMealTime', () => {
  it.each([
    ['22', '22:00'],
    ['9', '09:00'],
    ['0', '00:00'],
    ['22:', '22:00'],
    ['7:30', '07:30'],
    ['7.30', '07:30'],
    ['07,30', '07:30'],
    ['2230', '22:30'],
    ['730', '07:30'],
    [' 13 : 05 ', '13:05'],
  ])('legge "%s" come %s', (text, time) => expect(parseMealTime(text)).toBe(time));

  it('senza testo non c’è orario', () => expect(parseMealTime('  ')).toBeNull());

  it.each(['24', '12:60', '2560', 'otto', '7:3', '1:2:3', '12345', '-1', '99'])(
    'rifiuta "%s"',
    (text) => expect(parseMealTime(text)).toBeUndefined(),
  );
});

const slot = (id: string, expectedTime: string | null = null) => ({ id, expectedTime });
const order = (slots: { id: string }[]) => slots.map(({ id }) => id).join(' ');

describe('placeByTime', () => {
  const day = [slot('colazione', '08:00'), slot('pranzo', '13:00'), slot('cena', '20:00')];

  it('mette il pasto prima del primo che viene più tardi', () => {
    expect(order(placeByTime([...day, slot('merenda', '16:30')], 'merenda'))).toBe(
      'colazione pranzo merenda cena',
    );
    expect(order(placeByTime([...day, slot('alba', '06:00')], 'alba'))).toBe(
      'alba colazione pranzo cena',
    );
  });

  it('dopo l’ultimo con un orario, anche se in coda ci sono pasti senza', () => {
    const slots = [...day, slot('extra'), slot('notte', '22:00')];
    expect(order(placeByTime(slots, 'notte'))).toBe('colazione pranzo cena extra notte');
    expect(order(placeByTime([slot('notte', '22:00'), ...day, slot('extra')], 'notte'))).toBe(
      'colazione pranzo cena notte extra',
    );
  });

  it('non sposta un pasto senza orario, già in ordine o che non c’è', () => {
    for (const id of ['extra', 'pranzo', 'manca']) {
      expect(order(placeByTime([slot('extra'), ...day], id))).toBe('extra colazione pranzo cena');
    }
    expect(order(placeByTime([slot('a'), slot('b', '09:00')], 'b'))).toBe('a b');
  });

  it('due pasti alla stessa ora restano nell’ordine in cui sono', () => {
    expect(order(placeByTime([...day, slot('snack', '13:00')], 'snack'))).toBe(
      'colazione pranzo snack cena',
    );
  });
});
