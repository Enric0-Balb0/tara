import { describe, expect, it } from 'vitest';

import { addDays, dayLabel } from './diary';
import {
  changeWeek,
  deleteDayTypeText,
  mapWeekTypes,
  NO_WEEK,
  parseWeekPlan,
  resolveWeek,
  todayKeptText,
  weekDaysOn,
  WEEKDAYS,
  weekdayOf,
  type WeekDays,
  weekTypes,
} from './weekPlan';

const all = (id: string): WeekDays => Array.from({ length: 7 }, () => id);
const ON_OFF: WeekDays = ['on', 'off', 'on', 'off', 'on', 'off', 'off'];

describe('weekdayOf', () => {
  it('conta da lunedì, e coincide con il nome del giorno anche ai cambi d’ora e d’anno', () => {
    expect(weekdayOf('2026-12-21')).toBe(0);
    expect(weekdayOf('2026-12-27')).toBe(6);
    for (const start of ['2026-03-23', '2026-10-19', '2026-12-28', '2028-02-26']) {
      for (let index = 0; index < 14; index++) {
        const date = addDays(start, index);
        expect(dayLabel(date).split(' ')[0], date).toBe(WEEKDAYS[weekdayOf(date)]!.toLowerCase());
      }
    }
  });
});

describe('parseWeekPlan', () => {
  it('rilegge ciò che si salva, con le versioni in ordine di data', () => {
    const plan = {
      versions: [
        { from: '2026-12-01', days: ON_OFF },
        { from: '2026-12-10', days: null },
      ],
      last: ON_OFF,
    };
    expect(parseWeekPlan(JSON.stringify(plan))).toEqual(plan);
    const shuffled = { ...plan, versions: [...plan.versions].reverse() };
    expect(parseWeekPlan(JSON.stringify(shuffled))).toEqual(plan);
    const twice = { ...plan, versions: [{ from: '2026-12-10', days: ON_OFF }, ...plan.versions] };
    expect(parseWeekPlan(JSON.stringify(twice))).toEqual(plan);
  });

  it.each([
    ['manca', null],
    ['non è JSON', '{oops'],
    ['non è un oggetto', '"on"'],
    ['è null', 'null'],
    ['senza versioni', '{}'],
    ['versioni non in elenco', '{"versions":{"from":"2026-12-01"}}'],
    ['una versione che non è un oggetto', '{"versions":["2026-12-01"]}'],
    ['una versione null', '{"versions":[null]}'],
    ['senza data', '{"versions":[{"days":["on"]}]}'],
    ['data rovinata', '{"versions":[{"from":"1/12/2026","days":["on"]}]}'],
    ['giorni non in elenco', '{"versions":[{"from":"2026-12-01","days":"on"}]}'],
  ])('illeggibile vale spenta: %s', (_what, value) => {
    expect(parseWeekPlan(value)).toEqual(NO_WEEK);
  });

  it('conserva i campi di una versione futura dell’app, anche cambiando giorni e id', () => {
    const stored = {
      v: 2,
      cycle: { n: 4 },
      versions: [
        { from: '2026-12-01', days: ON_OFF, note: 'x' },
        { from: '2026-12-10', days: all('off'), cycle: 3 },
      ],
    };
    const plan = parseWeekPlan(JSON.stringify(stored));
    expect(plan).toEqual({ ...stored, last: null });

    expect(mapWeekTypes(plan, new Map([['off', 'srv']]))).toMatchObject({
      v: 2,
      cycle: { n: 4 },
      versions: [{ note: 'x' }, { cycle: 3, days: all('srv') }],
    });
    // Un giorno nuovo ha la sua versione; lo stesso giorno corretto tiene i campi della sua.
    const later = changeWeek(plan, '2026-12-12', all('on'));
    expect(later).toEqual({
      ...stored,
      versions: [...stored.versions, { from: '2026-12-12', days: all('on') }],
      last: null,
    });
    const sameDay = changeWeek(plan, '2026-12-10', all('on'));
    expect(sameDay.versions[1]).toEqual({ from: '2026-12-10', days: all('on'), cycle: 3 });
    // Anche se i giorni tornano quelli di prima: la versione dice qualcosa in più.
    expect(changeWeek(plan, '2026-12-10', ON_OFF).versions[1]).toEqual({
      from: '2026-12-10',
      days: ON_OFF,
      cycle: 3,
    });
  });

  it('un giorno che manca o non è un tipo resta senza tipo, e sono sempre sette', () => {
    const plan = parseWeekPlan(
      '{"versions":[{"from":"2026-12-01","days":["on",3,null]}],"last":7}',
    );
    expect(plan).toEqual({
      versions: [{ from: '2026-12-01', days: ['on', null, null, null, null, null, null] }],
      last: null,
    });
    const long = JSON.stringify({ versions: [{ from: '2026-12-01', days: [...all('on'), 'x'] }] });
    expect(parseWeekPlan(long).versions[0]!.days).toHaveLength(7);
  });
});

