import { describe, expect, it } from 'vitest';

import type { Total } from './diary';
import { kcalGoal, macroGoal, waterGoal } from './goalDisplay';

const total = (amount: number, incomplete = false): Total => ({ amount, incomplete });

describe('macro in Oggi (RF-162)', () => {
  it('registrato: il valore contro il target, come sempre', () => {
    expect(macroGoal('logged', total(49.04), 240)).toEqual({
      value: '49,0',
      rest: ' / 240',
      spoken: '49 di 240 grammi',
    });
    expect(macroGoal('logged', total(49, true), 240).value).toBe('≥ 49,0');
  });

  it('rimanente: quanto manca al target', () => {
    expect(macroGoal('remaining', total(49.2), 240)).toEqual({
      value: '191',
      rest: ' g rimasti',
      spoken: '191 grammi rimasti di 240',
    });
  });

  it('rimanente: uno solo al singolare, e a posto è zero', () => {
    expect(macroGoal('remaining', total(239), 240)).toEqual({
      value: '1',
      rest: ' g rimasto',
      spoken: '1 grammo rimasto di 240',
    });
    // Mezzo grammo in più non è uno sforamento: conta il numero che si vede.
    expect(macroGoal('remaining', total(240.3), 240)).toMatchObject({
      value: '0',
      rest: ' g rimasti',
    });
  });

  it('rimanente: oltre il target dice di quanto, senza rimproveri', () => {
    expect(macroGoal('remaining', total(252), 240)).toEqual({
      value: '+12',
      rest: ' g',
      spoken: '12 grammi oltre il target di 240',
    });
  });

  // Il registrato è un minimo: quello che resta è al massimo quello, e il superamento almeno.
  it('rimanente: con voci senza il valore è un limite, non un numero certo', () => {
    expect(macroGoal('remaining', total(49, true), 240)).toEqual({
      value: '≤ 191',
      rest: ' g rimasti',
      spoken: 'al massimo 191 grammi rimasti di 240',
    });
    expect(macroGoal('remaining', total(252, true), 240)).toMatchObject({
      value: '≥ +12',
      spoken: 'almeno 12 grammi oltre il target di 240',
    });
  });

  it('senza target si mostra il registrato in ogni modo', () => {
    for (const display of ['logged', 'remaining'] as const) {
      expect(macroGoal(display, total(49), null)).toEqual({
        value: '49,0',
        rest: ' / –',
        spoken: '49 di – grammi',
      });
    }
  });
});

describe('kcal in Oggi', () => {
  it('registrato: accanto quanto manca, in rosso solo se superato', () => {
    expect(kcalGoal('logged', total(1478), 4800, 800)).toEqual({
      value: '1478',
      rest: ' / 4800 kcal',
      note: 'rimaste 3322 · previste 800',
      over: false,
      spoken: '1478 kcal di 4800, rimaste 3322 · previste 800',
    });
    expect(kcalGoal('logged', total(4820), 4800, 0)).toMatchObject({
      note: '20 in più',
      over: true,
    });
  });

  it('rimanente: quanto manca in evidenza, il registrato accanto', () => {
    expect(kcalGoal('remaining', total(1478), 4800, 800)).toEqual({
      value: '3322',
      rest: ' kcal rimaste',
      note: 'registrate 1478 · previste 800',
      over: false,
      spoken: '3322 kcal rimaste di 4800, registrate 1478 · previste 800',
    });
  });

  it('rimanente: oltre il target niente rosso', () => {
    expect(kcalGoal('remaining', total(4820), 4800, 0)).toEqual({
      value: '+20',
      rest: ' kcal',
      note: 'registrate 4820',
      over: false,
      spoken: '20 kcal oltre il target di 4800, registrate 4820',
    });
  });

  it('rimanente: singolare e valori incompleti', () => {
    expect(kcalGoal('remaining', total(4799), 4800, 0).rest).toBe(' kcal rimasta');
    expect(kcalGoal('remaining', total(1478, true), 4800, 0)).toMatchObject({
      value: '≤ 3322',
      note: 'registrate ≥ 1478',
    });
  });

  it('senza target di kcal si mostrano da sole', () => {
    for (const display of ['logged', 'remaining'] as const) {
      expect(kcalGoal(display, total(1478), null, 0)).toEqual({
        value: '1478',
        rest: ' kcal',
        note: null,
        over: false,
        spoken: '1478 kcal',
      });
    }
  });
});

describe('acqua in Oggi', () => {
  it('registrato', () => {
    expect(waterGoal('logged', 1250, 3000)).toEqual({
      value: '1,25',
      rest: ' / 3 l',
      spoken: '1,25 di 3 litri',
    });
  });

  it('rimanente', () => {
    expect(waterGoal('remaining', 1250, 3000)).toEqual({
      value: '1,75',
      rest: ' l rimasti',
      spoken: '1,75 litri rimasti di 3',
    });
    expect(waterGoal('remaining', 3000, 3000).value).toBe('0,0');
    expect(waterGoal('remaining', 3250, 3000)).toEqual({
      value: '+0,25',
      rest: ' l',
      spoken: '0,25 litri oltre il target di 3',
    });
  });

  it('i due modi dicono insieme che il target è raggiunto', () => {
    for (let ml = 1970; ml < 2005; ml += 1) {
      const full = waterGoal('logged', ml, 2000).value === '2,0';
      expect(waterGoal('remaining', ml, 2000).value === '0,0', `${ml} ml`).toBe(full);
    }
  });

  it('senza target si mostra il bevuto', () => {
    expect(waterGoal('remaining', 500, null)).toEqual({
      value: '0,5',
      rest: ' l',
      spoken: '0,5 litri',
    });
  });
});
