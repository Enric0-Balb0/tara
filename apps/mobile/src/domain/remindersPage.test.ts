import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_REMINDER_SETTINGS, type ReminderSettings } from './reminders';
import {
  dayRuler,
  quietBands,
  quietText,
  reminderSlots,
  remindersStatus,
  type SlotsInput,
} from './remindersPage';
import type { DayRule, Moment, Schedule } from './supplements';

const TODAY = '2026-12-28'; // lunedì

beforeEach(() => {
  vi.stubEnv('TZ', 'Europe/Rome');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const settings = (change: Partial<ReminderSettings> = {}): ReminderSettings => ({
  ...DEFAULT_REMINDER_SETTINGS,
  ...change,
});

const MEALS = [
  { id: 'm1', name: 'Colazione', expectedTime: '07:30' },
  { id: 'm2', name: 'Spuntino', expectedTime: null },
  { id: 'm3', name: 'Cena', expectedTime: '20:30' },
];
const TYPES = [
  { id: 'allenamento', name: 'Allenamento' },
  { id: 'riposo', name: 'Riposo' },
];

function pill(
  name: string,
  places: readonly string[],
  extra: { days?: DayRule; from?: string; to?: string | null } = {},
): { id: string; name: string; schedule: Schedule } {
  return {
    id: name,
    name,
    schedule: {
      versions: [
        {
          from: extra.from ?? '2026-12-01',
          to: extra.to ?? null,
          dose: 1,
          unit: 'capsule',
          days: extra.days ?? { kind: 'all' },
          times: places.map((place) => ({
            id: `${name}@${place}`,
            moment: place.startsWith('m') ? 'meal' : (place as Moment),
            meal: place.startsWith('m') ? place : null,
          })),
        },
      ],
    },
  };
}
const TRAINING: DayRule = { kind: 'types', ids: ['allenamento'] };

const rows = (input: Partial<SlotsInput>) =>
  reminderSlots({
    supplements: [],
    meals: MEALS,
    types: TYPES,
    settings: settings(),
    today: TODAY,
    ...input,
  }).map(({ time, name, detail }) => `${time ?? '–'} ${name}: ${detail}`);

describe('reminderSlots', () => {
  it('i momenti in uso, in ordine di orario; quelli da scegliere in fondo', () => {
    const supplements = [
      pill('Vitamina D', ['m1']),
      pill('Omega 3', ['m3', 'm1', 'm2']),
      pill('Magnesio', ['bedtime']),
      pill('Creatina', ['pre_workout'], { days: TRAINING }),
    ];
    expect(rows({ supplements })).toEqual([
      '07:30 Colazione: 2 integratori',
      '20:30 Cena: 1 integratore',
      '22:30 Prima di dormire: 1 integratore',
      '– Spuntino: 1 integratore',
      '– Prima dell’allenamento: 1 integratore, solo Allenamento',
    ]);
  });

  it('i giorni si dicono solo se sono gli stessi per tutti', () => {
    const thursday: DayRule = { kind: 'week', days: [0, 3] };
    expect(rows({ supplements: [pill('A', ['m1'], { days: thursday })] })).toEqual([
      '07:30 Colazione: 1 integratore, lunedì e giovedì',
    ]);
    const mixed = [pill('A', ['m1'], { days: thursday }), pill('B', ['m1'])];
    expect(rows({ supplements: mixed })).toEqual(['07:30 Colazione: 2 integratori']);
  });

  it('non contano quelli sospesi né i pasti archiviati; quelli che iniziano più avanti sì', () => {
    const supplements = [
      pill('Finito', ['wake'], { to: '2026-12-27' }),
      pill('Futuro', ['m1'], { from: '2027-01-10' }),
      pill('Senza pasto', ['m-archiviato']),
    ];
    expect(rows({ supplements })).toEqual(['07:30 Colazione: 1 integratore']);
  });

  it('andare a dormire dopo mezzanotte resta l’ultima cosa della giornata', () => {
    const supplements = [pill('A', ['m1']), pill('B', ['bedtime'])];
    expect(rows({ supplements, settings: settings({ bedtime: '00:30' }) })).toEqual([
      '07:30 Colazione: 1 integratore',
      '00:30 Prima di dormire: 1 integratore',
    ]);
  });

  it('dice da dove viene l’orario: il pasto, la proposta o la scelta', () => {
    const supplements = [pill('A', ['wake', 'm1', 'pre_workout', 'bedtime'])];
    const slots = reminderSlots({
      supplements,
      meals: MEALS,
      types: TYPES,
      settings: settings({ bedtime: '23:30' }),
      today: TODAY,
    });
    expect(slots.map(({ name, source }) => [name, source])).toEqual([
      ['Al risveglio', 'Orario proposto'],
      ['Colazione', 'Orario del pasto'],
      ['Prima di dormire', null],
      ['Prima dell’allenamento', null],
    ]);
    expect(slots.map(({ moment, meal }) => [moment, meal])).toContainEqual(['meal', 'm1']);
  });
});

describe('dayRuler', () => {
  const day = {
    date: TODAY,
    dayTypeId: 'allenamento',
    meals: MEALS,
    supplements: [pill('A', ['m1', 'm3']), pill('B', ['bedtime'], { days: TRAINING })],
    marks: [],
  };

  it('le ore dei promemoria di oggi, con il tipo di giornata', () => {
    expect(dayRuler(day, settings(), TYPES, true)).toEqual({
      title: 'Oggi, Allenamento',
      count: '3 promemoria',
      hours: [7.5, 20.5, 22.5],
      spoken:
        'Oggi, Allenamento: 3 promemoria, alle 07:30, 20:30, 22:30. Silenzio 23:00–07:00.',
    });
  });

  it('una dose già segnata resta: il righello dice com’è fatta la giornata', () => {
    const marks = [
      {
        id: 'x',
        supplementId: 'A',
        doseId: 'A@m1',
        status: 'taken' as const,
        name: 'A',
        place: 'Colazione',
        dose: 1,
        unit: 'capsule',
      },
    ];
    expect(dayRuler({ ...day, marks }, settings(), TYPES, true).hours).toEqual([7.5, 20.5, 22.5]);
  });

  it('senza permesso dice che non arrivano; senza promemoria dice nessuno', () => {
    expect(dayRuler(day, settings(), TYPES, false).count).toBe('Non arrivano');
    const empty = { ...day, dayTypeId: undefined, supplements: [] };
    expect(dayRuler(empty, settings({ quiet_from: '07:00' }), TYPES, true)).toMatchObject({
      title: 'Oggi',
      count: 'Nessun promemoria',
      hours: [],
      spoken: 'Oggi: nessun promemoria. Nessun silenzio.',
    });
  });

  it('un tipo solo per tutti i giorni non si nomina', () => {
    expect(dayRuler(day, settings(), TYPES.slice(0, 1), true).title).toBe('Oggi');
  });
});

describe('fascia di silenzio', () => {
  it('a cavallo della mezzanotte sono due pezzi', () => {
    expect(quietBands(settings())).toEqual([
      [0, 7],
      [23, 24],
    ]);
    expect(quietBands(settings({ quiet_from: '13:00', quiet_to: '15:30' }))).toEqual([[13, 15.5]]);
    expect(quietBands(settings({ quiet_from: '22:00', quiet_to: '00:00' }))).toEqual([[22, 24]]);
  });

  it('inizio e fine uguali: nessun silenzio', () => {
    const none = settings({ quiet_from: '08:00', quiet_to: '08:00' });
    expect(quietBands(none)).toEqual([]);
    expect(quietText(none)).toBe('Nessuna');
    expect(quietText(settings())).toBe('23:00–07:00');
  });
});

describe('remindersStatus', () => {
  it('la riga del Profilo', () => {
    expect(remindersStatus(false, true)).toBe('Disattivati');
    expect(remindersStatus(true, true)).toBe('Attivi per gli integratori');
    expect(remindersStatus(true, false)).toBe('Non arrivano: notifiche disattivate');
  });
});
