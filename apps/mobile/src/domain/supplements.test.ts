import { describe, expect, it } from 'vitest';

import {
  type DayInput,
  dayDoses,
  type DayRule,
  daysText,
  daySummary,
  doseText,
  editSchedule,
  type Intake,
  keepTimeIds,
  lastChoice,
  mapSchedule,
  type Mark,
  nextStatus,
  NO_SCHEDULE,
  parseDose,
  parseSchedule,
  periodText,
  placeName,
  readSchedule,
  resumeSchedule,
  type Schedule,
  scheduleTypes,
  scheduleWarning,
  shortDate,
  startIsOpen,
  supplementState,
  suspendSchedule,
  UNASSIGNED,
  versionOn,
} from './supplements';

const TODAY = '2026-12-25';
const EVERY: DayRule = { kind: 'all' };
const BED = { id: 'd-bed', moment: 'bedtime', meal: null } as const;
const BREAKFAST = { id: 'd-col', moment: 'meal', meal: 'colazione' } as const;
const DINNER = { id: 'd-cena', moment: 'meal', meal: 'cena' } as const;
const PRE = { id: 'd-pre', moment: 'pre_workout', meal: null } as const;

const intake = (extra: Partial<Intake> = {}): Intake => ({
  dose: 1,
  unit: 'capsule',
  times: [BED],
  days: EVERY,
  ...extra,
});
const since = (from: string, to: string | null = null, extra: Partial<Intake> = {}): Schedule => ({
  versions: [{ ...intake(extra), from, to }],
});
const MEALS = [
  { id: 'colazione', name: 'Colazione' },
  { id: 'cena', name: 'Cena' },
];
const day = (extra: Partial<DayInput>): DayInput => ({
  date: TODAY,
  dayTypeId: 'on',
  meals: MEALS,
  supplements: [],
  marks: [],
  ...extra,
});
const mark = (doseId: string, extra: Partial<Mark> = {}): Mark => ({
  id: `m-${doseId}`,
  supplementId: 's',
  doseId,
  status: 'taken',
  name: 'Magnesio',
  place: 'Cena',
  dose: 1,
  unit: 'capsule',
  ...extra,
});

describe('parseSchedule', () => {
  it('rilegge ciò che si salva, in ordine di data, e tiene i campi che non conosce', () => {
    const stored = {
      extra: 1,
      versions: [
        { ...since('2026-12-20').versions[0], cycle: 3 },
        { ...since('2026-12-01', '2026-12-10').versions[0] },
      ],
    };
    const parsed = parseSchedule(JSON.stringify(stored));
    expect(parsed.versions.map((version) => version.from)).toEqual(['2026-12-01', '2026-12-20']);
    expect(JSON.parse(JSON.stringify(parsed))).toMatchObject({
      extra: 1,
      versions: [{}, { cycle: 3 }],
    });
  });

  it.each([
    ['non JSON', '{'],
    ['senza versioni', '{}'],
    ['data sbagliata', JSON.stringify({ versions: [{ ...since('ieri').versions[0] }] })],
    ['fine sbagliata', JSON.stringify({ versions: [{ ...since(TODAY).versions[0], to: 5 }] })],
    ['dose zero', JSON.stringify({ versions: [{ ...since(TODAY).versions[0], dose: 0 }] })],
    [
      'momenti assenti',
      JSON.stringify({
        versions: [{ ...since(TODAY).versions[0], times: null }],
      }),
    ],
    [
      'momento senza id',
      JSON.stringify({
        versions: [{ ...since(TODAY).versions[0], times: [{}] }],
      }),
    ],
    [
      'giorni assenti',
      JSON.stringify({
        versions: [{ ...since(TODAY).versions[0], days: null }],
      }),
    ],
    ['versione assente', JSON.stringify({ versions: [null] })],
  ])('illeggibile vale vuoto: %s', (_, text) => {
    expect(parseSchedule(text)).toEqual(NO_SCHEDULE);
    expect(readSchedule(text)).toBeNull();
  });

  it('un momento di un’app più recente finisce tra quelli da assegnare', () => {
    const text = JSON.stringify({
      versions: [
        {
          ...since(TODAY).versions[0],
          times: [{ id: 'x', moment: 'lunch_break', meal: 'cena' }],
        },
      ],
    });
    const time = parseSchedule(text).versions[0]!.times[0]!;
    expect(placeName(time, MEALS)).toBe(UNASSIGNED);
  });

  it('legge i giorni della settimana e i tipi, senza i valori sbagliati', () => {
    const read = (days: unknown) =>
      parseSchedule(JSON.stringify({ versions: [{ ...since(TODAY).versions[0], days }] }))
        .versions[0]?.days;
    expect(read({ kind: 'week', days: [0, 'x', 3] })).toEqual({
      kind: 'week',
      days: [0, 3],
    });
    expect(read({ kind: 'types', ids: ['on', 4] })).toEqual({
      kind: 'types',
      ids: ['on'],
    });
  });
});

