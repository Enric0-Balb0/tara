import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays } from '@/domain/diary';

import { addEntry, type EntryFood, ensureMealSlots } from './diaryStore';
import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import { copyEntries } from './quickStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { resyncKey } from './sync/syncOutbox';
import { runSync } from './sync/syncEngine';
import {
  addDayType,
  dayTypeFor,
  dayTypesFor,
  deleteDayType,
  ensureDayTypes,
  keepDayType,
  setDayType,
} from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { fakeServer } from './testing/fakeSyncServer';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { readWeekPlan, remapWeekPlan } from './weekPlanSetting';
import { setWeekDay, setWeekEnabled, weekPlan } from './weekPlanStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
/** Lunedì 21 dicembre 2026, a metà giornata. */
const MONDAY = new Date(2026, 11, 21, 12, 30);
const at = (days: number) => new Date(2026, 11, 21 + days, 12, 30);
const TODAY = '2026-12-21';

const RICE: EntryFood = {
  id: 'riso',
  name: 'Riso',
  state: 'raw',
  baseUnit: 'g',
  nutrients: [{ code: 'energy_kcal', amountPer100: 350, provenance: 'reference', confidence: 1 }],
};

let db: SqlDatabase;
let on: string;
let off: string;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
  const [training, rest] = await trainingAndRest(db, USER, MONDAY);
  on = training!.id;
  off = rest!.id;
});

const typeOn = (date: string) => dayTypeFor(db, USER, date);

async function log(date: string) {
  const [slot] = await ensureMealSlots(db, USER, MONDAY);
  await addEntry(db, {
    userId: USER,
    date,
    mealSlotId: slot!.id,
    food: RICE,
    quantity: 80,
    now: MONDAY,
  });
}

/** Riposo il martedì (1) e la domenica (6), Allenamento negli altri giorni. */
async function restOnTuesdayAndSunday(now = MONDAY) {
  await setWeekEnabled(db, USER, true, now);
  await setWeekDay(db, USER, 1, off, now);
  await setWeekDay(db, USER, 6, off, now);
}

const storedValue = async () =>
  (
    await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM user_setting WHERE user_id = ? AND key = 'week_plan'",
      USER,
    )
  )?.value;

const store = (value: string) =>
  db.runAsync(
    "INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'week_plan', ?, 'x')",
    USER,
    value,
  );

