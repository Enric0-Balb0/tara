import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ChangesInput,
  parseNotices,
  type PlannedNotice,
  reminderChanges,
  reminderDay,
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

    it('tolta prima di arrivare non conta come arrivata: senza il segno la dose si ricorda', () => {
      const marks = [mark('Omega 3@m1'), mark('Zinco@m2')];
      const known = late({ days: [day({ marks })] }).planned;
      const { schedule } = late({ known, waiting: [], days: [day({ marks: marks.slice(0, 1) })] });
      expect(texts(schedule)).toEqual(['Integratori · Spuntino: 1 previsto']);
    });

    it('spostando avanti tutti i suoi orari lascia il posto ai nuovi', () => {
      const { schedule, remove } = late({ days: [day({}, '11:00', '11:10')] });
      expect(remove).toEqual(ids(ten()));
      expect(schedule.map(({ at }) => at)).toEqual([clock('11:00').getTime()]);
    });
  });

  describe('spenti i nomi', () => {
    const named = () => changes({ settings: settings({ names: true }) }).planned;
    const off = (input: Partial<ChangesInput>) =>
      changes({ known: named(), now: clock('10:05'), ...input });

    it('quella in ritardo si riscrive senza nomi, e poi resta com’è', () => {
      const { schedule, remove, planned } = off({ waiting: ids(named()) });
      expect(schedule).toEqual(ten());
      expect(remove).toEqual([]);
      expect(planned).toEqual(ten());
      expect(off({ known: planned, waiting: ids(planned) }).schedule).toEqual([]);
    });

    it('in ritardo ma senza più dosi da prendere si toglie e basta', () => {
      const { schedule, remove } = off({
        waiting: ids(named()),
        days: [day({ supplements: [] })],
      });
      expect([schedule, remove]).toEqual([[], ids(named())]);
    });

    it('quella arrivata si toglie, e conta ancora come arrivata', () => {
      // Anche se non risulta sullo schermo: può essere arrivata proprio adesso.
      for (const shown of [ids(named()), []]) {
        expect(off({ shown })).toEqual({ schedule: [], remove: ids(named()), planned: ten() });
      }
      expect(off({ known: ten(), shown: ids(ten()) }).remove).toEqual([]);
    });

    it('sullo schermo si toglie anche un promemoria che non si ricorda', () => {
      const shown = [...ids(named()), 'altro'];
      expect(off({ known: [], shown }).remove).toEqual(ids(named()));
      expect(off({ known: [], shown, settings: settings({ names: true }) }).remove).toEqual([]);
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

describe('una mattina di modifiche a caso, con Android in ritardo', () => {
  /** Numeri a caso ma sempre gli stessi: un caso che fallisce si ripete. */
  const random = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const hour = (minute: number) =>
    `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  const [START, END] = [9 * 60, 14 * 60];

  /** Torna le dosi perse, quelle doppie e i nomi rimasti, come "minuto: dose". */
  function morning(seed: number): string[] {
    const next = random(seed);
    const pick = (max: number) => Math.floor(next() * max);
    const doses = Array.from({ length: 4 }, (_, index) => ({
      id: `S${index}`,
      minute: START + 5 + 5 * pick(24),
      planned: next() < 0.7,
      marked: false,
      /** Da quando è da prendere a quell'orario, senza interruzioni. */
      since: 0,
    }));
    const today = () =>
      day({
        meals: doses.map(({ minute }, index) => ({
          id: `m${index}`,
          name: `Pasto ${index}`,
          expectedTime: hour(minute),
        })),
        supplements: doses.flatMap(({ id, planned }, index) =>
          planned ? [pill(id, `m${index}`)] : [],
        ),
        marks: doses.flatMap(({ id, marked }, index) => (marked ? [mark(`${id}@m${index}`)] : [])),
      });
    let known: PlannedNotice[] = [];
    const waiting = new Map<string, { notice: PlannedNotice; delay: number }>();
    const shown = new Map<string, PlannedNotice>();
    const arrived = new Map<string, number>();
    let names = false;
    const wrong: string[] = [];
    const refresh = (minute: number, rearm: boolean) => {
      const result = changes({
        days: [today()],
        settings: settings({ names }),
        now: clock(hour(minute)),
        known,
        waiting: [...waiting.keys()],
        shown: [...shown.keys()],
        rearm,
      });
      for (const id of result.remove) {
        waiting.delete(id);
        shown.delete(id);
      }
      for (const notice of result.schedule) {
        // Riscritta già scaduta parte subito (`notificationPorts.ts`).
        const late = notice.at <= clock(hour(minute)).getTime();
        waiting.set(notice.id, { notice, delay: !late && pick(4) === 0 ? pick(60) : 0 });
      }
      const visible = [...waiting.values()].map(({ notice }) => notice).concat(...shown.values());
      if (!names && visible.some(({ body }) => !/^\d+ previst[oi]$/.test(body))) {
        wrong.push(`${seed}, ${hour(minute)}: nomi con la scelta spenta`);
      }
      // Come nel database.
      known = parseNotices(JSON.stringify(result.planned));
    };

    refresh(START, true);
    for (let minute = START; minute < END; minute += 1) {
      for (const [id, { notice, delay }] of waiting) {
        if (clock(hour(minute)).getTime() < notice.at + delay * 60_000) continue;
        waiting.delete(id);
        shown.set(id, notice);
        for (const { doseId, time } of notice.doses) {
          const key = `${doseId} ${time}`;
          arrived.set(key, (arrived.get(key) ?? 0) + 1);
          if (arrived.get(key)! > 1) wrong.push(`${seed}, ${hour(minute)}: ${key} doppia`);
        }
      }
      if (minute < START + 150 && pick(6) === 0) {
        const dose = doses[pick(4)]!;
        const what = pick(5);
        if (what === 0) dose.planned = !dose.planned;
        if (what === 1) dose.marked = !dose.marked;
        if (what === 2) dose.minute = START + 5 + 5 * pick(24);
        if (what < 3) dose.since = minute;
        if (what === 4) names = !names;
        refresh(minute, what === 3);
      }
    }
    for (const [index, { id, minute, planned, marked, since }] of doses.entries()) {
      const key = `${id}@m${index} ${hour(minute)}`;
      if (planned && !marked && since < minute && !arrived.has(key)) wrong.push(`${seed}: ${key} persa`);
    }
    return wrong;
  }

  it('nessuna dose si perde o suona due volte, e a nomi spenti non resta nessun nome', () => {
    expect(Array.from({ length: 300 }, (_, seed) => morning(seed + 1)).flat()).toEqual([]);
  });
});

describe('reminderDay', () => {
  it('il giorno delle dosi, anche per una notifica arrivata dopo mezzanotte', () => {
    const { planned } = changes({
      days: [day({ supplements: [pill('Magnesio', 'bedtime')] })],
      settings: settings({ bedtime: '00:30' }),
    });
    expect(new Date(planned[0]!.at).getDate()).toBe(29);
    expect(reminderDay(planned[0]!.id)).toBe(DAY);
  });

  it('un id che non è di un promemoria non ha un giorno', () => {
    expect(reminderDay('altro')).toBeNull();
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
