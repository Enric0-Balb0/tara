import { describe, expect, it } from 'vitest';

import {
  canMoveStart,
  checkDraft,
  draftKey,
  draftOf,
  newDraft,
  placeKey,
  placeOptions,
  type SavedSupplement,
  type SupplementDraft,
  supplementLines,
  toggled,
} from './supplementDraft';
import type { Schedule, ScheduleVersion } from './supplements';

const TODAY = '2026-12-25';
const MEALS = [
  { id: 'col', name: 'Colazione' },
  { id: 'cena', name: 'Cena' },
];
const TYPES = [
  { id: 'on', name: 'Allenamento' },
  { id: 'off', name: 'Riposo' },
];

const version = (extra: Partial<ScheduleVersion> = {}): ScheduleVersion => ({
  from: '2026-12-01',
  to: null,
  dose: 2.5,
  unit: 'g',
  times: [
    { id: 'd1', moment: 'bedtime', meal: null },
    { id: 'd2', moment: 'meal', meal: 'col' },
  ],
  days: { kind: 'all' },
  ...extra,
});
const saved = (extra: Partial<ScheduleVersion> = {}): SavedSupplement => ({
  name: 'Creatina',
  brand: null,
  kind: 'creatine',
  note: null,
  schedule: { versions: [version(extra)] },
  labelValues: null,
});
const filled = (extra: Partial<SupplementDraft> = {}): SupplementDraft => ({
  ...newDraft({ name: 'Zinco', brand: '', kind: 'zinc', unit: 'tablet' }, TODAY),
  dose: '1',
  places: ['bedtime'],
  ...extra,
});
const check = (extra: Partial<SupplementDraft> = {}, savedEnd: string | null = null) =>
  checkDraft(filled(extra), MEALS, savedEnd, TODAY);

describe('posti', () => {
  it('stanno nell’ordine della giornata, con i pasti dopo il risveglio', () => {
    expect(placeOptions(MEALS).map((option) => option.label)).toEqual([
      'Al risveglio',
      'Colazione',
      'Cena',
      'Prima dell’allenamento',
      'Dopo l’allenamento',
      'Prima di dormire',
    ]);
    expect(placeKey({ moment: 'meal', meal: null })).toBe('meal:');
  });
});