describe('tipi di giornata nei giorni della settimana (RF-164)', () => {
  it('spenta di base: ogni giorno è del primo tipo, e non si scrive niente', async () => {
    expect(await weekPlan(db, USER, MONDAY)).toEqual({
      enabled: false,
      used: false,
      days: Array.from({ length: 7 }, () => on),
      today: null,
    });
    expect(await typeOn('2026-12-22')).toBe(on);
    await setWeekEnabled(db, USER, false, MONDAY);
    expect(await storedValue()).toBeUndefined();
  });

  it('accesa, ogni giorno nuovo parte con il tipo del suo giorno', async () => {
    await restOnTuesdayAndSunday();
    expect(await weekPlan(db, USER, MONDAY)).toEqual({
      enabled: true,
      used: true,
      days: [on, off, on, on, on, on, off],
      today: null,
    });
    const week = await Promise.all([0, 1, 2, 3, 4, 5, 6, 8].map((n) => typeOn(addDays(TODAY, n))));
    expect(week).toEqual([on, off, on, on, on, on, off, off]);
    // Prima che si accendesse, il primo tipo.
    expect(await typeOn('2026-12-20')).toBe(on);
    expect(await typeOn('2026-12-15')).toBe(on);
  });

  it('la scelta a mano vince per quel giorno, anche dopo aver cambiato la settimana', async () => {
    await restOnTuesdayAndSunday();
    await setDayType(db, USER, '2026-12-22', on, MONDAY);
    expect(await typeOn('2026-12-22')).toBe(on);
    expect(await typeOn('2026-12-29')).toBe(off);
    await setWeekDay(db, USER, 1, on, MONDAY);
    await setWeekDay(db, USER, 1, off, MONDAY);
    expect(await typeOn('2026-12-22')).toBe(on);
  });

  it('il passato non cambia, neanche nei giorni vuoti: né cambiandola né spegnendola', async () => {
    await restOnTuesdayAndSunday();
    const dates = Array.from({ length: 21 }, (_, n) => addDays('2026-12-14', n));
    const before = await Promise.all(dates.map(typeOn));

    await setWeekDay(db, USER, 6, on, at(14));
    await setWeekDay(db, USER, 2, off, at(14));
    expect(await Promise.all(dates.map(typeOn))).toEqual(before);
    expect(await typeOn(addDays(TODAY, 16))).toBe(off);

    await setWeekEnabled(db, USER, false, at(21));
    expect(await Promise.all(dates.map(typeOn))).toEqual(before);
    expect(await typeOn(addDays(TODAY, 16))).toBe(off);
    expect(await typeOn(addDays(TODAY, 23))).toBe(on);
    // Spenta, ma i giorni di allora la seguono ancora: serve all'avviso di eliminazione.
    expect(await weekPlan(db, USER, at(21))).toMatchObject({ enabled: false, used: true });
  });

  it('riaccesa, riparte dai giorni di prima', async () => {
    await restOnTuesdayAndSunday();
    await setWeekEnabled(db, USER, false, MONDAY);
    expect(await weekPlan(db, USER, MONDAY)).toMatchObject({ enabled: false, used: false });
    expect(await typeOn('2026-12-22')).toBe(on);
    await setWeekEnabled(db, USER, true, at(3));
    expect((await weekPlan(db, USER, at(3))).days).toEqual([on, off, on, on, on, on, off]);
  });

  it('un tipo eliminato vale il primo che resta, e si vede quello', async () => {
    const high = await addDayType(db, USER, 'High', MONDAY);
    await restOnTuesdayAndSunday();
    await setWeekDay(db, USER, 3, high.id, MONDAY);
    await deleteDayType(db, USER, high.id, MONDAY);
    expect((await weekPlan(db, USER, MONDAY)).days[3]).toBe(on);
    expect(await typeOn('2026-12-24')).toBe(on);
    await deleteDayType(db, USER, on, MONDAY);
    expect((await weekPlan(db, USER, MONDAY)).days).toEqual(Array.from({ length: 7 }, () => off));
    expect(await typeOn('2026-12-24')).toBe(off);
  });

  it('un giorno segnato con un tipo poi eliminato segue la settimana', async () => {
    const high = await addDayType(db, USER, 'High', MONDAY);
    await restOnTuesdayAndSunday();
    await setDayType(db, USER, '2026-12-22', high.id, MONDAY);
    await deleteDayType(db, USER, high.id, MONDAY);
    expect(await typeOn('2026-12-22')).toBe(off);
  });

  it('illeggibile vale spenta, e si può riaccendere', async () => {
    await store('{oops');
    expect(await weekPlan(db, USER, MONDAY)).toMatchObject({ enabled: false });
    expect(await typeOn('2026-12-22')).toBe(on);
    await setWeekEnabled(db, USER, true, MONDAY);
    expect((await weekPlan(db, USER, MONDAY)).enabled).toBe(true);
  });

  it('non accetta il tipo di un altro utente, né un giorno a settimana spenta', async () => {
    await setWeekDay(db, USER, 1, off, MONDAY);
    expect(await storedValue()).toBeUndefined();
    const [theirs] = await ensureDayTypes(db, OTHER, MONDAY);
    await setWeekEnabled(db, USER, true, MONDAY);
    await setWeekDay(db, USER, 1, theirs!.id, MONDAY);
    expect((await weekPlan(db, USER, MONDAY)).days[1]).toBe(on);
    // La settimana di un utente non tocca l'altro.
    expect((await weekPlan(db, OTHER, MONDAY)).enabled).toBe(false);
    expect(await dayTypeFor(db, OTHER, '2026-12-22')).toBe(theirs!.id);
  });

  it('una modifica che non cambia niente non riscrive la riga', async () => {
    await restOnTuesdayAndSunday();
    await setWeekEnabled(db, USER, true, at(1));
    await setWeekDay(db, USER, 1, off, at(1));
    const row = await db.getFirstAsync<{ updated_at: string }>(
      "SELECT updated_at FROM user_setting WHERE key = 'week_plan'",
    );
    expect(row?.updated_at).toBe(MONDAY.toISOString());
    expect((await readWeekPlan(db, USER)).versions).toHaveLength(1);
  });

  it('senza tipi (prima del ripristino) non scrive niente', async () => {
    await setWeekEnabled(db, OTHER, true, MONDAY);
    expect(await db.getFirstAsync('SELECT 1 FROM user_setting')).toBeNull();
  });
});

