import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ChangesInput,
  parseNotices,
  type PlannedNotice,
  reminderChanges,
} from './reminderNotices';
import {
  DEFAULT_REMINDER_SETTINGS,
  type ReminderDay,
  type ReminderSettings,
} from './reminders';
import type { Mark, Moment } from './supplements';

const DAY = '2026-12-28'; // lunedì
const NEXT = '2026-12-29';

beforeEach(() => {
  vi.stubEnv('TZ', 'Europe/Rome');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** Un'ora del 28 dicembre a Roma. */
const clock = (time: string) => new Date(`${DAY}T${time}:00+01:00`);

const settings = (change: Partial<ReminderSettings> = {}): ReminderSettings => ({
  ...DEFAULT_REMINDER_SETTINGS,
  ...change,
});

/** Un integratore con una dose per posto; l'id della dose è `nome@posto`. */
const pill = (name: string, ...places: string[]) => ({
  id: name,
  name,
  schedule: {
    versions: [
      {
        from: '2026-12-01',
        to: null,
        dose: 2,
        unit: 'capsule',
        days: { kind: 'all' as const },
        times: places.map((place) => ({
          id: `${name}@${place}`,
          moment: place.startsWith('m') ? ('meal' as const) : (place as Moment),
          meal: place.startsWith('m') ? place : null,
        })),
      },
    ],
  },
});

const mark = (doseId: string): Mark => ({
  id: `segno ${doseId}`,
  supplementId: doseId.split('@')[0]!,
  doseId,
  status: 'taken',
  name: 'x',
  place: 'x',
  dose: 1,
  unit: 'capsule',
});

/** Omega 3 alle 10:00, Zinco alle 10:10: un promemoria solo, alle 10. */
const TWO = [pill('Omega 3', 'm1'), pill('Zinco', 'm2')];

function day(extra: Partial<ReminderDay> = {}, ...times: string[]): ReminderDay {
  const [first = '10:00', second = '10:10'] = times;
  return {
    date: DAY,
    dayTypeId: undefined,
    meals: [
      { id: 'm1', name: 'Colazione', expectedTime: first },
      { id: 'm2', name: 'Spuntino', expectedTime: second },
    ],
    supplements: TWO,
    marks: [],
    ...extra,
  };
}

const changes = (input: Partial<ChangesInput>) =>
  reminderChanges({
    days: [day()],
    settings: settings(),
    now: clock('09:00'),
    exact: false,
    known: [],
    waiting: [],
    shown: [],
    rearm: false,
    ...input,
  });

const texts = (notices: readonly PlannedNotice[]) =>
  notices.map(({ title, body }) => `${title}: ${body}`);

/** Il promemoria delle 10:00, programmato alle 9. */
const ten = () => changes({}).planned;
const ids = (notices: readonly PlannedNotice[]) => notices.map(({ id }) => id);

describe('testo della notifica', () => {
  it('dice i momenti e quante dosi, senza nomi', () => {
    expect(texts(ten())).toEqual(['Integratori · Colazione e Spuntino: 2 previsti']);
    expect(texts(changes({ days: [day({ supplements: [TWO[0]!] })] }).planned)).toEqual([
      'Integratori · Colazione: 1 previsto',
    ]);
    expect(JSON.stringify(ten())).not.toMatch(/capsule|"dose"|"name"/);
  });

  it('con tre momenti vicini li elenca tutti', () => {
    const supplements = [...TWO, pill('Magnesio', 'bedtime')];
    const { planned } = changes({
      days: [day({ supplements })],
      settings: settings({ bedtime: '10:15' }),
    });
    expect(texts(planned)).toEqual([
      'Integratori · Colazione, Spuntino e Prima di dormire: 3 previsti',
    ]);
  });

  it('i nomi solo se scelti, una volta ciascuno, mai le quantità', () => {
    const supplements = [pill('Omega 3', 'm1', 'm2'), pill('Zinco', 'm2')];
    const { planned } = changes({
      days: [day({ supplements })],
      settings: settings({ names: true }),
    });
    expect(texts(planned)).toEqual(['Integratori · Colazione e Spuntino: Omega 3, Zinco']);
  });
});

describe('reminderChanges', () => {
  it('programma ciò che manca, con un id per giorno e orario', () => {
    const { schedule, remove, planned } = changes({
      days: [day(), day({ date: NEXT })],
    });
    expect(schedule).toEqual(planned);
    expect(remove).toEqual([]);
    expect(new Set(ids(planned)).size).toBe(2);
    expect(planned[0]).toMatchObject({
      date: DAY,
      at: clock('10:00').getTime(),
      silent: false,
      exact: false,
      doses: [
        { doseId: 'Omega 3@m1', time: '10:00' },
        { doseId: 'Zinco@m2', time: '10:10' },
      ],
    });
  });

  it('se non è cambiato niente non tocca niente', () => {
    const known = ten();
    expect(changes({ known, waiting: ids(known) })).toEqual({
      schedule: [],
      remove: [],
      planned: known,
    });
  });

  it('programma di nuovo ciò che Android non ha più', () => {
    expect(ids(changes({ known: ten() }).schedule)).toEqual(ids(ten()));
  });

  it('dopo un arresto forzato le sveglie sono perse: all’avvio le rimette tutte', () => {
    const known = ten();
    const again = { known, waiting: ids(known), rearm: true };
    expect(ids(changes(again).schedule)).toEqual(ids(known));
    // A meno di un minuto no: rimessa in ritardo, Android la butterebbe via.
    expect(changes({ ...again, now: new Date(clock('10:00').getTime() - 30_000) }).schedule).toEqual(
      [],
    );
  });

  it('cambiano testo, silenzio o precisione: stesso promemoria, riscritto', () => {
    const known = ten();
    const before = { known, waiting: ids(known) };
    for (const change of [
      { settings: settings({ names: true }) },
      { settings: settings({ quiet_from: '09:30', quiet_to: '11:00' }) },
      { exact: true },
      { days: [day({ marks: [mark('Zinco@m2')] })] },
    ]) {
      const { schedule, remove } = changes({ ...before, ...change });
      expect(ids(schedule)).toEqual(ids(known));
      expect(remove).toEqual([]);
    }
  });

  it('un orario cambiato toglie il vecchio e mette il nuovo', () => {
    const known = ten();
    const { schedule, remove } = changes({
      known,
      waiting: ids(known),
      days: [day({}, '11:00', '11:10')],
    });
    expect(remove).toEqual(ids(known));
    expect(schedule.map(({ at }) => at)).toEqual([clock('11:00').getTime()]);
  });

  it('toglie ciò che è in programma e non riconosce', () => {
    expect(changes({ waiting: ['di-prima'] }).remove).toEqual(['di-prima']);
  });

  describe('scaduta e non ancora consegnata', () => {
    /** Le 10:05: Android può consegnare anche un'ora dopo. */
    const late = (input: Partial<ChangesInput> = {}) => {
      const known = ten();
      return changes({ known, waiting: ids(known), now: clock('10:05'), ...input });
    };

    it('resta in programma, e la dose delle 10:10 che porta non suona due volte', () => {
      expect(late()).toEqual({ schedule: [], remove: [], planned: ten() });
      expect(late({ rearm: true })).toEqual({ schedule: [], remove: [], planned: ten() });
    });

    it('resta anche se una delle sue dosi si segna o si sospende', () => {
      expect(late({ days: [day({ marks: [mark('Omega 3@m1')] })] }).remove).toEqual([]);
      const { schedule, remove } = late({ days: [day({ supplements: [TWO[1]!] })] });
      expect([schedule, remove]).toEqual([[], []]);
    });

    it('se non resta niente da prendere si toglie', () => {
      const marks = [mark('Omega 3@m1'), mark('Zinco@m2')];
      expect(late({ days: [day({ marks })] }).remove).toEqual(ids(ten()));
      expect(late({ days: [day({ supplements: [] })] }).remove).toEqual(ids(ten()));
    });

    it('spostando avanti tutti i suoi orari lascia il posto ai nuovi', () => {
      const { schedule, remove } = late({ days: [day({}, '11:00', '11:10')] });
      expect(remove).toEqual(ids(ten()));
      expect(schedule.map(({ at }) => at)).toEqual([clock('11:00').getTime()]);
    });
  });

  describe('già arrivata', () => {
    const arrived = (input: Partial<ChangesInput> = {}) =>
      changes({ known: ten(), waiting: [], now: clock('10:05'), ...input });

    it('non torna, e si ricorda per la prossima volta', () => {
      expect(arrived()).toEqual({ schedule: [], remove: [], planned: ten() });
    });

    it('sullo schermo si toglie quando le sue dosi sono tutte segnate', () => {
      const shown = ids(ten());
      const marks = [mark('Omega 3@m1'), mark('Zinco@m2')];
      expect(arrived({ shown }).remove).toEqual([]);
      expect(arrived({ shown, days: [day({ marks: marks.slice(1) })] }).remove).toEqual([]);
      expect(arrived({ shown, days: [day({ marks })] }).remove).toEqual(shown);
      // Se non è più sullo schermo non c'è niente da togliere.
      expect(arrived({ days: [day({ marks })] }).remove).toEqual([]);
    });

    it('dopo due giorni non serve più ricordarla, e un avanzo in programma si toglie', () => {
      const known = ten();
      const { planned, remove } = changes({
        known,
        waiting: ids(known),
        days: [day({ date: NEXT })],
        now: new Date(clock('10:05').getTime() + 2 * 86_400_000),
      });
      expect(planned).toEqual([]);
      expect(remove).toEqual(ids(known));
    });
  });
});

describe('parseNotices', () => {
  it('rilegge ciò che si è salvato', () => {
    expect(parseNotices(JSON.stringify(ten()))).toEqual(ten());
  });

  it('ciò che non si legge vale come niente di programmato', () => {
    for (const text of [null, 'non json', '{}', 'null', '[null, 3, {"id":"a"}]']) {
      expect(parseNotices(text)).toEqual([]);
    }
  });
});