describe('versione in vigore', () => {
  const plan: Schedule = {
    versions: [
      { ...intake(), from: '2026-12-01', to: null },
      { ...intake({ dose: 2 }), from: '2026-12-20', to: '2026-12-31' },
    ],
  };

  it('vale l’ultima cominciata, fino alla sua fine compresa', () => {
    expect(versionOn(plan, '2026-11-30')).toBeNull();
    expect(versionOn(plan, '2026-12-19')?.dose).toBe(1);
    expect(versionOn(plan, '2026-12-20')?.dose).toBe(2);
    expect(versionOn(plan, '2026-12-31')?.dose).toBe(2);
    // La prima non riprende quando la seconda finisce.
    expect(versionOn(plan, '2027-01-01')).toBeNull();
  });

  it('stato e versione da mostrare', () => {
    expect(supplementState(plan, TODAY)).toBe('active');
    expect(supplementState(plan, '2026-11-01')).toBe('upcoming');
    expect(supplementState(plan, '2027-02-01')).toBe('stopped');
    expect(supplementState(NO_SCHEDULE, TODAY)).toBe('stopped');
    // La scheda e la pagina mostrano sempre l'ultima scelta, anche se vale da domani.
    expect(lastChoice(plan)?.dose).toBe(2);
    expect(lastChoice(NO_SCHEDULE)).toBeNull();
    expect(startIsOpen(plan, '2026-11-30')).toBe(true);
    expect(startIsOpen(plan, '2026-12-01')).toBe(false);
  });
});