describe('campi scritti da una versione futura', () => {
  it('restano dopo una modifica e dopo il cambio degli id al ripristino', async () => {
    const days = Array.from({ length: 7 }, () => on);
    await store(
      JSON.stringify({
        v: 2,
        versions: [{ from: '2026-12-01', days, note: 'x' }],
        cycle: { n: 4 },
      }),
    );
    await setWeekDay(db, USER, 1, off, MONDAY);
    expect(await remapWeekPlan(db, USER, new Map([[off, 'srv-off']]))).toBe(true);
    expect(JSON.parse((await storedValue())!)).toEqual({
      v: 2,
      cycle: { n: 4 },
      versions: [
        { from: '2026-12-01', days, note: 'x' },
        { from: TODAY, days: [on, 'srv-off', on, on, on, on, on] },
      ],
      last: null,
    });
  });
});

describe('oggi già iniziato', () => {
  it('con delle voci il tipo di oggi resta, anche se Oggi non l’aveva ancora fissato', async () => {
    await log(TODAY);
    await setWeekEnabled(db, USER, true, MONDAY);
    await setWeekDay(db, USER, 0, off, MONDAY);
    expect(await typeOn(TODAY)).toBe(on);
    expect(await weekPlan(db, USER, MONDAY)).toMatchObject({
      today: { typeId: on, hasEntries: true },
    });
    expect(await typeOn(addDays(TODAY, 7))).toBe(off);
    // Tornato uguale, non c'è niente da dire.
    await setWeekDay(db, USER, 0, on, MONDAY);
    expect((await weekPlan(db, USER, MONDAY)).today).toBeNull();
  });

  it('anche spegnendola', async () => {
    await setWeekEnabled(db, USER, true, MONDAY);
    await setWeekDay(db, USER, 0, off, MONDAY);
    await log(TODAY);
    await setWeekEnabled(db, USER, false, MONDAY);
    expect(await typeOn(TODAY)).toBe(off);
    expect((await weekPlan(db, USER, MONDAY)).today).toEqual({ typeId: off, hasEntries: true });
  });

  it('senza voci segue subito la settimana, salvo una scelta a mano', async () => {
    await setWeekEnabled(db, USER, true, MONDAY);
    await setWeekDay(db, USER, 0, off, MONDAY);
    expect(await typeOn(TODAY)).toBe(off);
    await setDayType(db, USER, TODAY, on, MONDAY);
    expect((await weekPlan(db, USER, MONDAY)).today).toEqual({ typeId: on, hasEntries: false });
  });
});