describe('changeWeek: la settimana ha una storia (RF-164)', () => {
  it('vale da oggi in poi: i giorni prima restano con la regola di allora', () => {
    const first = changeWeek(NO_WEEK, '2026-12-07', ON_OFF);
    expect(weekDaysOn(first, '2026-12-06')).toBeNull();
    expect(weekDaysOn(first, '2026-12-07')).toEqual(ON_OFF);
    const second = changeWeek(first, '2026-12-16', all('off'));
    expect(weekDaysOn(second, '2026-12-15')).toEqual(ON_OFF);
    expect(weekDaysOn(second, '2026-12-16')).toEqual(all('off'));
    const third = changeWeek(second, '2026-12-20', null);
    expect(weekDaysOn(third, '2026-12-15')).toEqual(ON_OFF);
    expect(weekDaysOn(third, '2026-12-19')).toEqual(all('off'));
    expect(weekDaysOn(third, '2027-01-19')).toBeNull();
  });

  it('più modifiche nello stesso giorno correggono la stessa versione', () => {
    let plan = changeWeek(NO_WEEK, '2026-12-07', ON_OFF);
    plan = changeWeek(plan, '2026-12-16', all('off'));
    plan = changeWeek(plan, '2026-12-16', all('on'));
    expect(plan.versions.map((version) => version.from)).toEqual(['2026-12-07', '2026-12-16']);
    // Tornata com'era: la versione di oggi non serve più.
    expect(changeWeek(plan, '2026-12-16', ON_OFF).versions).toEqual([
      { from: '2026-12-07', days: ON_OFF },
    ]);
  });

  it('accesa e spenta lo stesso giorno non lascia storia, ma ricorda i giorni scelti', () => {
    const on = changeWeek(NO_WEEK, '2026-12-07', ON_OFF);
    const off = changeWeek(on, '2026-12-07', null);
    expect(off).toEqual({ versions: [], last: ON_OFF });
    // Spenta di nuovo: ciò che c'era prima resta.
    expect(changeWeek(off, '2026-12-08', null)).toEqual(off);
    expect(changeWeek(off, '2026-12-08', all('on')).last).toBeNull();
  });

  it('con l’orologio che era avanti, una versione futura non torna più', () => {
    const ahead = changeWeek(NO_WEEK, '2027-01-07', ON_OFF);
    expect(changeWeek(ahead, '2026-12-07', all('on')).versions).toEqual([
      { from: '2026-12-07', days: all('on') },
    ]);
  });
});

describe('i tipi della settimana', () => {
  it('un giorno senza tipo, o con uno che non c’è più, è del primo tipo', () => {
    expect(resolveWeek(['on', null, 'gone', 'off', 'on', 'on', 'on'], ['off', 'on'])).toEqual([
      'on',
      'off',
      'off',
      'off',
      'on',
      'on',
      'on',
    ]);
    expect(resolveWeek(null, ['off', 'on'])).toEqual(all('off'));
  });

  it('gli id si cambiano in tutta la storia e nei giorni ricordati', () => {
    const plan = {
      versions: [
        { from: '2026-12-01', days: ON_OFF },
        { from: '2026-12-10', days: null },
      ],
      last: ['on', null, 'other', 'on', 'on', 'on', 'on'],
    };
    const mapped = mapWeekTypes(plan, new Map([['on', 'srv-on']]));
    expect(mapped.versions[0]!.days).toEqual([
      'srv-on',
      'off',
      'srv-on',
      'off',
      'srv-on',
      'off',
      'off',
    ]);
    expect(mapped.versions[1]).toEqual({ from: '2026-12-10', days: null });
    expect(mapped.last!.slice(0, 4)).toEqual(['srv-on', null, 'other', 'srv-on']);
  });

  it('weekTypes dà i tipi usati nella storia e quelli ricordati', () => {
    const versions = [
      { from: '2026-12-01', days: ON_OFF },
      { from: '2026-12-02', days: null },
    ];
    expect([...weekTypes({ versions, last: [null, 'high'] })].sort()).toEqual([
      'high',
      'off',
      'on',
    ]);
    expect(weekTypes(NO_WEEK).size).toBe(0);
  });
});

describe('deleteDayTypeText', () => {
  const base = { name: 'High', fallback: 'ON', withFoods: false, week: 'never' as const };

  it('senza settimana dice a quale tipo passano i giorni', () => {
    expect(deleteDayTypeText(base)).toBe(
      "Le giornate di tipo High passano a ON, con i suoi target. Le registrazioni già nel diario restano invariate.",
    );
    expect(deleteDayTypeText({ ...base, withFoods: true })).toContain(
      'con i suoi target e il suo piano.',
    );
    expect(deleteDayTypeText({ ...base, fallback: undefined })).toBe(
      "Le registrazioni già nel diario restano invariate.",
    );
  });

  it('con la settimana dice anche che cosa succede ai suoi giorni', () => {
    expect(deleteDayTypeText({ ...base, week: 'on' })).toBe(
      "Nei giorni della settimana High viene sostituito da ON, con i suoi target. Le date con il tipo High seguono i giorni della settimana. Le registrazioni già nel diario restano invariate.",
    );
  });

  it('con la settimana spenta ma usata in passato, i giorni di allora seguono quella', () => {
    expect(deleteDayTypeText({ ...base, week: 'past' })).toBe(
      "Le giornate di tipo High passano a ON, con i suoi target; quelle del periodo con i giorni della settimana attivi seguono l’impostazione di allora. Le registrazioni già nel diario restano invariate.",
    );
  });
});

describe('todayKeptText', () => {
  it('dice che oggi resta com’è, e perché solo se ci sono voci', () => {
    expect(todayKeptText('OFF', true)).toBe(
      'Il tipo di giornata di oggi resta OFF, perché ci sono già registrazioni. Puoi cambiarlo in Oggi.',
    );
    expect(todayKeptText('OFF', false)).toBe('Il tipo di giornata di oggi resta OFF. Puoi cambiarlo in Oggi.');
  });
});
