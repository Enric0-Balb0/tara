import { beforeEach, describe, expect, it } from 'vitest';

import type { DayDose } from '@/domain/supplements';

import { ensureMealSlots } from './diaryStore';
import { archiveMealSlot, renameMealSlot } from './mealSlotsStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import {
  deleteSupplement,
  effectiveDay,
  markedSupplements,
  resumeSupplement,
  saveSupplement,
  setIntake,
  supplement,
  supplementDay,
  type SupplementInput,
  SupplementMissingError,
  supplements,
  suspendSupplement,
  takeAll,
  undoTakeAll,
} from './supplementsStore';
import { setDayType } from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const TODAY = '2026-12-25';
const YESTERDAY = '2026-12-24';
const TOMORROW = '2026-12-26';
const NOW = new Date('2026-12-25T10:00:00.000Z');
const BED = { moment: 'bedtime', meal: null } as const;

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

const input = (extra: Partial<SupplementInput> = {}): SupplementInput => ({
  id: null,
  name: 'Magnesio',
  brand: null,
  kind: 'magnesium',
  note: null,
  labelValues: null,
  dose: 1,
  unit: 'tablet',
  places: [BED],
  days: { kind: 'all' },
  start: '2026-12-01',
  end: null,
  ...extra,
});
const save = (extra: Partial<SupplementInput> = {}, user = USER) =>
  saveSupplement(db, user, input(extra), TODAY, NOW);
const doses = async (date = TODAY, user = USER): Promise<DayDose[]> =>
  (await supplementDay(db, user, date)).groups.flatMap((group) => group.doses);
const statuses = async (date = TODAY) =>
  (await doses(date)).map((dose) => [dose.name, dose.status]);

