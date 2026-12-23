import { describe, expect, it } from 'vitest';

import {
  BALANCE_TOLERANCE_KCAL,
  DEFAULT_DAY_TYPES,
  formatTargetInput,
  goalFigures,
  macroBalance,
  macroBalanceText,
  parseTargetInput,
  remaining,
  remainingText,
  roundedLeft,
  targetFor,
} from './targets';

describe('DEFAULT_DAY_TYPES', () => {
  it('è uno solo, che vale per tutti i giorni: gli altri si aggiungono nel Piano', () => {
    expect(DEFAULT_DAY_TYPES).toEqual(['Ogni giorno']);
  });
});

describe('targetFor', () => {
  const history = [
    { validFrom: '2026-11-01', kcal: 2600 },
    { validFrom: '2026-11-15', kcal: 2800 },
    { validFrom: '2026-12-01', kcal: 3000 },
  ];

  it('vale il target più recente già in vigore quel giorno (RF-53)', () => {
    expect(targetFor(history, '2026-11-14')?.kcal).toBe(2600);
    expect(targetFor(history, '2026-11-15')?.kcal).toBe(2800);
    expect(targetFor(history, '2026-11-30')?.kcal).toBe(2800);
    expect(targetFor(history, '2027-01-01')?.kcal).toBe(3000);
  });

  it('prima del primo target non ce n è nessuno', () => {
    expect(targetFor(history, '2026-10-31')).toBeUndefined();
    expect(targetFor([], '2026-11-21')).toBeUndefined();
  });

  it("non dipende dall'ordine della lista", () => {
    expect(targetFor([...history].reverse(), '2026-11-20')?.kcal).toBe(2800);
  });
});

describe('parseTargetInput', () => {
  it('legge interi e decimali con la virgola', () => {
    expect(parseTargetInput('2800')).toBe(2800);
    expect(parseTargetInput(' 240 ')).toBe(240);
    expect(parseTargetInput('82,5')).toBe(82.5);
    expect(parseTargetInput('82.5')).toBe(82.5);
  });

  it('un campo vuoto è un target non impostato, non zero', () => {
    expect(parseTargetInput('')).toBeNull();
    expect(parseTargetInput('   ')).toBeNull();
  });

  it('arrotonda a un decimale, come il campo lo mostra', () => {
    // Altrimenti 82,25 tornerebbe come "82,3" e Salva si accenderebbe senza modifiche.
    expect(parseTargetInput('82,25')).toBe(82.3);
    expect(parseTargetInput('82,24')).toBe(82.2);
  });

  it('rifiuta testo, negativi e numeri assurdi', () => {
    expect(parseTargetInput('tanti')).toBeUndefined();
    expect(parseTargetInput('-5')).toBeUndefined();
    expect(parseTargetInput('100000')).toBeUndefined();
  });

  it('formatTargetInput è il contrario, per riempire il campo', () => {
    expect(formatTargetInput(82.5)).toBe('82,5');
    expect(formatTargetInput(2800)).toBe('2800');
    expect(formatTargetInput(null)).toBe('');
  });
});

describe('remaining', () => {
  it('è quanto manca al target, negativo se lo si supera', () => {
    expect(remaining(2800, 1450)).toBe(1350);
    expect(remaining(240, 260)).toBe(-20);
  });

  it('senza target non si calcola', () => {
    expect(remaining(null, 1450)).toBeNull();
  });

  it('remainingText lo dice in parole', () => {
    expect(remainingText(1350.4, 'kcal')).toBe('rimaste 1350');
    expect(remainingText(-20, 'kcal')).toBe('20 in più');
    expect(remainingText(12.25, 'macro')).toBe('rimaste 12,3');
    expect(remainingText(null, 'kcal')).toBeNull();
  });
});

describe('roundedLeft', () => {
  it('a mezzo grammo esatto non dipende da come si è sommato', () => {
    // La stessa giornata: 150 g sommati dal database e da Oggi, in ordine diverso.
    for (const logged of [150, 150.00000000000003, 149.99999999999997]) {
      expect(roundedLeft(150.5, logged)).toBe(1);
    }
    expect(roundedLeft(150.5, 150.1)).toBe(0);
  });
});

describe('macroBalance', () => {
  const target = { kcal: 2790, protein_g: 160, carbs_g: 376, fat_g: 72 };

  it('dice che i macro tornano con le calorie', () => {
    const balance = macroBalance(target)!;
    expect(balance).toEqual({ kcal: 2792, difference: 2, ok: true });
    expect(macroBalanceText(balance)).toBe('Calorie dai macronutrienti: 2792 kcal, coerenti con il target.');
  });

  it('dice di quanto si scostano, in più o in meno, senza giudicare', () => {
    const more = macroBalance({ kcal: 2800, protein_g: 240, carbs_g: 400, fat_g: 70 })!;
    expect(more).toEqual({ kcal: 3190, difference: 390, ok: false });
    expect(macroBalanceText(more)).toBe('Calorie dai macronutrienti: 3190 kcal, 390 in più rispetto al target.');
    const less = macroBalance({ ...target, kcal: 3000 })!;
    expect(macroBalanceText(less)).toBe('Calorie dai macronutrienti: 2792 kcal, 208 in meno rispetto al target.');
  });

  it('tollera gli arrotondamenti di chi scrive a mano: macro ai 5 g, calorie ai 50', () => {
    expect(BALANCE_TOLERANCE_KCAL).toBe(67.5);
    expect(macroBalance({ ...target, kcal: 2792 - 67 })?.ok).toBe(true);
    expect(macroBalance({ ...target, kcal: 2792 + 67 })?.ok).toBe(true);
    expect(macroBalance({ ...target, kcal: 2792 - 68 })?.ok).toBe(false);
    expect(macroBalance({ ...target, kcal: 2792 + 68 })?.ok).toBe(false);
  });

  it('serve un target completo per confrontare', () => {
    for (const field of ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const) {
      expect(macroBalance({ ...target, [field]: null })).toBeNull();
    }
  });
});

describe('goalFigures', () => {
  it('mette in evidenza il registrato e scrive il target accanto', () => {
    expect(goalFigures('49', '240')).toEqual({ value: '49', rest: ' / 240' });
    expect(goalFigures('1478', '4800', 'kcal')).toEqual({ value: '1478', rest: ' / 4800 kcal' });
  });

  it('senza target scrive il trattino, non zero', () => {
    expect(goalFigures('≥ 49', null)).toEqual({ value: '≥ 49', rest: ' / –' });
  });

  it("senza target può lasciare solo l'unità", () => {
    expect(goalFigures('1,25', null, 'l', 'omit')).toEqual({ value: '1,25', rest: ' l' });
    expect(goalFigures('96', null, '', 'omit')).toEqual({ value: '96', rest: '' });
  });
});