describe('la riga è un’impostazione come le altre (RNF-03, RNF-09)', () => {
  const sync = (server: ReturnType<typeof fakeServer>, now = MONDAY) =>
    runSync(db, {
      userId: USER,
      getToken: async () => 'tok',
      apiUrl: 'http://api.test',
      now: () => now,
      fetch: server.fetch,
    });

  it('parte con la sincronizzazione, a ogni modifica, e resta dopo un pull completo', async () => {
    const server = fakeServer();
    await restOnTuesdayAndSunday();
    expect(await sync(server)).toMatchObject({ kind: 'ok', pending: 0, rejected: 0 });
    expect(server.live('user_setting')).toMatchObject([
      { key: 'week_plan', value: await storedValue() },
    ]);
    await setWeekEnabled(db, USER, false, at(1));
    // Pull completo, come dopo tombstone purgati: toglie ciò che il server non ha.
    await db.runAsync('INSERT INTO sync_state (key, value) VALUES (?, ?)', resyncKey(USER), '1');
    const value = await storedValue();
    expect(await sync(server, at(60))).toMatchObject({ kind: 'ok', pending: 0 });
    expect(server.live('user_setting')).toMatchObject([{ value }]);
    expect(await storedValue()).toBe(value);
  });

  it('è nell’export, e se ne va con la pulizia del telefono e dell’account', async () => {
    await restOnTuesdayAndSunday();
    const { tables } = await exportPersonalData(db, USER, MONDAY);
    expect(tables.user_setting).toMatchObject([{ key: 'week_plan', value: await storedValue() }]);
    expect(tables.day_type?.map((row) => row.id)).toEqual(expect.arrayContaining([on, off]));
    await wipePersonalData(db, USER);
    expect(await storedValue()).toBeUndefined();
    expect(
      await db.getFirstAsync("SELECT 1 FROM sync_outbox WHERE table_name = 'user_setting'"),
    ).toBeNull();
  });
});

describe('con il diario', () => {
  it('keepDayType fissa il tipo della settimana: spegnerla dopo non lo cambia', async () => {
    await restOnTuesdayAndSunday();
    await keepDayType(db, USER, '2026-12-22', at(1));
    await setWeekEnabled(db, USER, false, at(1));
    expect(await typeOn('2026-12-22')).toBe(off);
    expect(await typeOn('2026-12-29')).toBe(on);
  });

  it('copiare la giornata precedente non cambia il tipo del giorno', async () => {
    await restOnTuesdayAndSunday();
    await log(TODAY);
    await keepDayType(db, USER, TODAY, MONDAY);
    await copyEntries(db, {
      userId: USER,
      fromDate: TODAY,
      toDate: '2026-12-22',
      now: at(1),
    });
    await keepDayType(db, USER, '2026-12-22', at(1));
    expect(await typeOn(TODAY)).toBe(on);
    expect(await typeOn('2026-12-22')).toBe(off);
  });
});

describe('dayTypesFor: il tipo di più giorni insieme', () => {
  it('dà per ogni giorno quello di `dayTypeFor`, con tre letture', async () => {
    await restOnTuesdayAndSunday(at(-10));
    await setDayType(db, USER, addDays(TODAY, -3), off, MONDAY);
    await setWeekDay(db, USER, 1, on, at(-2));
    const gone = await addDayType(db, USER, 'Ricarica', MONDAY);
    await setDayType(db, USER, addDays(TODAY, -6), gone.id, MONDAY);
    await deleteDayType(db, USER, gone.id, MONDAY);
    await setDayType(db, OTHER, addDays(TODAY, -4), (await trainingAndRest(db, OTHER, MONDAY))[1]!.id, MONDAY);

    const dates = Array.from({ length: 21 }, (_, index) => addDays(TODAY, index - 18));
    const spies = [vi.spyOn(db, 'getAllAsync'), vi.spyOn(db, 'getFirstAsync')];
    const types = await dayTypesFor(db, USER, dates);
    expect(spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(3);
    for (const date of dates) expect(types[date], date).toBe(await typeOn(date));
    expect(new Set(Object.values(types))).toEqual(new Set([on, off]));
  });
});
