import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  arrivalKey,
  dayReminders,
  DEFAULT_REMINDER_SETTINGS,
  parseReminderSettings,
  type Reminder,
  type ReminderDay,
  reminderDates,
  type ReminderSettings,
  upcomingReminders,
} from './reminders';
import type { DayRule, IntakeStatus, Mark, Moment, ScheduleVersion } from './supplements';

const DAY = '2026-12-28'; // lunedì
const NEXT = '2026-12-29';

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
  { id: 'm2', name: 'Pranzo', expectedTime: '13:00' },
  { id: 'm3', name: 'Cena', expectedTime: '20:30' },
];

/** Un integratore con una dose per posto; l'id della dose è `nome@posto`. */
function pill(
  name: string,
  places: readonly string[],
  extra: { days?: DayRule; from?: string; to?: string | null } = {},
) {
  const version: ScheduleVersion = {
    from: extra.from ?? '2026-12-01',
    to: extra.to ?? null,
    dose: 2,
    unit: 'capsule',
    days: extra.days ?? { kind: 'all' },
    times: places.map((place) => ({
      id: `${name}@${place}`,
      moment: place.startsWith('m') ? 'meal' : (place as Moment),
      meal: place.startsWith('m') ? place : null,
    })),
  };
  return { id: name, name, schedule: { versions: [version] } };
}

const mark = (doseId: string, status: IntakeStatus = 'taken'): Mark => ({
  id: `segno ${doseId}`,
  supplementId: doseId.split('@')[0]!,
  doseId,
  status,
  name: 'x',
  place: 'x',
  dose: 1,
  unit: 'capsule',
});

const day = (extra: Partial<ReminderDay> = {}): ReminderDay => ({
  date: DAY,
  dayTypeId: undefined,
  meals: MEALS,
  supplements: [],
  marks: [],
  ...extra,
});

/** I pasti agli orari dati, con un integratore ciascuno. */
const at = (...times: (string | null)[]): Pick<ReminderDay, 'meals' | 'supplements'> => ({
  meals: times.map((expectedTime, index) => ({
    id: `m${index}`,
    name: `Pasto ${index}`,
    expectedTime,
  })),
  supplements: times.map((_, index) => pill(`S${index}`, [`m${index}`])),
});

const two = (value: number) => String(value).padStart(2, '0');
/** Il giorno e l'ora che segna il telefono. */
const local = (date: Date) =>
  `${two(date.getDate())}/${two(date.getMonth() + 1)} ${two(date.getHours())}:${two(date.getMinutes())}`;
/** "28/12 07:30 Colazione: Omega 3, Vitamina D", con "muto" se non suona. */
const lines = (reminders: readonly Reminder[]) =>
  reminders.map(
    ({ at: when, silent, items }) =>
      `${local(when)}${silent ? ' muto' : ''} ${items
        .map(({ place, doses }) => `${place}: ${doses.map(({ name }) => name).join(', ')}`)
        .join(' + ')}`,
  );