describe('modifica, sospensione, ripresa', () => {
  it('la dose nuova vale da oggi e i giorni prima restano', () => {
    const next = editSchedule(since('2026-12-01'), TODAY, intake({ dose: 3 }), null);
    expect(versionOn(next, '2026-12-24')?.dose).toBe(1);
    expect(versionOn(next, TODAY)?.dose).toBe(3);
    // Due modifiche nello stesso giorno correggono la stessa versione.
    expect(editSchedule(next, TODAY, intake({ dose: 4 }), null).versions).toHaveLength(2);
  });

  it('salvare senza cambiare niente non allunga la storia', () => {
    const plan = since('2026-12-01');
    expect(editSchedule(plan, TODAY, intake(), null)).toBe(plan);
    expect(editSchedule(plan, TODAY, intake(), '2027-01-31')).not.toBe(plan);
  });

  it('riconosce la stessa scelta anche con i campi riordinati dal server', () => {
    const plan = parseSchedule(
      `{"versions":[{"to":null,"days":{"kind":"all"},"dose":1,"from":"2026-12-01","unit":"capsule",
        "times":[{"id":"d-bed","meal":null,"moment":"bedtime"}]}]}`,
    );
    expect(editSchedule(plan, TODAY, intake(), null)).toBe(plan);
  });

  it('spostare un inizio ancora futuro non lascia la versione di prima', () => {
    const plan = since('2027-01-01');
    const next = editSchedule(plan, TODAY, intake(), null, '2027-01-10');
    expect(next.versions.map((version) => version.from)).toEqual(['2027-01-10']);
    const sooner = editSchedule(plan, TODAY, intake(), null, '2026-12-28');
    expect(sooner.versions.map((version) => version.from)).toEqual(['2026-12-28']);
  });

  it('sospendere ferma da quel giorno e tiene la configurazione per riprendere', () => {
    const stopped = suspendSchedule(since('2026-12-01', null, { dose: 2 }), TODAY);
    expect(versionOn(stopped, '2026-12-24')?.dose).toBe(2);
    expect(versionOn(stopped, TODAY)).toBeNull();
    expect(periodText(stopped, TODAY)).toBe('Ultimo giorno: 24 dicembre');

    const again = resumeSchedule(stopped, '2026-12-28');
    expect(versionOn(again, '2026-12-27')).toBeNull();
    expect(versionOn(again, '2026-12-28')).toMatchObject({
      dose: 2,
      to: null,
      times: [BED],
    });
    expect(resumeSchedule(NO_SCHEDULE, TODAY)).toBe(NO_SCHEDULE);
  });

  it('sospeso lo stesso giorno, o prima di cominciare, non è mai stato in vigore', () => {
    for (const plan of [since(TODAY), since('2027-01-01')]) {
      const stopped = suspendSchedule(plan, TODAY);
      expect(supplementState(stopped, TODAY)).toBe('stopped');
      expect(supplementState(stopped, '2027-02-01')).toBe('stopped');
      expect(periodText(stopped, TODAY)).toBe('Sospeso');
      expect(resumeSchedule(stopped, TODAY).versions).toHaveLength(1);
    }
  });

  it('risalvare l’ultima scelta non tocca il programma, neanche se vale da domani o è finito', () => {
    const changed = editSchedule(since('2026-12-01'), '2026-12-26', intake({ dose: 2 }), null);
    expect(editSchedule(changed, '2026-12-26', intake({ dose: 2 }), null)).toBe(changed);
    expect(editSchedule(changed, TODAY, intake({ dose: 2 }), null)).toBe(changed);
    const over = since('2026-12-01', '2026-12-10');
    expect(editSchedule(over, TODAY, intake(), '2026-12-10')).toBe(over);
  });

  it('sospendere tiene la scelta più recente, anche se non era ancora in vigore', () => {
    const changed = editSchedule(since('2026-12-01'), '2026-12-26', intake({ dose: 2 }), null);
    const stopped = suspendSchedule(changed, TODAY);
    expect(versionOn(stopped, '2026-12-24')?.dose).toBe(1);
    for (const day of [TODAY, '2026-12-26', '2027-03-01'])
      expect(versionOn(stopped, day)).toBeNull();
    expect(versionOn(resumeSchedule(stopped, TODAY), TODAY)).toMatchObject({ dose: 2, to: null });
  });

  it('ripreso prima di cominciare, tiene l’inizio scelto', () => {
    const again = resumeSchedule(suspendSchedule(since('2027-02-01'), TODAY), TODAY);
    expect(again.versions).toMatchObject([{ from: '2027-02-01', to: null }]);
    expect(supplementState(again, TODAY)).toBe('upcoming');
  });

  it('sospeso con oggi già segnato, da domani risulta fermo', () => {
    const stopped = suspendSchedule(since('2026-12-01'), '2026-12-26');
    expect(versionOn(stopped, TODAY)).not.toBeNull();
    expect(supplementState(stopped, '2026-12-26')).toBe('stopped');
    expect(periodText(stopped, '2026-12-26')).toBe('Ultimo giorno: 25 dicembre');
    expect(periodText(resumeSchedule(stopped, '2026-12-26'), '2026-12-26')).toBe('sempre');
  });

  it('sospendere non allunga un periodo già finito', () => {
    const over = since('2026-12-01', '2026-12-10');
    expect(suspendSchedule(over, TODAY).versions[0]!.to).toBe('2026-12-10');
  });

  it('lo stesso posto tiene il suo id, anche se era stato tolto', () => {
    let count = 0;
    const id = () => `new-${++count}`;
    const plan = editSchedule(
      since('2026-12-01', null, { times: [BREAKFAST, BED] }),
      TODAY,
      intake(),
      null,
    );
    expect(
      keepTimeIds(
        plan,
        [
          { moment: 'meal', meal: 'colazione' },
          { moment: 'wake', meal: null },
          { moment: 'bedtime', meal: null },
        ],
        id,
      ),
    ).toEqual([BREAKFAST, { id: 'new-1', moment: 'wake', meal: null }, BED]);
  });
});