describe('salvare', () => {
  it('ne crea uno e lo rilegge, con i testi ripuliti', async () => {
    const id = await save({
      name: '  Magnesio ',
      brand: ' ',
      note: ' lontano dal caffè ',
      labelValues: { per: 2, values: { magnesium_mg: 200 } },
    });
    expect(await supplement(db, USER, id)).toMatchObject({
      id,
      name: 'Magnesio',
      brand: null,
      kind: 'magnesium',
      note: 'lontano dal caffè',
      labelValues: { per: 2, values: { magnesium_mg: 200 } },
      schedule: { versions: [{ from: '2026-12-01', to: null, dose: 1 }] },
    });
    await save({ name: 'Creatina' });
    await save({ name: 'Altrui' }, OTHER);
    expect((await supplements(db, USER)).map((s) => s.name)).toEqual(['Creatina', 'Magnesio']);
    expect(await supplement(db, OTHER, id)).toBeNull();
  });

  it('una dose nuova vale da oggi, e ieri resta com’era', async () => {
    const id = await save();
    await save({ id, dose: 2 });
    expect((await doses(YESTERDAY))[0]).toMatchObject({ dose: 1 });
    expect((await doses())[0]).toMatchObject({ dose: 2 });
  });

  it('se oggi è già segnato vale da domani, con la stessa dose da spuntare', async () => {
    const id = await save();
    await takeAll(db, USER, TODAY, NOW);
    await save({ id, dose: 2 });
    expect(await doses()).toMatchObject([{ dose: 1, status: 'taken' }]);
    expect(await doses(TOMORROW)).toMatchObject([{ dose: 2, status: null }]);
    expect((await doses(TOMORROW))[0]!.doseId).toBe((await doses())[0]!.doseId);
  });

  it('una modifica valida da domani resta anche salvando di nuovo solo la nota', async () => {
    const id = await save();
    await takeAll(db, USER, TODAY, NOW);
    await save({ id, dose: 2 });
    await save({ id, dose: 2, note: 'con acqua' });
    expect(await doses()).toMatchObject([{ dose: 1 }]);
    expect(await doses(TOMORROW)).toMatchObject([{ dose: 2 }]);
    expect((await supplement(db, USER, id))!.schedule.versions).toHaveLength(2);
  });

  it('non riscrive un programma che non sa leggere, ma lo elimina', async () => {
    const id = await save();
    const newer = '{"versions":[{"from":"2026-12-01","days":{"kind":"cycle"}}]}';
    await db.runAsync('UPDATE supplement SET schedule = ?', newer);
    await expect(save({ id })).rejects.toThrow('Aggiorna l’app');
    await expect(suspendSupplement(db, USER, id, TODAY, NOW)).rejects.toThrow('Aggiorna l’app');
    expect(await db.getFirstAsync('SELECT schedule FROM supplement')).toEqual({ schedule: newer });
    expect(await doses()).toEqual([]);
    await deleteSupplement(db, USER, id, NOW);
    expect(await supplements(db, USER)).toEqual([]);
  });

  it('dice da quando vale una modifica, per ogni integratore', async () => {
    const id = await save();
    const other = await save({ name: 'Creatina' });
    expect((await markedSupplements(db, USER, TODAY)).size).toBe(0);
    await setIntake(db, USER, TODAY, (await doses())[1]!, 'skipped', NOW);
    expect(await markedSupplements(db, USER, TODAY)).toEqual(new Set([id]));
    expect(await effectiveDay(db, USER, id, TODAY)).toBe(TOMORROW);
    expect(await effectiveDay(db, USER, other, TODAY)).toBe(TODAY);
  });

  it('l’inizio si sposta solo finché non è iniziato', async () => {
    const later = await save({ start: '2027-01-01' });
    await save({ id: later, start: '2027-01-10' });
    expect(await doses('2027-01-05')).toEqual([]);
    expect(await doses('2027-01-10')).toHaveLength(1);
    await deleteSupplement(db, USER, later, NOW);

    const started = await save();
    await save({ id: started, start: '2027-01-10' });
    expect(await doses()).toHaveLength(1);
  });

  it('rifiuta di modificare uno eliminato o di un altro utente', async () => {
    const id = await save();
    await expect(save({ id }, OTHER)).rejects.toThrow(SupplementMissingError);
    await deleteSupplement(db, USER, id, NOW);
    await expect(save({ id })).rejects.toThrow('non è più disponibile');
    await expect(suspendSupplement(db, USER, id, TODAY, NOW)).rejects.toThrow(
      SupplementMissingError,
    );
  });

  it('una scrittura è sempre più recente di quella che sostituisce', async () => {
    const id = await save();
    await db.runAsync("UPDATE supplement SET updated_at = '2026-12-25T12:00:00.000Z'");
    await save({ id, dose: 3 });
    expect(await db.getFirstAsync('SELECT updated_at FROM supplement')).toEqual({
      updated_at: '2026-12-25T12:00:00.001Z',
    });
  });
});

describe('sospendere, riprendere, eliminare', () => {
  it('sospeso non è più previsto da oggi; ripreso torna uguale', async () => {
    const id = await save({ dose: 2 });
    await suspendSupplement(db, USER, id, TODAY, NOW);
    expect(await doses()).toEqual([]);
    expect(await doses(YESTERDAY)).toHaveLength(1);
    expect((await supplementDay(db, USER, TODAY)).visible).toBe(true);
    await resumeSupplement(db, USER, id, TODAY, NOW);
    expect(await doses()).toMatchObject([{ dose: 2 }]);
  });

  it('eliminato, i giorni segnati restano e gli altri si svuotano', async () => {
    const id = await save();
    await takeAll(db, USER, TODAY, NOW);
    await deleteSupplement(db, USER, id, NOW);
    await deleteSupplement(db, USER, id, NOW);
    expect(await statuses()).toEqual([['Magnesio', 'taken']]);
    expect(await supplementDay(db, USER, YESTERDAY)).toEqual({
      groups: [],
      visible: false,
    });
  });
});

