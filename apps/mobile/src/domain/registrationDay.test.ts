import { describe, expect, it } from 'vitest';

import { registrationDayLabel, registrationNow, searchDay } from './registrationDay';

const TODAY = '2026-12-23';

describe('searchDay: il giorno per ricerca e scanner', () => {
  it('dalla tab Oggi passa il giorno in vista', () => {
    expect(searchDay('index', { date: '2026-12-22', today: TODAY }, TODAY)).toBe('2026-12-22');
    expect(searchDay('index', { date: TODAY, today: TODAY }, TODAY)).toBe(TODAY);
  });

  it('dalle altre tab, o prima che Oggi si apra, non passa niente: vale oggi', () => {
    expect(searchDay('piano', { date: '2026-12-22', today: TODAY }, TODAY)).toBeUndefined();
    expect(searchDay(undefined, { date: '2026-12-22', today: TODAY }, TODAY)).toBeUndefined();
    expect(searchDay('index', null, TODAY)).toBeUndefined();
  });

  it('dopo mezzanotte chi guardava oggi passa al giorno nuovo, un altro giorno resta', () => {
    const now = '2026-12-24';
    expect(searchDay('index', { date: TODAY, today: TODAY }, now)).toBe(now);
    expect(searchDay('index', { date: '2026-12-20', today: TODAY }, now)).toBe('2026-12-20');
  });
});

describe('registrationNow: il giorno del menù di un alimento', () => {
  const evening = new Date(2026, 11, 23, 23, 50);
  const morning = new Date(2026, 11, 24, 7, 30);

  it('senza un giorno scelto segue oggi, anche passata la mezzanotte', () => {
    expect(registrationNow(undefined, evening)).toEqual({ date: '2026-12-23', label: null });
    expect(registrationNow(undefined, morning)).toEqual({ date: '2026-12-24', label: null });
  });

  it('un giorno scelto resta quello, e dopo mezzanotte si dice che è ieri', () => {
    expect(registrationNow(TODAY, evening)).toEqual({ date: TODAY, label: null });
    expect(registrationNow(TODAY, morning)).toEqual({ date: TODAY, label: 'ieri' });
  });
});

describe('registrationDayLabel: il giorno sulla scheda alimento', () => {
  it('oggi non si scrive', () => {
    expect(registrationDayLabel(TODAY, TODAY)).toBeNull();
  });

  it('ieri e domani per nome, gli altri giorni con la data', () => {
    expect(registrationDayLabel('2026-12-22', TODAY)).toBe('Registrazione per ieri');
    expect(registrationDayLabel('2026-12-24', TODAY)).toBe('Registrazione per domani');
    expect(registrationDayLabel('2026-11-19', TODAY)).toBe('Registrazione per giovedì 19 novembre');
  });

  it('con l’anno solo se è un altro', () => {
    expect(registrationDayLabel('2025-12-31', '2026-01-02')).toBe(
      'Registrazione per mercoledì 31 dicembre 2025',
    );
    expect(registrationDayLabel('2025-12-31', '2026-01-01')).toBe('Registrazione per ieri');
  });
});