describe('dayReminders', () => {
  it('un promemoria per momento, in ordine di orario, con le dosi di Oggi', () => {
    const reminders = dayReminders(
      day({
        supplements: [
          pill('Vitamina D', ['m1']),
          pill('Omega 3', ['m1', 'm3']),
          pill('Magnesio', ['bedtime']),
        ],
      }),
      settings(),
    );
    expect(lines(reminders)).toEqual([
      '28/12 07:30 Colazione: Omega 3, Vitamina D',
      '28/12 20:30 Cena: Omega 3',
      '28/12 22:30 Prima di dormire: Magnesio',
    ]);
    expect(reminders.map(({ date }) => date)).toEqual([DAY, DAY, DAY]);
  });

  it('di una dose porta identità, nome e orario: mai la quantità, che finirebbe fuori dal database', () => {
    const [reminder] = dayReminders(day({ supplements: [pill('Omega 3', ['m1'])] }), settings());
    expect(reminder?.items).toEqual([
      { place: 'Colazione', doses: [{ doseId: 'Omega 3@m1', name: 'Omega 3', time: '07:30' }] },
    ]);
  });

  it('l’ordine segue l’orologio, non quello dei momenti', () => {
    const supplements = [pill('Creatina', ['post_workout']), pill('Omega 3', ['m1'])];
    expect(lines(dayReminders(day({ supplements }), settings({ post_workout: '06:00' })))).toEqual([
      '28/12 06:00 muto Dopo l’allenamento: Creatina',
      '28/12 07:30 Colazione: Omega 3',
    ]);
  });

  it('rispetta tipo di giornata, giorni della settimana, inizio e sospensione', () => {
    const supplements = [
      pill('Solo allenamento', ['m1'], { days: { kind: 'types', ids: ['allenamento'] } }),
      pill('Solo lunedì', ['m1'], { days: { kind: 'week', days: [0] } }),
      pill('Finito', ['m1'], { to: '2026-12-27' }),
      pill('Non iniziato', ['m1'], { from: NEXT }),
    ];
    const on = (date: string, dayTypeId: string) =>
      lines(dayReminders(day({ date, dayTypeId, supplements }), settings()));
    expect(on(DAY, 'allenamento')).toEqual(['28/12 07:30 Colazione: Solo allenamento, Solo lunedì']);
    expect(on(DAY, 'riposo')).toEqual(['28/12 07:30 Colazione: Solo lunedì']);
    expect(on(NEXT, 'riposo')).toEqual(['29/12 07:30 Colazione: Non iniziato']);
  });

  it('un momento senza orario non ha promemoria, e gli altri restano', () => {
    const supplements = [
      pill('Creatina', ['pre_workout', 'post_workout']),
      pill('Vitamina D', ['wake', 'm1']),
      pill('Omega 3', ['m2']),
    ];
    const meals = [MEALS[0]!, { ...MEALS[1]!, expectedTime: null }];
    expect(lines(dayReminders(day({ supplements, meals }), settings({ wake: null })))).toEqual([
      '28/12 07:30 Colazione: Vitamina D',
    ]);
  });

  it('un pasto che non c’è più, o con un orario che non esiste, non ha promemoria', () => {
    // Il vincolo del database lascia passare "29:59".
    const meals = [{ ...MEALS[0]!, expectedTime: '29:59' }];
    const supplements = [pill('Vitamina D', ['m1']), pill('Omega 3', ['m-archiviato'])];
    expect(dayReminders(day({ supplements, meals }), settings())).toEqual([]);
  });

  it('un pasto che si chiama come un momento tiene il suo orario', () => {
    const meals = [{ id: 'm1', name: 'Prima di dormire', expectedTime: '21:00' }];
    const supplements = [pill('Caseina', ['m1']), pill('Magnesio', ['bedtime'])];
    expect(lines(dayReminders(day({ supplements, meals }), settings()))).toEqual([
      '28/12 21:00 Prima di dormire: Caseina',
      '28/12 22:30 Prima di dormire: Magnesio',
    ]);
  });

  it('conta solo le dosi senza segno; prese e saltate non tornano', () => {
    const supplements = [
      pill('Omega 3', ['m1', 'm3']),
      pill('Vitamina D', ['m1']),
      pill('Zinco', ['m1']),
    ];
    const marks = [mark('Omega 3@m1'), mark('Zinco@m1', 'skipped'), mark('Omega 3@m3')];
    expect(lines(dayReminders(day({ supplements, marks }), settings()))).toEqual([
      '28/12 07:30 Colazione: Vitamina D',
    ]);
  });

  describe('raggruppamento', () => {
    it('fino a 15 minuti diventano uno solo, all’ora del primo', () => {
      expect(lines(dayReminders(day(at('10:00', '10:15')), settings()))).toEqual([
        '28/12 10:00 Pasto 0: S0 + Pasto 1: S1',
      ]);
      expect(lines(dayReminders(day(at('10:00', '10:16')), settings()))).toEqual([
        '28/12 10:00 Pasto 0: S0',
        '28/12 10:16 Pasto 1: S1',
      ]);
    });

    it('i 15 minuti si contano dal primo: una fila di promemoria non diventa uno solo', () => {
      expect(lines(dayReminders(day(at('10:00', '10:10', '10:20')), settings()))).toEqual([
        '28/12 10:00 Pasto 0: S0 + Pasto 1: S1',
        '28/12 10:20 Pasto 2: S2',
      ]);
    });

    it('segnare una dose non sposta il promemoria delle altre', () => {
      // Con l'ora del primo rimasto, segnare alle 10:05 lo farebbe suonare di nuovo alle 10:10.
      const input = day({ ...at('10:00', '10:10'), marks: [mark('S0@m0')] });
      expect(lines(dayReminders(input, settings()))).toEqual(['28/12 10:00 Pasto 1: S1']);
    });

    it('una dose segnata che il programma non prevede più non conta', () => {
      const input = day({
        dayTypeId: 'riposo',
        supplements: [
          pill('Creatina', ['pre_workout'], { days: { kind: 'types', ids: ['allenamento'] } }),
          pill('Omega 3', ['m2']),
        ],
        marks: [mark('Creatina@pre_workout')],
      });
      expect(lines(dayReminders(input, settings({ pre_workout: '12:50' })))).toEqual([
        '28/12 13:00 Pranzo: Omega 3',
      ]);
    });
  });

  describe('silenzio', () => {
    it('dalle 23:00 comprese alle 07:00 escluse arriva alla sua ora, muto', () => {
      const input = day(at('06:59', '07:00', '22:44', '23:00'));
      expect(lines(dayReminders(input, settings()))).toEqual([
        '28/12 06:59 muto Pasto 0: S0',
        '28/12 07:00 Pasto 1: S1',
        '28/12 22:44 Pasto 2: S2',
        '28/12 23:00 muto Pasto 3: S3',
      ]);
    });

    it('una fascia dentro la giornata, e una vuota', () => {
      const input = day(at('12:59', '14:00', '15:00'));
      const silent = (quiet_from: string, quiet_to: string) =>
        dayReminders(input, settings({ quiet_from, quiet_to })).map((reminder) => reminder.silent);
      expect(silent('13:00', '15:00')).toEqual([false, true, false]);
      expect(silent('14:00', '14:00')).toEqual([false, false, false]);
    });

    it('un promemoria che suona non si unisce a uno muto: resterebbe muto anche lui', () => {
      expect(lines(dayReminders(day(at('06:50', '07:00', '07:10')), settings()))).toEqual([
        '28/12 06:50 muto Pasto 0: S0',
        '28/12 07:00 Pasto 1: S1 + Pasto 2: S2',
      ]);
    });

    it('uno muto invece si unisce a quello che suona prima della fascia', () => {
      expect(lines(dayReminders(day(at('22:55', '23:05')), settings()))).toEqual([
        '28/12 22:55 Pasto 0: S0 + Pasto 1: S1',
      ]);
    });
  });

  describe('mezzanotte', () => {
    it('«Prima di dormire» dopo mezzanotte cade la notte dopo, e resta del giorno della dose', () => {
      const supplements = [pill('Magnesio', ['bedtime']), pill('Vitamina D', ['m1'])];
      const reminders = dayReminders(day({ supplements }), settings({ bedtime: '00:30' }));
      expect(lines(reminders)).toEqual([
        '28/12 07:30 Colazione: Vitamina D',
        '29/12 00:30 muto Prima di dormire: Magnesio',
      ]);
      expect(reminders.map(({ date }) => date)).toEqual([DAY, DAY]);
    });

    it('«dopo mezzanotte» vuol dire prima del risveglio, anche per chi si alza nel pomeriggio', () => {
      const supplements = [pill('Magnesio', ['bedtime'])];
      const when = (change: Partial<ReminderSettings>) =>
        dayReminders(day({ supplements }), settings(change)).map((reminder) => local(reminder.at));
      expect(when({ wake: '16:00', bedtime: '08:00' })).toEqual(['29/12 08:00']);
      expect(when({ wake: '05:00', bedtime: '13:00' })).toEqual(['28/12 13:00']);
      expect(when({ wake: null, bedtime: '01:00' })).toEqual(['29/12 01:00']);
    });

    it('il raggruppamento vale anche a cavallo della mezzanotte', () => {
      const supplements = [pill('Omega 3', ['m3']), pill('Magnesio', ['bedtime'])];
      const meals = [{ ...MEALS[2]!, expectedTime: '23:55' }];
      expect(
        lines(dayReminders(day({ supplements, meals }), settings({ bedtime: '00:05' }))),
      ).toEqual(['28/12 23:55 muto Cena: Omega 3 + Prima di dormire: Magnesio']);
    });
  });

  describe('cambio dell’ora', () => {
    const times = (date: string, ...clock: string[]) =>
      dayReminders(day({ date, ...at(...clock) }), settings()).map(({ at: when }) =>
        when.toISOString(),
      );

    it('l’orario resta quello dell’orologio prima e dopo il cambio', () => {
      expect(times('2027-03-27', '07:30')).toEqual(['2027-03-27T06:30:00.000Z']);
      expect(times('2027-03-28', '07:30')).toEqual(['2027-03-28T05:30:00.000Z']);
      expect(times('2027-10-30', '07:30')).toEqual(['2027-10-30T05:30:00.000Z']);
      expect(times('2027-10-31', '07:30')).toEqual(['2027-10-31T06:30:00.000Z']);
    });

    it('un’ora che non esiste arriva un’ora dopo, una che c’è due volte arriva una volta', () => {
      expect(times('2027-03-28', '02:30')).toEqual(['2027-03-28T01:30:00.000Z']);
      expect(times('2027-10-31', '02:30')).toEqual(['2027-10-31T00:30:00.000Z']);
    });

    it('per raggruppare conta il tempo che passa davvero', () => {
      // Tra le 01:55 e le 03:05 di quella notte passano dieci minuti.
      expect(times('2027-03-28', '01:55', '03:05')).toEqual(['2027-03-28T00:55:00.000Z']);
    });
  });
});