describe('la spunta del giorno', () => {
  it('senza integratori la riga non serve', async () => {
    expect(await supplementDay(db, USER, TODAY)).toEqual({
      groups: [],
      visible: false,
    });
  });

  it('«Tutti presi» segna tutto in un colpo, e «Annulla» lo toglie', async () => {
    await save({ places: [BED, { moment: 'wake', meal: null }] });
    await save({ name: 'Creatina' });
    const ids = await takeAll(db, USER, TODAY, NOW);
    expect(ids).toHaveLength(3);
    expect((await doses()).every((dose) => dose.status === 'taken')).toBe(true);
    // Un secondo tocco non aggiunge niente.
    expect(await takeAll(db, USER, TODAY, NOW)).toEqual([]);
    await undoTakeAll(db, USER, ids, NOW);
    expect((await doses()).every((dose) => dose.status === null)).toBe(true);
    // Dopo l'annullamento si può segnare di nuovo.
    expect(await takeAll(db, USER, TODAY, NOW)).toHaveLength(3);
    expect(await statuses(YESTERDAY)).toEqual(
      expect.arrayContaining([
        ['Creatina', null],
        ['Magnesio', null],
      ]),
    );
  });

  it('non tocca ciò che è segnato come non preso, neanche annullando', async () => {
    await save();
    await save({ name: 'Creatina' });
    const [creatine] = await doses();
    await setIntake(db, USER, TODAY, creatine!, 'skipped', NOW);
    const ids = await takeAll(db, USER, TODAY, NOW);
    expect(await statuses()).toEqual([
      ['Creatina', 'skipped'],
      ['Magnesio', 'taken'],
    ]);
    // Cambiata a mano dopo la spunta: l'annullamento la lascia.
    await setIntake(db, USER, TODAY, (await doses())[1]!, 'skipped', NOW);
    await undoTakeAll(db, USER, ids, NOW);
    expect(await statuses()).toEqual([
      ['Creatina', 'skipped'],
      ['Magnesio', 'skipped'],
    ]);
  });

  it('un doppio tocco sulla stessa dose non la raddoppia', async () => {
    await save();
    const [dose] = await doses();
    await Promise.all([
      setIntake(db, USER, TODAY, dose!, 'taken', NOW),
      setIntake(db, USER, TODAY, dose!, 'taken', NOW),
    ]);
    expect(await db.getAllAsync('SELECT status FROM supplement_intake')).toEqual([
      { status: 'taken' },
    ]);
  });

  it('non annulla le spunte di un altro utente', async () => {
    await save({}, OTHER);
    const ids = await takeAll(db, OTHER, TODAY, NOW);
    await undoTakeAll(db, USER, ids, NOW);
    expect((await doses(TODAY, OTHER))[0]!.status).toBe('taken');
  });

  it('segue il pasto rinominato, e archiviato chiede di riassegnarlo', async () => {
    const cena = (await ensureMealSlots(db, USER, NOW)).find((slot) => slot.name === 'Cena')!;
    await save({ places: [{ moment: 'meal', meal: cena.id }] });
    await renameMealSlot(db, USER, cena.id, 'Cena tardi', NOW);
    expect((await doses())[0]!.place).toBe('Cena tardi');
    await archiveMealSlot(db, USER, cena.id, NOW);
    expect((await doses())[0]!.place).toBe('Da assegnare');
  });

  it('segue il tipo del giorno, e la spunta resta se il tipo cambia', async () => {
    const [training, rest] = await trainingAndRest(db, USER, NOW);
    await save({ days: { kind: 'types', ids: [training!.id] } });
    expect(await doses()).toHaveLength(1);
    await setDayType(db, USER, YESTERDAY, rest!.id, NOW);
    expect(await doses(YESTERDAY)).toEqual([]);
    await takeAll(db, USER, TODAY, NOW);
    await setDayType(db, USER, TODAY, rest!.id, NOW);
    expect(await statuses()).toEqual([['Magnesio', 'taken']]);
  });
});

describe('periodo che finisce oggi, già segnato', () => {
  it('si allunga da domani senza cambiare oggi', async () => {
    const id = await save({ end: TODAY });
    await takeAll(db, USER, TODAY, NOW);
    expect(await doses(TOMORROW)).toEqual([]);
    await save({ id, end: '2027-01-31' });
    expect(await doses()).toMatchObject([{ status: 'taken' }]);
    expect(await doses(TOMORROW)).toHaveLength(1);
  });
});