describe('scheda', () => {
  it('nuova non propone nessuna dose e non si salva così', () => {
    const draft = newDraft({ name: 'Zinco', brand: '', kind: 'zinc', unit: 'tablet' }, TODAY);
    expect(draft).toMatchObject({ dose: '', places: [], daysMode: 'all', start: TODAY, end: null });
    expect(checkDraft(draft, MEALS, null, TODAY)).toMatchObject({ ok: false, field: 'dose' });
  });

  it('rilegge un integratore, e salvarlo com’è dà la stessa scelta', () => {
    const one = {
      ...saved({ days: { kind: 'types', ids: ['on'] }, to: '2027-01-31' }),
      brand: 'Marca',
      note: 'con acqua',
      labelValues: { per: 5, values: { creatine_g: 2.5 } },
    };
    const draft = draftOf(one, TODAY, MEALS, TYPES);
    expect(draft).toMatchObject({
      dose: '2,5',
      places: ['bedtime', 'meal:col'],
      daysMode: 'types',
      types: ['on'],
      per: '5',
      values: { creatine_g: '2,5' },
    });
    expect(checkDraft(draft, MEALS, '2027-01-31', TODAY)).toEqual({
      ok: true,
      value: {
        name: 'Creatina',
        brand: 'Marca',
        kind: 'creatine',
        note: 'con acqua',
        labelValues: { per: 5, values: { creatine_g: 2.5 } },
        dose: 2.5,
        unit: 'g',
        places: [
          { moment: 'meal', meal: 'col' },
          { moment: 'bedtime', meal: null },
        ],
        days: { kind: 'types', ids: ['on'] },
        start: '2026-12-01',
        end: '2027-01-31',
      },
    });
  });

  it('toglie pasti e tipi che non ci sono più, e chiede di sceglierli', () => {
    const one = saved({
      times: [{ id: 'd', moment: 'meal', meal: 'via' }],
      days: { kind: 'types', ids: ['via'] },
    });
    const draft = draftOf(one, TODAY, MEALS, TYPES);
    expect(draft).toMatchObject({ places: [], daysMode: 'types', types: [] });
    expect(checkDraft(draft, MEALS, null, TODAY)).toMatchObject({ field: 'places' });
    expect(checkDraft({ ...draft, places: ['wake'] }, MEALS, null, TODAY)).toMatchObject({
      field: 'days',
    });
  });

  it('riapre l’ultima scelta, anche se vale solo da domani', () => {
    const one = saved();
    one.schedule = {
      versions: [version({ to: TODAY }), version({ from: '2026-12-26', dose: 5 })],
    };
    expect(draftOf(one, TODAY, MEALS, TYPES)).toMatchObject({ dose: '5', end: null });
  });

  it('togliere e rimettere una scelta non conta come una modifica', () => {
    const draft = filled({ places: ['wake', 'bedtime'], week: [0, 4], types: ['on', 'off'] });
    const again = { ...draft, places: ['bedtime', 'wake'], week: [4, 0], types: ['off', 'on'] };
    expect(draftKey(again)).toBe(draftKey(draft));
    expect(draftKey({ ...draft, places: ['wake'] })).not.toBe(draftKey(draft));
  });

  it('dice che cosa non va nella dose', () => {
    expect(check({ dose: '' })).toMatchObject({ message: 'Scrivi la dose.' });
    expect(check({ dose: '0,125' })).toMatchObject({
      message: 'La dose è un numero maggiore di zero, con al massimo due decimali.',
    });
  });

  it('senza un programma leggibile parte vuota ma con il suo nome', () => {
    const one = { ...saved(), schedule: { versions: [] } };
    expect(draftOf(one, TODAY, MEALS, TYPES)).toMatchObject({ name: 'Creatina', dose: '' });
  });

  it.each([
    ['name', { name: '  ' }],
    ['dose', { dose: '0' }],
    ['places', { places: ['meal:via'] }],
    ['days', { daysMode: 'week' as const }],
    ['end', { end: '2026-12-24' }],
    ['end', { start: '2027-01-10', end: '2027-01-05' }],
    ['values', { values: { zinc_mg: 'tanto' } }],
    ['values', { values: { zinc_mg: '10' }, per: '' }],
  ])('si ferma su %s', (field, extra) => {
    expect(check(extra)).toMatchObject({ ok: false, field });
  });

  it('accetta una fine già passata solo se era già salvata, e la settimana in ordine', () => {
    expect(check({ start: '2026-12-01', end: '2026-12-20' }, '2026-12-20')).toMatchObject({
      ok: true,
    });
    expect(check({ daysMode: 'week', week: [4, 0] })).toMatchObject({
      value: { days: { kind: 'week', days: [0, 4] } },
    });
    // Senza valori «per» non serve.
    expect(check({ per: '' })).toMatchObject({ value: { labelValues: null } });
  });

  it('l’inizio si sposta solo se non è iniziato', () => {
    expect(canMoveStart(null, TODAY)).toBe(true);
    expect(canMoveStart(saved(), TODAY)).toBe(false);
    expect(canMoveStart(saved({ from: '2027-01-01' }), TODAY)).toBe(true);
  });

  it('una scelta multipla si aggiunge e si toglie', () => {
    expect(toggled([1, 2], 2)).toEqual([1]);
    expect(toggled([1], 2)).toEqual([1, 2]);
  });
});

describe('supplementLines', () => {
  const lines = (schedule: Schedule) => supplementLines(schedule, TODAY, MEALS, TYPES);

  it('racconta dose, posti nell’ordine della giornata, giorni e periodo', () => {
    expect(lines({ versions: [version()] })).toEqual({
      dose: '2,5 g · Colazione, Prima di dormire',
      when: 'Ogni giorno, sempre',
      warning: null,
      stopped: false,
    });
  });

  it('di uno sospeso dice solo quello, senza avvisi', () => {
    expect(
      lines({ versions: [version({ to: '2026-12-20', days: { kind: 'types', ids: ['via'] } })] }),
    ).toMatchObject({ when: 'Ultimo giorno: 20 dicembre', warning: null, stopped: true });
    expect(lines({ versions: [] })).toMatchObject({
      dose: '',
      when: 'Aggiorna l’app per leggere il programma',
    });
  });

  it('avvisa se manca un pasto, che va in fondo', () => {
    const times = [
      { id: 'a', moment: 'meal', meal: 'via' } as const,
      { id: 'b', moment: 'bedtime', meal: null } as const,
    ];
    const result = lines({ versions: [version({ times })] });
    expect(result.dose).toBe('2,5 g · Prima di dormire, Da assegnare');
    expect(result.warning).toContain('pasto');
  });
});