describe('dayDoses', () => {
  const supplement = (id: string, name: string, schedule: Schedule) => ({
    id,
    name,
    schedule,
  });

  it('mette le dosi in ordine di giornata, con i pasti nel loro ordine', () => {
    const groups = dayDoses(
      day({
        supplements: [
          supplement('m', 'Magnesio', since('2026-12-01', null, { times: [BED] })),
          supplement('o', 'Omega 3', since('2026-12-01', null, { times: [DINNER, BREAKFAST] })),
          supplement(
            'd',
            'Vitamina D',
            since('2026-12-01', null, {
              times: [{ ...BREAKFAST, id: 'd-vit' }],
            }),
          ),
          supplement('c', 'Creatina', since('2026-12-01', null, { times: [PRE] })),
          supplement(
            'w',
            'Ferro',
            since('2026-12-01', null, {
              times: [{ id: 'd-w', moment: 'wake', meal: null }],
            }),
          ),
          supplement(
            'x',
            'Zinco',
            since('2026-12-01', null, {
              times: [{ id: 'd-x', moment: 'meal', meal: 'via' }],
            }),
          ),
        ],
      }),
    );
    expect(groups.map((group) => [group.place, group.doses.map((dose) => dose.name)])).toEqual([
      ['Al risveglio', ['Ferro']],
      ['Colazione', ['Omega 3', 'Vitamina D']],
      ['Cena', ['Omega 3']],
      ['Prima dell’allenamento', ['Creatina']],
      ['Prima di dormire', ['Magnesio']],
      [UNASSIGNED, ['Zinco']],
    ]);
  });

  it('segue i giorni della settimana e il tipo di giornata', () => {
    const only = (days: DayRule, extra: Partial<DayInput> = {}) =>
      dayDoses(
        day({
          supplements: [supplement('m', 'M', since('2026-12-01', null, { days }))],
          ...extra,
        }),
      ).length;
    // Il 25 dicembre 2026 è venerdì.
    expect(only({ kind: 'week', days: [4] })).toBe(1);
    expect(only({ kind: 'week', days: [0, 5] })).toBe(0);
    expect(only({ kind: 'types', ids: ['on'] })).toBe(1);
    expect(only({ kind: 'types', ids: ['on'] }, { dayTypeId: 'off' })).toBe(0);
    expect(only({ kind: 'types', ids: ['on'] }, { dayTypeId: undefined })).toBe(0);
  });

  it('una dose segnata mostra la copia di allora con il pasto di adesso', () => {
    const groups = dayDoses(
      day({
        meals: [{ id: 'cena', name: 'Cena tardi' }],
        supplements: [
          supplement(
            's',
            'Magnesio nuovo',
            since('2026-12-01', null, { dose: 3, times: [DINNER] }),
          ),
        ],
        marks: [mark('d-cena', { dose: 1 })],
      }),
    );
    expect(groups).toEqual([
      {
        place: 'Cena tardi',
        doses: [
          {
            doseId: 'd-cena',
            supplementId: 's',
            name: 'Magnesio',
            dose: 1,
            unit: 'capsule',
            place: 'Cena tardi',
            status: 'taken',
          },
        ],
      },
    ]);
  });

  it('una dose segnata resta anche se non è più prevista o il pasto non c’è più', () => {
    const gone = dayDoses(day({ marks: [mark('d-via', { place: 'Merenda' })] }));
    expect(gone.map((group) => group.place)).toEqual(['Merenda']);
    const archived = dayDoses(
      day({
        meals: [],
        supplements: [supplement('s', 'Magnesio', since('2026-12-01', null, { times: [DINNER] }))],
        marks: [mark('d-cena')],
      }),
    );
    expect(archived.map((group) => group.place)).toEqual(['Cena']);
  });
});

describe('daySummary', () => {
  const groups = (...statuses: (Mark['status'] | null)[]) => [
    {
      place: 'Cena',
      doses: statuses.map((status, index) => ({
        doseId: `d${index}`,
        supplementId: 's',
        name: 'M',
        dose: 1,
        unit: 'g',
        place: 'Cena',
        status,
      })),
    },
  ];
  it.each([
    [[], 'Nessuno previsto', null],
    [[null], '1 previsto', 'Tutti presi'],
    [[null, null], '2 previsti', 'Tutti presi'],
    [['taken', null], '1 di 2 presi', 'Tutti presi'],
    [['taken', 'skipped', null], '1 di 3 presi', 'Segna gli altri'],
    [['taken', 'skipped'], '1 di 2 presi', null],
    [['taken'], '1 di 1 preso', null],
  ] as const)('%j → %s', (statuses, text, action) => {
    expect(daySummary(groups(...statuses), false)).toMatchObject({
      text,
      action,
    });
  });

  it('un giorno futuro si guarda ma non si segna', () => {
    expect(daySummary(groups(null), true)).toMatchObject({
      text: '1 previsto',
      action: null,
    });
  });

  it('un tocco alterna presa e non presa, partendo da presa', () => {
    expect([null, 'taken', 'skipped'].map((s) => nextStatus(s as Mark['status'] | null))).toEqual([
      'taken',
      'skipped',
      'taken',
    ]);
  });
});