describe('reminderDates', () => {
  it('quattordici giorni da oggi, più ieri per chi va a dormire dopo mezzanotte', () => {
    const dates = reminderDates(new Date('2026-12-28T10:00:00.000Z'));
    expect(dates).toHaveLength(15);
    expect([dates[0], dates[1], dates.at(-1)]).toEqual(['2026-12-27', DAY, '2027-01-10']);
  });

  it('oggi è quello del telefono, non quello di Greenwich', () => {
    // Le 00:30 del 29 a Roma.
    expect(reminderDates(new Date('2026-12-28T23:30:00.000Z'))[1]).toBe(NEXT);
  });
});

describe('upcomingReminders', () => {
  const supplements = [pill('Omega 3', ['m1', 'm3']), pill('Magnesio', ['bedtime'])];
  const days = (now: Date, marks: Record<string, Mark[]> = {}) =>
    reminderDates(now).map((date) => day({ date, supplements, marks: marks[date] ?? [] }));

  it('solo quelli che devono ancora arrivare', () => {
    // Le 20:30 in punto: quello delle 20:30 è già partito.
    const now = new Date('2026-12-28T19:30:00.000Z');
    const reminders = upcomingReminders(days(now), settings(), now);
    expect(lines(reminders).slice(0, 2)).toEqual([
      '28/12 22:30 Prima di dormire: Magnesio',
      '29/12 07:30 Colazione: Omega 3',
    ]);
    expect(lines(reminders).at(-1)).toBe('10/01 22:30 Prima di dormire: Magnesio');
    expect(reminders).toHaveLength(1 + 13 * 3);
  });

  it('dopo mezzanotte resta quello di ieri sera, con il giorno di ieri', () => {
    // Le 00:10 del 29.
    const now = new Date('2026-12-28T23:10:00.000Z');
    const [first, second] = upcomingReminders(days(now), settings({ bedtime: '00:30' }), now);
    expect(first).toMatchObject({ date: DAY, silent: true });
    expect(local(first!.at)).toBe('29/12 00:30');
    expect(second).toMatchObject({ date: NEXT });
  });

  it('ieri sera già segnato non torna', () => {
    const now = new Date('2026-12-28T23:10:00.000Z');
    const marked = days(now, { [DAY]: [mark('Magnesio@bedtime')] });
    expect(upcomingReminders(marked, settings({ bedtime: '00:30' }), now)[0]?.date).toBe(NEXT);
  });

  describe('vicino a un promemoria già passato', () => {
    /** Le 10:05 del 28 a Roma. */
    const now = new Date('2026-12-28T09:05:00.000Z');
    const come = (input: Partial<ReminderDay>, ...arrived: string[]) =>
      lines(upcomingReminders([day(input)], settings(), now, new Set(arrived)));

    it('appena accesi: quello di fra poco arriva, anche se uno vicino era prima', () => {
      expect(come(at('10:00', '10:10'))).toEqual(['28/12 10:10 Pasto 1: S1']);
    });

    it('una dose arrivata prima del suo orario, insieme a un’altra, non torna', () => {
      const both = [arrivalKey(DAY, 'S0@m0', '10:00'), arrivalKey(DAY, 'S1@m1', '10:10')];
      expect(come(at('10:00', '10:10'), ...both)).toEqual([]);
      // Nemmeno se l'altra intanto si sospende.
      const { meals, supplements: list } = at('10:00', '10:10');
      expect(come({ meals, supplements: list.slice(1) }, ...both)).toEqual([]);
    });

    it('una dose aggiunta dopo l’arrivo del gruppo ha il suo promemoria', () => {
      const first = arrivalKey(DAY, 'S0@m0', '10:00');
      expect(come(at('10:00', '10:10'), first)).toEqual(['28/12 10:10 Pasto 1: S1']);
      expect(come({ ...at('10:00', '10:10'), marks: [mark('S0@m0')] }, first)).toEqual([
        '28/12 10:10 Pasto 1: S1',
      ]);
    });

    it('un orario spostato più avanti suona al nuovo orario', () => {
      const arrived = [arrivalKey(DAY, 'S0@m0', '10:00'), arrivalKey(DAY, 'S1@m1', '10:10')];
      expect(come(at('10:00', '12:00'), ...arrived)).toEqual(['28/12 12:00 Pasto 1: S1']);
    });

    it('l’arrivo vale per quel giorno soltanto', () => {
      const yesterday = arrivalKey('2026-12-27', 'S1@m1', '10:10');
      expect(come(at('10:00', '10:10'), yesterday)).toEqual(['28/12 10:10 Pasto 1: S1']);
    });

    it('quelli che restano si raggruppano tra loro', () => {
      expect(come(at('10:00', '10:10', '10:20'), arrivalKey(DAY, 'S0@m0', '10:00'))).toEqual([
        '28/12 10:10 Pasto 1: S1 + Pasto 2: S2',
      ]);
    });
  });

  it('in ordine di arrivo anche tra un giorno e l’altro', () => {
    const now = new Date('2026-12-28T10:00:00.000Z');
    const early = [pill('Zinco', ['m1']), pill('Magnesio', ['bedtime'])];
    const meals = [{ ...MEALS[0]!, expectedTime: '00:10' }];
    const input = [DAY, NEXT].map((date) => day({ date, supplements: early, meals }));
    expect(lines(upcomingReminders(input, settings({ bedtime: '01:00' }), now))).toEqual([
      '29/12 00:10 muto Colazione: Zinco',
      '29/12 01:00 muto Prima di dormire: Magnesio',
      '30/12 01:00 muto Prima di dormire: Magnesio',
    ]);
  });
});

describe('parseReminderSettings', () => {
  it('senza scelte: risveglio e sonno proposti, allenamento da scegliere, nomi nascosti', () => {
    expect(parseReminderSettings(null)).toEqual({
      wake: '07:00',
      pre_workout: null,
      post_workout: null,
      bedtime: '22:30',
      quiet_from: '23:00',
      quiet_to: '07:00',
      names: false,
    });
  });

  it('legge le scelte; un orario tolto resta tolto invece di tornare quello proposto', () => {
    const text = JSON.stringify({ wake: '', pre_workout: '17:30', quiet_to: '08:00', names: true });
    expect(parseReminderSettings(text)).toEqual({
      ...DEFAULT_REMINDER_SETTINGS,
      wake: null,
      pre_workout: '17:30',
      quiet_to: '08:00',
      names: true,
    });
  });

  it('ciò che non si legge vale come non scelto, e i nomi restano nascosti', () => {
    const wrong = { wake: 7, bedtime: '25:00', post_workout: '9:5', quiet_from: '', names: 'true' };
    for (const text of ['non json', '[]', 'null', JSON.stringify(wrong)]) {
      expect(parseReminderSettings(text)).toEqual(DEFAULT_REMINDER_SETTINGS);
    }
  });
});
