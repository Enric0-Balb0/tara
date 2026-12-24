import { describe, expect, it } from 'vitest';

import {
  addMonths,
  type CalendarDay,
  calendarDayLabel,
  calendarMark,
  calendarSummary,
  monthLabel,
  monthOf,
  monthRange,
  monthWeeks,
} from './calendar';

const day = (change: Partial<CalendarDay> = {}): CalendarDay => ({
  date: '2026-12-19',
  kcal: { amount: 1590, incomplete: false },
  meals: 4,
  targetKcal: 2790,
  ...change,
});

describe('mesi', () => {
  it('dalla data al mese, avanti e indietro anche a cavallo dell anno', () => {
    expect(monthOf('2026-12-19')).toBe('2026-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-03', -15)).toBe('2024-12');
    expect(addMonths('2026-05', 0)).toBe('2026-05');
  });

  it('si scrivono in italiano con l anno', () => {
    expect(monthLabel('2026-12')).toBe('Dicembre 2026');
    expect(monthLabel('2027-01')).toBe('Gennaio 2027');
  });

  it('hanno i loro giorni, febbraio bisestile compreso', () => {
    expect(monthRange('2026-12')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
    expect(monthRange('2026-04').last).toBe('2026-04-30');
    expect(monthRange('2026-02').last).toBe('2026-02-28');
    expect(monthRange('2028-02').last).toBe('2028-02-29');
    // I secoli sono bisestili solo se divisibili per 400.
    expect(monthRange('2100-02').last).toBe('2100-02-28');
    expect(monthRange('2000-02').last).toBe('2000-02-29');
  });
});

describe('monthWeeks', () => {
  it('parte da lunedì e lascia vuoti i giorni degli altri mesi', () => {
    const weeks = monthWeeks('2026-12');
    // Il 1° dicembre 2026 è un martedì, il 31 un giovedì.
    expect(weeks[0]).toEqual([
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(weeks[4]).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      null,
      null,
      null,
    ]);
  });

  it('ha sempre sei settimane: la griglia non cambia altezza tra un mese e l altro', () => {
    const empty = Array.from({ length: 7 }, () => null);
    // Febbraio 2027 comincia di lunedì e ha 28 giorni: quattro settimane piene e due vuote.
    const february = monthWeeks('2027-02');
    expect(february.slice(0, 4).flat()).not.toContain(null);
    expect(february.slice(4)).toEqual([empty, empty]);
    // Dicembre 2026 ne occupa cinque, agosto 2026 comincia di sabato e ne occupa sei.
    expect(monthWeeks('2026-12')[5]).toEqual(empty);
    expect(monthWeeks('2026-08')[5]?.[0]).toBe('2026-08-31');
    for (let month = '2026-01'; month < '2030-01'; month = addMonths(month, 1)) {
      const weeks = monthWeeks(month);
      expect(weeks).toHaveLength(6);
      expect(weeks.every((week) => week.length === 7)).toBe(true);
    }
    // Novembre 2026 comincia di domenica: il primo giorno è l'ultimo della riga.
    expect(monthWeeks('2026-11')[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
  });

  it('ha ogni giorno una volta sola, anche nei mesi del cambio dell ora', () => {
    for (const month of ['2026-03', '2026-10', '2028-02']) {
      const days = monthWeeks(month)
        .flat()
        .filter((date) => date !== null);
      expect(new Set(days).size).toBe(days.length);
      expect(days[0]).toBe(monthRange(month).first);
      expect(days.at(-1)).toBe(monthRange(month).last);
      expect(days).toHaveLength(Number(monthRange(month).last.slice(8)));
    }
  });
});

describe('calendarMark', () => {
  it('la barretta dice quanto del target è registrato, al massimo piena', () => {
    const mark = calendarMark(day());
    expect(mark.kind).toBe('bar');
    expect(mark.kind === 'bar' && mark.fraction).toBeCloseTo(0.57, 2);
    const over = day({ kcal: { amount: 3500, incomplete: false } });
    expect(calendarMark(over)).toEqual({ kind: 'bar', fraction: 1 });
  });

  it('con voci e senza target un punto, senza voci niente', () => {
    expect(calendarMark(day({ targetKcal: null }))).toEqual({ kind: 'dot' });
    expect(calendarMark(day({ targetKcal: 0 }))).toEqual({ kind: 'dot' });
    expect(calendarMark(day({ meals: 0 }))).toEqual({ kind: 'none' });
    expect(calendarMark(undefined)).toEqual({ kind: 'none' });
  });
});

describe('calendarDayLabel', () => {
  const TODAY = '2026-12-20';
  const empty = { meals: 0, kcal: { amount: 0, incomplete: false } };

  it('legge il giorno e quanto è registrato, anche oltre il target', () => {
    expect(calendarDayLabel('2026-12-19', day(), TODAY)).toBe(
      'sabato 19 dicembre, 57% del target di calorie',
    );
    const over = day({ kcal: { amount: 2820, incomplete: false } });
    expect(calendarDayLabel('2026-12-19', over, TODAY)).toMatch(/, 101% del target di calorie$/);
    const unknown = day({ kcal: { amount: 1590, incomplete: true } });
    expect(calendarDayLabel('2026-12-19', unknown, TODAY)).toMatch(/, almeno 57% del target di calorie$/);
  });

  it('dice oggi, il giorno senza target e quello vuoto', () => {
    const now = day({ date: TODAY, targetKcal: null });
    expect(calendarDayLabel(TODAY, now, TODAY)).toBe(
      'domenica 20 dicembre, oggi, registrazioni presenti, nessun target',
    );
    expect(calendarDayLabel('2026-12-19', day(empty), TODAY)).toBe(
      'sabato 19 dicembre, nessuna registrazione',
    );
  });

  it('di un giorno futuro vuoto, o non ancora letto, dice solo la data', () => {
    expect(calendarDayLabel('2026-12-21', day(empty), TODAY)).toBe('lunedì 21 dicembre');
    expect(calendarDayLabel('2026-12-19', undefined, TODAY)).toBe('sabato 19 dicembre');
  });
});

describe('calendarSummary', () => {
  it('scrive il registrato contro il target e i pasti con voci', () => {
    expect(calendarSummary(day())).toEqual({
      value: '1590',
      rest: ' / 2790 kcal',
      meals: '4 pasti',
      spoken: 'sabato 19 dicembre: 1590 kcal di 2790, 4 pasti',
    });
    expect(calendarSummary(day({ meals: 1 })).meals).toBe('1 pasto');
  });

  it('senza target solo le calorie, e un giorno vuoto lo dice', () => {
    const summary = calendarSummary(
      day({ targetKcal: null, meals: 0, kcal: { amount: 0, incomplete: false } }),
    );
    expect(summary).toMatchObject({
      value: '0',
      rest: ' kcal',
      meals: 'nessuna registrazione',
      spoken: 'sabato 19 dicembre: 0 kcal, nessuna registrazione',
    });
  });

  it('un totale a cui mancano valori è un minimo', () => {
    expect(calendarSummary(day({ kcal: { amount: 900, incomplete: true } })).value).toBe('≥ 900');
  });
});