describe('testi', () => {
  it('dose e unità', () => {
    expect(doseText(1, 'capsule')).toBe('1 capsula');
    expect(doseText(2, 'tablet')).toBe('2 compresse');
    expect(doseText(1.5, 'scoop')).toBe('1,5 misurini');
    expect(doseText(2.25, 'g')).toBe('2,25 g');
    expect(doseText(100, 'mg')).toBe('100 mg');
    expect(doseText(2, 'fiala')).toBe('2 fiala');
  });

  it('legge una dose con la virgola o il punto, mai zero', () => {
    expect(['5', '2,5', ' 0.25 '].map(parseDose)).toEqual([5, 2.5, 0.25]);
    expect(['', '0', '0,00', '-1', '1,234', 'due', '1,'].map(parseDose)).toEqual(
      Array(7).fill(null),
    );
  });

  it('giorni', () => {
    const types = [
      { id: 'on', name: 'Allenamento' },
      { id: 'off', name: 'Riposo' },
    ];
    expect(daysText(EVERY, types)).toBe('Ogni giorno');
    expect(daysText({ kind: 'week', days: [3, 0] }, types)).toBe('Lunedì e giovedì');
    expect(daysText({ kind: 'week', days: [4, 0, 2, 0] }, types)).toBe(
      'Lunedì, mercoledì e venerdì',
    );
    expect(daysText({ kind: 'week', days: [0, 1, 2, 3, 4, 5, 6] }, types)).toBe('Ogni giorno');
    expect(daysText({ kind: 'week', days: [] }, types)).toBe('Nessun giorno scelto');
    expect(daysText({ kind: 'types', ids: ['on'] }, types)).toBe('Solo Allenamento');
    expect(daysText({ kind: 'types', ids: ['via'] }, types)).toBe('Nessun giorno scelto');
  });

  it('periodo', () => {
    expect(periodText(since('2026-12-01'), TODAY)).toBe('sempre');
    expect(periodText(since('2026-12-01', '2027-01-31'), TODAY)).toBe('fino al 31 gennaio 2027');
    expect(periodText(since('2026-12-28'), TODAY)).toBe('dal 28 dicembre');
    expect(periodText(since('2026-12-28', '2026-12-30'), TODAY)).toBe(
      'dal 28 dicembre al 30 dicembre',
    );
    expect(periodText(NO_SCHEDULE, TODAY)).toBe('Aggiorna l’app per leggere il programma');
    expect(shortDate('2026-01-05', TODAY)).toBe('5 gennaio');
  });

  it('avvisa se un tipo o un pasto scelto non c’è più, anche se ne restano altri', () => {
    const types = [{ id: 'on' }];
    expect(scheduleWarning(intake(), MEALS, types)).toBeNull();
    expect(scheduleWarning(intake({ times: [DINNER] }), MEALS, types)).toBeNull();
    expect(scheduleWarning(intake({ times: [DINNER] }), [], types)).toContain('pasto');
    expect(
      scheduleWarning(intake({ days: { kind: 'types', ids: ['via'] } }), MEALS, types),
    ).toContain('tipo');
    expect(
      scheduleWarning(intake({ days: { kind: 'types', ids: ['via', 'on'] } }), MEALS, types),
    ).toContain('tipo');
  });
});

describe('ripristino', () => {
  it('cambia gli id di pasti e tipi in tutta la storia, e lascia gli altri', () => {
    const plan: Schedule = {
      versions: [
        {
          ...intake({
            times: [BREAKFAST, BED],
            days: { kind: 'types', ids: ['on', 'off'] },
          }),
          from: '2026-12-01',
          to: null,
        },
        {
          ...intake({ times: [DINNER], days: { kind: 'types', ids: ['on'] } }),
          from: TODAY,
          to: null,
        },
      ],
    };
    expect(scheduleTypes(plan)).toEqual(new Set(['on', 'off']));
    const mapped = mapSchedule(
      plan,
      new Map([
        ['colazione', 'C'],
        ['on', 'ON'],
      ]),
    );
    expect(mapped.versions[0]).toMatchObject({
      times: [{ id: 'd-col', meal: 'C' }, { meal: null }],
      days: { ids: ['ON', 'off'] },
    });
    expect(mapped.versions[1]).toMatchObject({
      times: [{ meal: 'cena' }],
      days: { ids: ['ON'] },
    });
  });
});
