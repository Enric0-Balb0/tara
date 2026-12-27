import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { newId } from '@/domain/ids';

import { grantConsent } from '../account/consentStore';
import { addEntry, type EntryFood, ensureMealSlots } from '../diaryStore';
import { addMealSlot } from '../mealSlotsStore';
import { addPlanItem, deletePlanItem } from '../planStore';
import { wipePersonalData } from '../account/privacyStore';
import { initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import type { Change } from './syncApi';
import { applyRows, withApplying } from './syncApply';
import { runSync, type SyncContext, type SyncOutcome } from './syncEngine';
import { pendingCount, rejectedCount } from './syncOutbox';
import {
  initialPullDone,
  mergeByName,
  restoreThenDefaults,
  settleDayTypes,
} from './syncRestore';
import {
  addDayType,
  type DayType,
  dayTypeFor,
  deleteDayType,
  ensureDayTypes,
  keepDayType,
  renameDayType,
  setDayType,
  setTarget,
} from '../targetsStore';
import { legacyDayTypes, trainingAndRest } from '../testing/dayTypes';
import { type FakeServer, fakeServer } from '../testing/fakeSyncServer';
import { openTestDatabase } from '../testing/nodeDatabase';
import {
  saveSupplement,
  type SupplementInput,
  supplementDay,
  supplements,
} from '../supplementsStore';
import { setWaterTarget } from '../waterStore';
import { setWeekDay, setWeekEnabled } from '../weekPlanStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NIL_DEVICE = '00000000-0000-0000-0000-000000000000';
const NOW = new Date('2026-12-05T10:00:00.000Z');
const T1 = '2026-12-01T09:00:00.000Z';
const DAY = '2026-12-05';
const SLOT_NAMES = ['Colazione', 'Spuntino', 'Pranzo', 'Merenda', 'Cena'];

const OATS: EntryFood = {
  id: 'f-oats',
  name: 'Fiocchi di avena',
  state: 'raw',
  baseUnit: 'g',
  nutrients: [{ code: 'energy_kcal', amountPer100: 372, provenance: 'ciqual', confidence: 1 }],
};

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

afterEach(() => {
  vi.useRealTimers();
});

function context(server: FakeServer, overrides: Partial<SyncContext> = {}): SyncContext {
  return {
    userId: USER,
    getToken: async () => 'tok',
    apiUrl: 'http://api.test',
    now: () => NOW,
    fetch: server.fetch,
    ...overrides,
  };
}

const serverSlot = (id: string, name: string, position: number, user = USER) => ({
  id,
  user_id: user,
  name,
  position,
  expected_time: null,
  updated_at: T1,
  deleted_at: null,
  archived_at: null,
});

const serverType = (id: string, name: string, position: number, user = USER) => ({
  id,
  user_id: user,
  name,
  position,
  updated_at: T1,
  deleted_at: null,
});

const serverEntry = (id: string, slotId: string, user = USER) => ({
  id,
  user_id: user,
  date: DAY,
  meal_slot_id: slotId,
  food_id: 'f-rice',
  food_name: 'Riso',
  food_state: 'raw',
  quantity: 80,
  unit: 'g',
  nutrients_snapshot: { energy_kcal: 360 },
  created_at: T1,
  updated_at: T1,
  deleted_at: null,
  plan_item_id: null,
});

/** Il server con i cinque pasti e i due tipi di un altro telefono dell'utente. */
function serverWithDefaults(server: FakeServer, user = USER) {
  SLOT_NAMES.forEach((name, position) =>
    server.put('meal_slot', serverSlot(`srv-${user}-slot-${position}`, name, position, user)),
  );
  server.put('day_type', serverType(`srv-${user}-type-0`, 'Allenamento', 0, user));
  server.put('day_type', serverType(`srv-${user}-type-1`, 'Riposo', 1, user));
}

const slotId = (position: number, user = USER) => `srv-${user}-slot-${position}`;

/** I predefiniti creati senza rete: l'attesa del primo pull è finita in `offline`. */
async function offlineDefaults(user = USER) {
  expect(await restoreThenDefaults(db, user, async () => failedOffline)).toBe('offline');
  return {
    slots: await ensureMealSlots(db, user, NOW),
    types: await ensureDayTypes(db, user, NOW),
  };
}

const failedOffline: SyncOutcome = { kind: 'failed', reason: 'offline' };

async function activeSlots(user = USER) {
  return db.getAllAsync<{ id: string; name: string }>(
    `SELECT id, name FROM meal_slot WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY position, id`,
    user,
  );
}

async function entrySlots(user = USER) {
  const rows = await db.getAllAsync<{ id: string; meal_slot_id: string }>(
    'SELECT id, meal_slot_id FROM diary_entry WHERE user_id = ? AND deleted_at IS NULL ORDER BY id',
    user,
  );
  return Object.fromEntries(rows.map((row) => [row.id, row.meal_slot_id]));
}

async function queued(table: string, user = USER) {
  const rows = await db.getAllAsync<{ row_key: string }>(
    `SELECT row_key FROM sync_outbox WHERE user_id = ? AND table_name = ? AND last_error IS NULL
     ORDER BY row_key`,
    user,
    table,
  );
  return rows.map((row) => (JSON.parse(row.row_key) as string[])[0]);
}

/** Le righe scritte fin qui non devono risultare in coda. */
async function clearQueue() {
  await db.runAsync('DELETE FROM sync_outbox');
}

/** Le righe che il server manderebbe al primo pull, in ordine di arrivo. */
function incoming(server: FakeServer): Change[] {
  return [...server.state.rows.values()]
    .sort((a, b) => a.seq - b.seq)
    .map((stored) => ({ table: stored.table, row: stored.row }));
}

const pushedTables = (server: FakeServer) =>
  server.pushes().map((request) => [...new Set(request.body!.changes.map((c) => c.table))]);

describe('initialPullDone', () => {
  it('is false on a new phone and true after the first good round, per user', async () => {
    const server = fakeServer();
    expect(await initialPullDone(db, USER)).toBe(false);

    expect((await runSync(db, context(server))).kind).toBe('ok');

    expect(await initialPullDone(db, USER)).toBe(true);
    expect(await initialPullDone(db, OTHER)).toBe(false);
  });

  it('stays false when the first pull fails', async () => {
    const server = fakeServer();
    server.state.intercept = () => new Response('{}', { status: 500 });

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'server' });

    expect(await initialPullDone(db, USER)).toBe(false);
  });
});

describe('defaults before the first pull', () => {
  it('creates no meal or day type while the first pull is pending', async () => {
    expect(await ensureMealSlots(db, USER, NOW)).toEqual([]);
    expect(await ensureDayTypes(db, USER, NOW)).toEqual([]);
    expect(await activeSlots()).toEqual([]);
  });

  it('creates them once the first pull found nothing on the server', async () => {
    expect(await restoreThenDefaults(db, USER, () => runSync(db, context(fakeServer())))).toBe(
      'restored',
    );

    expect((await ensureMealSlots(db, USER, NOW)).map((slot) => slot.name)).toEqual(SLOT_NAMES);
    expect((await ensureDayTypes(db, USER, NOW)).map((type) => type.name)).toEqual([
      'Ogni giorno',
    ]);
  });
});

describe('restoreThenDefaults', () => {
  it('waits for the first pull before creating defaults', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    server.put('diary_entry', serverEntry('e-server', slotId(2)));
    await grantConsent(db, USER, NOW, '1.0.0');

    expect(await restoreThenDefaults(db, USER, () => runSync(db, context(server)))).toBe(
      'restored',
    );

    const slots = await ensureMealSlots(db, USER, NOW);
    expect(slots.map((slot) => [slot.id, slot.name])).toEqual(
      SLOT_NAMES.map((name, position) => [slotId(position), name]),
    );
    expect((await ensureDayTypes(db, USER, NOW)).map((type) => type.id)).toEqual([
      `srv-${USER}-type-0`,
      `srv-${USER}-type-1`,
    ]);
    expect(await entrySlots()).toEqual({ 'e-server': slotId(2) });
    // Niente predefiniti del telefono finiti sul server: solo il consenso.
    expect(server.live('meal_slot')).toHaveLength(5);
    expect(pushedTables(server)).toEqual([['consent_record']]);
  });

  it('creates defaults when offline after the timeout', async () => {
    vi.useFakeTimers();
    let settled: string | null = null;
    const waiting = restoreThenDefaults(db, USER, () => new Promise<SyncOutcome>(() => {})).then(
      (result) => {
        settled = result;
        return result;
      },
    );

    await vi.advanceTimersByTimeAsync(89_999);
    expect(settled).toBeNull();
    expect(await ensureMealSlots(db, USER, NOW)).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(await waiting).toBe('offline');
    expect((await ensureMealSlots(db, USER, NOW)).map((slot) => slot.name)).toEqual(SLOT_NAMES);
    expect(await ensureDayTypes(db, USER, NOW)).toHaveLength(1);
    expect(await initialPullDone(db, USER)).toBe(false);
  });

  it('does not wait the full time when the round fails at once', async () => {
    vi.useFakeTimers();
    const server = fakeServer();
    server.state.intercept = () => {
      throw new TypeError('Network request failed');
    };

    expect(await restoreThenDefaults(db, USER, () => runSync(db, context(server)))).toBe(
      'offline',
    );
    expect((await ensureMealSlots(db, USER, NOW)).map((slot) => slot.name)).toEqual(SLOT_NAMES);
  });

  it('counts a round that throws as offline', async () => {
    expect(
      await restoreThenDefaults(db, USER, () => Promise.reject(new Error('database is locked'))),
    ).toBe('offline');
  });

  it('runs no round once the first pull is done', async () => {
    await runSync(db, context(fakeServer()));
    const run = vi.fn(async () => failedOffline);

    expect(await restoreThenDefaults(db, USER, run)).toBe('restored');
    expect(run).not.toHaveBeenCalled();
  });

  it('is restored when the first pull lands just after the wait gave up', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    let release: (() => Promise<SyncOutcome>) | undefined;
    const late = () =>
      new Promise<SyncOutcome>((resolve) => {
        release = () => runSync(db, context(server)).then((outcome) => (resolve(outcome), outcome));
      });

    expect(await restoreThenDefaults(db, USER, late, 10)).toBe('offline');
    expect((await release!()).kind).toBe('ok');

    expect(await initialPullDone(db, USER)).toBe(true);
    expect((await ensureMealSlots(db, USER, NOW)).map((slot) => slot.id)).toEqual(
      SLOT_NAMES.map((_, position) => slotId(position)),
    );
  });
});

describe('reload after a late round', () => {
  const ok: SyncOutcome = { kind: 'ok', at: NOW.toISOString(), pending: 0, rejected: 0 };

  /** Un giro che finisce quando si chiama `finish`, dopo l'attesa di 10 ms. */
  function lateRound() {
    let finish!: (outcome: SyncOutcome | Error) => void;
    const run = () =>
      new Promise<SyncOutcome>((resolve, reject) => {
        finish = (outcome) => (outcome instanceof Error ? reject(outcome) : resolve(outcome));
      });
    return { run, finish: (outcome: SyncOutcome | Error) => finish(outcome) };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('reloads once when the round succeeds after the wait gave up', async () => {
    const { run, finish } = lateRound();
    const reload = vi.fn();
    expect(await restoreThenDefaults(db, USER, run, 10, { isCurrent: () => true, reload })).toBe(
      'offline',
    );
    expect(reload).not.toHaveBeenCalled();

    finish(ok);
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload when the late round fails or throws', async () => {
    for (const outcome of [failedOffline, new Error('database is locked')]) {
      const { run, finish } = lateRound();
      const reload = vi.fn();
      await restoreThenDefaults(db, USER, run, 10, { isCurrent: () => true, reload });
      finish(outcome);
      await settle();
      expect(reload).not.toHaveBeenCalled();
    }
  });

  it('does not reload when the screen is gone or the user changed', async () => {
    const { run, finish } = lateRound();
    const reload = vi.fn();
    let current = true;
    await restoreThenDefaults(db, USER, run, 10, { isCurrent: () => current, reload });
    current = false;
    finish(ok);
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload when the round ends within the wait', async () => {
    const reload = vi.fn();
    await restoreThenDefaults(db, USER, async () => ok, 1000, { isCurrent: () => true, reload });
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it('swallows a reload that throws or rejects', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      for (const reload of [
        () => {
          throw new Error('boom');
        },
        () => Promise.reject(new Error('boom')),
      ]) {
        const { run, finish } = lateRound();
        await restoreThenDefaults(db, USER, run, 10, { isCurrent: () => true, reload });
        finish(ok);
        await settle();
      }
      await settle();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('first round (R14)', () => {
  it('pushes consent, pulls and merges, then pushes the rest', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    const { slots } = await offlineDefaults();
    await addEntry(db, {
      userId: USER,
      date: DAY,
      mealSlotId: slots[0]!.id,
      food: OATS,
      quantity: 60,
      now: NOW,
    });
    await grantConsent(db, USER, NOW, '1.0.0');

    expect(await runSync(db, context(server))).toEqual({
      kind: 'ok',
      at: NOW.toISOString(),
      pending: 0,
      rejected: 0,
    });

    expect(server.state.requests.map((request) => request.path)).toEqual([
      '/v1/sync/push',
      '/v1/sync/pull',
      '/v1/sync/push',
    ]);
    expect(pushedTables(server)[0]).toEqual(['consent_record']);
    // Il primo pull vuole anche le righe che questo telefono aveva già inviato (dopo una
    // pulizia): il server toglie l'eco solo per il device_id della richiesta.
    expect(server.pulls()[0]!.query.get('device_id')).toBe(NIL_DEVICE);
    expect(server.pulls()[0]!.query.get('since')).toBe('0');
    // Il resto parte dopo l'unione: nessun pasto rifiutato per il nome.
    const rest = server.pushes()[1]!.body!.changes;
    expect(rest.find((c) => c.table === 'diary_entry')?.row.meal_slot_id).toBe(slotId(0));
    expect(await rejectedCount(db, USER)).toBe(0);
    expect(server.live('meal_slot').map((row) => row.id)).toEqual(
      SLOT_NAMES.map((_, position) => slotId(position)),
    );
    expect(await initialPullDone(db, USER)).toBe(true);
  });

  it('after the first round pushes first and pulls with this phone as device', async () => {
    const server = fakeServer();
    await runSync(db, context(server));
    await ensureMealSlots(db, USER, NOW);
    server.state.requests = [];

    await runSync(db, context(server));

    expect(server.state.requests.map((request) => request.path)).toEqual([
      '/v1/sync/push',
      '/v1/sync/pull',
    ]);
    expect(server.pulls()[0]!.query.get('device_id')).not.toBe(NIL_DEVICE);
  });

  it('sends only consent when the first pull fails, and keeps the rest queued', async () => {
    const server = fakeServer();
    await offlineDefaults();
    await grantConsent(db, USER, NOW, '1.0.0');
    server.state.intercept = (request) =>
      request.path === '/v1/sync/pull' ? new Response('{}', { status: 503 }) : undefined;

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'server' });

    expect(pushedTables(server)).toEqual([['consent_record']]);
    expect(await queued('meal_slot')).toHaveLength(5);
    expect(await initialPullDone(db, USER)).toBe(false);
  });

  it('keeps the order on a new epoch before the first pull', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    await offlineDefaults();
    // Un epoch salvato senza primo pull fatto: un telefono di prova con una sync più vecchia.
    await db.runAsync(
      'INSERT INTO sync_state (key, value) VALUES (?, ?)',
      `epoch:${USER}`,
      '0195f1a2-0000-7000-8000-00000000e0ff',
    );

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });

    expect(server.state.requests.map((request) => request.path)).toEqual([
      '/v1/sync/pull',
      '/v1/sync/pull',
      '/v1/sync/push',
    ]);
    expect(server.pulls()[1]!.query.get('device_id')).toBe(NIL_DEVICE);
    expect(server.live('meal_slot').map((row) => row.id)).toEqual(
      SLOT_NAMES.map((_, position) => slotId(position)),
    );
  });

  it('stops before the pull when the consent push fails', async () => {
    const server = fakeServer();
    await grantConsent(db, USER, NOW, '1.0.0');
    server.state.intercept = () => new Response('{}', { status: 503 });

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'server' });
    expect(server.pulls()).toHaveLength(0);
  });

  it('returns the failure of the push after the merge, with the restore kept', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    await offlineDefaults();
    server.state.intercept = (request) =>
      request.path === '/v1/sync/push' ? new Response('{}', { status: 503 }) : undefined;

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'server' });

    expect(await initialPullDone(db, USER)).toBe(true);
    expect((await activeSlots()).map((slot) => slot.id)).toEqual(
      SLOT_NAMES.map((_, position) => slotId(position)),
    );
    // Il prossimo giro invia i tombstone dei predefiniti uniti.
    expect(await queued('meal_slot')).toHaveLength(5);
  });
});

describe('mergeByName', () => {
  it('merges offline defaults by name on the first pull', async () => {
    const server = fakeServer();
    server.put('meal_slot', serverSlot(slotId(0), 'Colazione', 0));
    const { slots } = await offlineDefaults();
    const local = slots.find((slot) => slot.name === 'Colazione')!;
    for (const [i, quantity] of [60, 80].entries()) {
      await addEntry(db, {
        userId: USER,
        date: DAY,
        mealSlotId: local.id,
        food: { ...OATS, id: `f-${i}` },
        quantity,
        now: NOW,
      });
    }
    const entries = Object.keys(await entrySlots());
    await clearQueue();

    let merged: { slots: number; dayTypes: number } | undefined;
    await withApplying(db, async (txn) => {
      merged = await mergeByName(txn, USER, incoming(server), NOW);
    });

    expect(merged).toEqual({ slots: 1, dayTypes: 0 });
    // Le due voci puntano al pasto del server e partono con il prossimo invio.
    expect(await entrySlots()).toEqual(Object.fromEntries(entries.map((id) => [id, slotId(0)])));
    expect(await queued('diary_entry')).toEqual([...entries].sort());
    // Il pasto locale è eliminato, e anche questo parte.
    const gone = await db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM meal_slot WHERE id = ?',
      local.id,
    );
    expect(gone?.deleted_at).not.toBeNull();
    expect(await queued('meal_slot')).toEqual([local.id]);

    // Con il giro intero: un solo "Colazione", quello del server, e niente "(2)".
    await runSync(db, context(server));
    const names = (await activeSlots()).map((slot) => slot.name);
    expect(names.filter((name) => name.startsWith('Colazione'))).toEqual(['Colazione']);
    expect((await activeSlots()).find((slot) => slot.name === 'Colazione')?.id).toBe(slotId(0));
    expect(await rejectedCount(db, USER)).toBe(0);
  });

  it('merges day types and rewrites targets, plans, water and plan items', async () => {
    const server = fakeServer();
    server.put('day_type', serverType('srv-type-a', 'allenamento ', 0));
    server.put('day_type', serverType('srv-type-r', 'Riposo', 1));
    const { slots } = await offlineDefaults();
    const [training, rest] = await trainingAndRest(db, USER, NOW);
    await setTarget(
      db,
      USER,
      training!.id,
      '2026-12-01',
      { kcal: 2800, protein_g: 200, carbs_g: 320, fat_g: 70 },
      NOW,
    );
    await setDayType(db, USER, DAY, training!.id, NOW);
    await setWaterTarget(db, USER, training!.id, 3000, NOW);
    await setWaterTarget(db, USER, rest!.id, 2500, NOW);
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: training!.id,
      mealSlotId: slots[2]!.id,
      food: OATS,
      quantity: 100,
      now: NOW,
    });
    await clearQueue();

    let merged: { slots: number; dayTypes: number } | undefined;
    await withApplying(db, async (txn) => {
      merged = await mergeByName(txn, USER, incoming(server), NOW);
    });

    expect(merged).toEqual({ slots: 0, dayTypes: 2 });
    for (const table of ['day_type_target', 'day_plan', 'plan_item']) {
      const rows = await db.getAllAsync<{ day_type_id: string }>(
        `SELECT day_type_id FROM ${table} WHERE user_id = ?`,
        USER,
      );
      expect(rows.map((row) => row.day_type_id)).toEqual(['srv-type-a']);
      expect(await queued(table)).toHaveLength(1);
    }
    const water = await db.getAllAsync<{ day_type_id: string; ml: number }>(
      'SELECT day_type_id, ml FROM day_type_water WHERE user_id = ? ORDER BY ml',
      USER,
    );
    expect(water).toEqual([
      { day_type_id: 'srv-type-r', ml: 2500 },
      { day_type_id: 'srv-type-a', ml: 3000 },
    ]);
    expect(await queued('day_type_water')).toHaveLength(2);
    // Il pasto del piano non cambia: il server non ha pasti.
    const item = await db.getFirstAsync<{ meal_slot_id: string }>(
      'SELECT meal_slot_id FROM plan_item WHERE user_id = ?',
      USER,
    );
    expect(item?.meal_slot_id).toBe(slots[2]!.id);
    const localTypes = await db.getAllAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM day_type WHERE id IN (?, ?)',
      training!.id,
      rest!.id,
    );
    expect(localTypes.every((type) => type.deleted_at !== null)).toBe(true);
    expect(await queued('day_type')).toEqual([training!.id, rest!.id].sort());

    // Dopo il giro i tipi sono quelli del server, con i loro figli.
    await runSync(db, context(server));
    expect((await ensureDayTypes(db, USER, NOW)).map((type) => type.id)).toEqual([
      'srv-type-a',
      'srv-type-r',
    ]);
    expect(await rejectedCount(db, USER)).toBe(0);
  });

  it('keeps the newer water and target when two local types merge into one', async () => {
    const server = fakeServer();
    server.put('day_type', serverType('srv-type-a', 'Allenamento', 0));
    await offlineDefaults();
    const training = (await trainingAndRest(db, USER, NOW))[0]!;
    // Un secondo tipo con lo stesso nome, scritto prima della sync: il nome non è unico.
    const LATER = new Date(NOW.getTime() + 60_000);
    const twin = await addDayType(db, USER, 'allenamento ', NOW);
    await setWaterTarget(db, USER, training.id, 3000, NOW);
    await setWaterTarget(db, USER, twin.id, 3500, LATER);
    const macros = { kcal: 2800, protein_g: 200, carbs_g: 320, fat_g: 70 };
    await setTarget(db, USER, training.id, '2026-12-01', { ...macros, kcal: 2900 }, LATER);
    await setTarget(db, USER, twin.id, '2026-12-01', macros, NOW);
    await clearQueue();

    let merged: { slots: number; dayTypes: number } | undefined;
    await withApplying(db, async (txn) => {
      merged = await mergeByName(txn, USER, incoming(server), NOW);
    });

    expect(merged).toEqual({ slots: 0, dayTypes: 2 });
    // Per ogni chiave naturale resta viva la riga più recente, sul tipo del server.
    const water = await db.getAllAsync<{ day_type_id: string; ml: number }>(
      'SELECT day_type_id, ml FROM day_type_water WHERE user_id = ? AND deleted_at IS NULL',
      USER,
    );
    expect(water).toEqual([{ day_type_id: 'srv-type-a', ml: 3500 }]);
    const targets = await db.getAllAsync<{ day_type_id: string; kcal: number }>(
      'SELECT day_type_id, kcal FROM day_type_target WHERE user_id = ? AND deleted_at IS NULL',
      USER,
    );
    expect(targets).toEqual([{ day_type_id: 'srv-type-a', kcal: 2900 }]);
    // L'altra diventa un tombstone, e partono entrambe.
    expect(await queued('day_type_water')).toHaveLength(2);
    expect(await queued('day_type_target')).toHaveLength(2);

    // Il giro intero riesce e il primo pull è fatto.
    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });
    expect(await initialPullDone(db, USER)).toBe(true);
  });

  it('keeps local slots without a server match and queues them', async () => {
    const server = fakeServer();
    server.put('meal_slot', serverSlot(slotId(0), 'Colazione', 0));
    const { slots } = await offlineDefaults();
    const own = await addMealSlot(db, USER, 'Pre-allenamento', '18:00', NOW);

    let merged: { slots: number; dayTypes: number } | undefined;
    await withApplying(db, async (txn) => {
      merged = await mergeByName(txn, USER, incoming(server), NOW);
    });
    expect(merged).toEqual({ slots: 1, dayTypes: 0 });
    // Gli altri restano com'erano, in coda dalla loro creazione: partono come nuovi.
    const names = await db.getAllAsync<{ name: string }>(
      'SELECT name FROM meal_slot WHERE user_id = ? AND deleted_at IS NULL ORDER BY position',
      USER,
    );
    expect(names.map((row) => row.name)).toEqual(['Spuntino', 'Pranzo', 'Merenda', 'Pre-allenamento', 'Cena']);
    expect(await queued('meal_slot')).toEqual(
      [...slots.map((slot) => slot.id), own.id].sort(),
    );

    await runSync(db, context(server));

    const kept = [...slots.slice(1).map((slot) => slot.id), own.id];
    const live = server.live('meal_slot').map((row) => String(row.id));
    expect(live).toEqual(expect.arrayContaining([slotId(0), ...kept]));
    expect(live).toHaveLength(6);
    expect(await pendingCount(db, USER)).toBe(0);
  });

  it('ignores deleted and archived server rows and rows of other users', async () => {
    const server = fakeServer();
    server.put('meal_slot', { ...serverSlot('srv-gone', 'Colazione', 0), deleted_at: T1 });
    server.put('meal_slot', { ...serverSlot('srv-archived', 'Spuntino', 1), archived_at: T1 });
    server.put('meal_slot', serverSlot('srv-other', 'Pranzo', 2, OTHER));
    server.put('weight_entry', {
      id: 'w-1',
      user_id: USER,
      date: DAY,
      kg: 80,
      source: 'manual',
      created_at: T1,
      updated_at: T1,
      deleted_at: null,
    });
    await offlineDefaults();

    let merged: { slots: number; dayTypes: number } | undefined;
    await withApplying(db, async (txn) => {
      merged = await mergeByName(txn, USER, incoming(server), NOW);
    });

    expect(merged).toEqual({ slots: 0, dayTypes: 0 });
    expect((await activeSlots()).map((slot) => slot.name)).toEqual(SLOT_NAMES);
  });

  it('uses the latest version of a server row sent twice', async () => {
    await offlineDefaults();
    const rows: Change[] = [
      { table: 'meal_slot', row: serverSlot('srv-1', 'Colazione', 0) },
      { table: 'meal_slot', row: serverSlot('srv-1', 'Prima colazione', 0) },
    ];

    let merged: { slots: number; dayTypes: number } | undefined;
    await withApplying(db, async (txn) => {
      merged = await mergeByName(txn, USER, rows, NOW);
    });

    expect(merged).toEqual({ slots: 0, dayTypes: 0 });
  });

  it('runs the merge only once per user and device', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    serverWithDefaults(server, OTHER);
    await offlineDefaults();
    await runSync(db, context(server));
    expect(await activeSlots()).toHaveLength(5);

    // Dopo il primo pull un nome uguale creato su due telefoni non si unisce più: quello in
    // arrivo diventa "Brunch (2)" (spec 6.8 punto 3).
    await addMealSlot(db, USER, 'Brunch', '11:00', NOW);
    server.put('meal_slot', serverSlot('srv-brunch', 'Brunch', 9));
    await runSync(db, context(server));
    expect((await activeSlots()).map((slot) => slot.name)).toEqual(
      expect.arrayContaining(['Brunch', 'Brunch (2)']),
    );

    // Un altro utente sullo stesso telefono ha il suo primo pull, e la sua unione.
    await offlineDefaults(OTHER);
    await runSync(db, context(server, { userId: OTHER }));
    expect((await activeSlots(OTHER)).map((slot) => slot.id)).toEqual(
      SLOT_NAMES.map((_, position) => slotId(position, OTHER)),
    );
  });
});

describe('settleDayTypes', () => {
  const FULL = { kcal: 2800, protein_g: 200, carbs_g: 320, fat_g: 70 };
  const names = async (user = USER) =>
    (await ensureDayTypes(db, user, NOW)).map((type) => type.name);

  /** Il server di un telefono con i tipi di sempre, e quello nuovo che si è arreso. */
  async function lateRestore() {
    const server = fakeServer();
    serverWithDefaults(server);
    const { slots, types } = await offlineDefaults();
    expect(types.map((type) => type.name)).toEqual(['Ogni giorno']);
    return { server, slots, local: types[0]! };
  }

  /** I tipi che il telefono ha mandato al server, con qualunque esito. */
  const pushedTypes = (server: FakeServer) =>
    server
      .pushes()
      .flatMap((request) => request.body!.changes)
      .filter((change) => change.table === 'day_type')
      .map((change) => change.row.name);

  it('drops the unused default of a late restore, without ever sending it', async () => {
    const { server, local } = await lateRestore();

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', pending: 0 });

    expect(await names()).toEqual(['Allenamento', 'Riposo']);
    expect(pushedTypes(server)).toEqual([]);
    expect(server.live('day_type')).toHaveLength(2);
    // Tolto davvero, non eliminato: non resta neanche un tombstone.
    expect(await db.getFirstAsync('SELECT 1 FROM day_type WHERE id = ?', local.id)).toBeNull();
  });

  it('drops it also when Oggi had pinned it to the days with entries', async () => {
    const { server, slots, local } = await lateRestore();
    const entry = await addEntry(db, {
      userId: USER,
      date: DAY,
      mealSlotId: slots[0]!.id,
      food: OATS,
      quantity: 60,
      now: NOW,
    });
    // Oggi fissa il tipo dei giorni con voci: con un tipo solo non è una scelta dell'utente.
    await keepDayType(db, USER, DAY, NOW);
    expect(await dayTypeFor(db, USER, DAY)).toBe(local.id);
    // Sull'altro telefono lo stesso giorno era di riposo, scelto dall'utente.
    server.put('day_plan', {
      id: 'srv-plan',
      user_id: USER,
      date: DAY,
      day_type_id: `srv-${USER}-type-1`,
      updated_at: T1,
      deleted_at: null,
    });

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });

    expect(await names()).toEqual(['Allenamento', 'Riposo']);
    expect(await dayTypeFor(db, USER, DAY)).toBe(`srv-${USER}-type-1`);
    expect(await dayTypeFor(db, USER, '2026-12-06')).toBe(`srv-${USER}-type-0`);
    expect(await entrySlots()).toEqual({ [entry.id]: slotId(0) });
    expect(server.live('day_plan').map((row) => row.id)).toEqual(['srv-plan']);
  });

  it.each<[string, (type: DayType, mealSlotId: string) => Promise<unknown>]>([
    ['a target', (type) => setTarget(db, USER, type.id, DAY, FULL, NOW)],
    ['a water target', (type) => setWaterTarget(db, USER, type.id, 3000, NOW)],
    [
      'a plan item',
      (type, mealSlotId) =>
        addPlanItem(db, {
          userId: USER,
          dayTypeId: type.id,
          mealSlotId,
          food: OATS,
          quantity: 60,
          now: NOW,
        }),
    ],
  ])('keeps a default with %s, after the types of the server', async (_what, use) => {
    const { server, slots, local } = await lateRestore();
    await use(local, slots[0]!.id);

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });

    // Il primo tipo vale per i giorni senza assegnazione: resta quello ripristinato.
    expect(await names()).toEqual(['Allenamento', 'Riposo', 'Ogni giorno']);
    expect(await dayTypeFor(db, USER, DAY)).toBe(`srv-${USER}-type-0`);
    expect(server.live('day_type')).toHaveLength(3);
    expect(server.live('day_type').find((row) => row.id === local.id)?.position).toBe(2);
  });

  it('keeps a renamed default, and a default the user chose for a day', async () => {
    const { server, local } = await lateRestore();
    await renameDayType(db, USER, local.id, 'Cut', NOW);
    await runSync(db, context(server));
    expect(await names()).toEqual(['Allenamento', 'Riposo', 'Cut']);

    // Con un secondo tipo il selettore c'è, e l'assegnazione è una scelta.
    const other = fakeServer();
    serverWithDefaults(other, OTHER);
    const { types } = await offlineDefaults(OTHER);
    await addDayType(db, OTHER, 'Ricarica', NOW);
    await setDayType(db, OTHER, DAY, types[0]!.id, NOW);
    await runSync(db, context(other, { userId: OTHER }));
    expect(await names(OTHER)).toEqual(['Allenamento', 'Riposo', 'Ogni giorno', 'Ricarica']);
    expect(await dayTypeFor(db, OTHER, DAY)).toBe(types[0]!.id);
  });

  it('keeps a type added by hand next to the unused default it drops', async () => {
    const { server } = await lateRestore();
    await addDayType(db, USER, 'Ricarica', NOW);

    await runSync(db, context(server));

    expect(await names()).toEqual(['Allenamento', 'Riposo', 'Ricarica']);
    expect(pushedTypes(server)).toEqual(['Ricarica']);
  });

  it('forgets a plan item and a water target that were added and removed', async () => {
    const { server, slots, local } = await lateRestore();
    const item = await addPlanItem(db, {
      userId: USER,
      dayTypeId: local.id,
      mealSlotId: slots[0]!.id,
      food: OATS,
      quantity: 60,
      now: NOW,
    });
    await deletePlanItem(db, USER, item.id, NOW);
    await setWaterTarget(db, USER, local.id, 3000, NOW);
    await setWaterTarget(db, USER, local.id, null, NOW);

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', pending: 0 });

    expect(await names()).toEqual(['Allenamento', 'Riposo']);
    expect(await db.getAllAsync('SELECT id FROM plan_item')).toEqual([]);
    expect(await db.getAllAsync('SELECT id FROM day_type_water')).toEqual([]);
    expect(await db.getAllAsync('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('keeps and sends the default when the server has no live day type', async () => {
    const server = fakeServer();
    server.put('day_type', { ...serverType('srv-gone', 'Allenamento', 0), deleted_at: T1 });
    server.put('day_type', serverType('srv-other', 'Riposo', 1, OTHER));
    const { types } = await offlineDefaults();

    await runSync(db, context(server));

    expect(await names()).toEqual(['Ogni giorno']);
    expect(server.live('day_type').map((row) => row.id)).toContain(types[0]!.id);
  });

  it('takes the "Ogni giorno" of the server, with its targets', async () => {
    const server = fakeServer();
    server.put('day_type', serverType('srv-type', 'Ogni giorno', 0));
    server.put('day_type_target', {
      id: 'srv-target',
      user_id: USER,
      day_type_id: 'srv-type',
      valid_from: '2026-12-01',
      ...FULL,
      updated_at: T1,
      deleted_at: null,
    });
    const { types } = await offlineDefaults();
    // Anche usato: i target passano al tipo del server con lo stesso nome.
    await setTarget(db, USER, types[0]!.id, DAY, { ...FULL, kcal: 2900 }, NOW);

    await runSync(db, context(server));

    expect((await ensureDayTypes(db, USER, NOW)).map((type) => type.id)).toEqual(['srv-type']);
    const targets = await db.getAllAsync<{ kcal: number }>(
      'SELECT kcal FROM day_type_target WHERE day_type_id = ? ORDER BY valid_from',
      'srv-type',
    );
    expect(targets).toEqual([{ kcal: 2800 }, { kcal: 2900 }]);
  });

  it('drops the unused defaults of an older app updated before its first pull', async () => {
    const server = fakeServer();
    server.put('day_type', serverType('srv-type', 'Ogni giorno', 0));
    await legacyDayTypes(db, USER, NOW);

    await runSync(db, context(server));

    expect(await names()).toEqual(['Ogni giorno']);
    expect(pushedTypes(server)).toEqual([]);
  });

  it('keeps both defaults of an older app when one was used, or when made by hand', async () => {
    const server = fakeServer();
    server.put('day_type', serverType('srv-type', 'Ogni giorno', 0));
    const [training] = await legacyDayTypes(db, USER, NOW);
    await setTarget(db, USER, training!.id, DAY, FULL, NOW);
    await runSync(db, context(server));
    expect(await names()).toEqual(['Ogni giorno', 'Allenamento', 'Riposo']);

    // Gli stessi nomi scritti dall'utente, uno alla volta: non sono i predefiniti.
    const other = fakeServer();
    other.put('day_type', serverType('srv-other', 'Cut', 0, OTHER));
    await offlineDefaults(OTHER);
    const [first] = await ensureDayTypes(db, OTHER, NOW);
    await renameDayType(db, OTHER, first!.id, 'Allenamento', new Date(NOW.getTime() + 1));
    await addDayType(db, OTHER, 'Riposo', NOW);
    await runSync(db, context(other, { userId: OTHER }));
    expect(await names(OTHER)).toEqual(['Cut', 'Allenamento', 'Riposo']);
  });

  it.each([
    ['before', -60_000, ['Allenamento', 'Ogni giorno', 'Riposo']],
    ['after', 60_000, ['Ogni giorno', 'Allenamento', 'Riposo']],
  ])(
    'after the first pull keeps the defaults an older phone made %s ours',
    async (_when, offset, expected) => {
      const server = fakeServer();
      await runSync(db, context(server));
      const [own] = await ensureDayTypes(db, USER, NOW);
      await setDayType(db, USER, DAY, own!.id, NOW);
      await runSync(db, context(server));
      const [training, rest] = [0, 1].map(() => newId(NOW.getTime() + offset));
      server.put('day_type', serverType(training!, 'Allenamento', 0));
      server.put('day_type', serverType(rest!, 'Riposo', 1));

      await runSync(db, context(server));

      // Non si può sapere se l'altro telefono li usa: si eliminano dal Piano, a mano. Alla
      // stessa posizione viene prima il tipo creato prima (gli id sono UUIDv7): può essere
      // Allenamento, e vale per i giorni senza assegnazione. Quelli assegnati non cambiano.
      expect(await names()).toEqual(expected);
      expect(await dayTypeFor(db, USER, DAY)).toBe(own!.id);
      expect(await dayTypeFor(db, USER, '2026-12-06')).toBe(offset < 0 ? training : own!.id);
    },
  );

  it('keeps the day the server already has over the one Oggi pinned by itself', async () => {
    const { server, local } = await lateRestore();
    // Usato, quindi resta; ma con un tipo solo i giorni li ha assegnati Oggi, non l'utente.
    await setTarget(db, USER, local.id, DAY, FULL, NOW);
    await keepDayType(db, USER, DAY, NOW);
    await keepDayType(db, USER, '2026-12-06', NOW);
    server.put('day_plan', {
      id: 'srv-plan',
      user_id: USER,
      date: DAY,
      day_type_id: `srv-${USER}-type-1`,
      updated_at: T1,
      deleted_at: null,
    });

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', pending: 0 });

    expect(await names()).toEqual(['Allenamento', 'Riposo', 'Ogni giorno']);
    expect(await dayTypeFor(db, USER, DAY)).toBe(`srv-${USER}-type-1`);
    // Un giorno che il server non ha resta assegnato com'era.
    expect(await dayTypeFor(db, USER, '2026-12-06')).toBe(local.id);
    expect(server.live('day_plan').map((row) => row.date)).toEqual([DAY, '2026-12-06']);
  });

  it('keeps the local day when the phone had more than one type to choose from', async () => {
    const { server, local } = await lateRestore();
    await addDayType(db, USER, 'Ricarica', NOW);
    await setDayType(db, USER, DAY, local.id, NOW);
    server.put('day_plan', {
      id: 'srv-plan',
      user_id: USER,
      date: DAY,
      day_type_id: `srv-${USER}-type-1`,
      updated_at: T1,
      deleted_at: null,
    });

    await runSync(db, context(server));

    expect(await dayTypeFor(db, USER, DAY)).toBe(local.id);
  });

  it('leaves a local type already on the server as it is', async () => {
    const server = fakeServer();
    server.put('day_type', serverType('srv-type', 'Cut', 0));
    await offlineDefaults();
    const renamed = { table: 'day_type', row: serverType('srv-type', 'Definizione', 4) };
    await withApplying(db, async (txn) => {
      await applyRows(txn, USER, [renamed], { now: NOW });
      expect(await settleDayTypes(txn, USER, incoming(server), NOW)).toBe(1);
    });
    expect(await db.getAllAsync('SELECT id, position FROM day_type')).toEqual([
      { id: 'srv-type', position: 4 },
    ]);
  });
});

describe('weekly day types at the first pull (RF-164)', () => {
  const TRAINING = `srv-${USER}-type-0`;
  const REST = `srv-${USER}-type-1`;
  /** Lunedì 7 dicembre: la settimana dei test comincia dopo il giro di sync (NOW). */
  const WEEK = Array.from(
    { length: 7 },
    (_, index) => `2026-12-${String(7 + index).padStart(2, '0')}`,
  );
  const LATER = new Date('2026-12-05T11:00:00.000Z');
  const EARLIER = '2026-12-05T08:00:00.000Z';

  const typesOfWeek = (phone = db) =>
    Promise.all(WEEK.map((date) => dayTypeFor(phone, USER, date)));

  const serverWeek = (days: (string | null)[], updatedAt: string) => ({
    user_id: USER,
    key: 'week_plan',
    value: JSON.stringify({ versions: [{ from: '2026-11-02', days }], last: null }),
    updated_at: updatedAt,
  });

  const storedWeek = (phone = db) =>
    phone.getFirstAsync<{ value: string; updated_at: string }>(
      "SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = 'week_plan'",
      USER,
    );

  /** Un telefono senza rete, con Allenamento e Riposo suoi e Riposo il martedì. */
  async function offlineWeek(at = NOW) {
    const { slots } = await offlineDefaults();
    const [training, rest] = await trainingAndRest(db, USER, at);
    await setWeekEnabled(db, USER, true, at);
    await setWeekDay(db, USER, 1, rest!.id, at);
    return { slots, training: training!.id, rest: rest!.id };
  }

  it('moves the ids inside the week to the types of the server, in every version', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    const local = await offlineWeek(new Date('2026-12-01T10:00:00.000Z'));
    await setWeekDay(db, USER, 2, local.rest, NOW);
    const before = await storedWeek();

    expect(await runSync(db, context(server))).toMatchObject({
      kind: 'ok',
      pending: 0,
      rejected: 0,
    });

    const after = (await storedWeek())!;
    expect(after.value).not.toContain(local.training);
    expect(after.value).not.toContain(local.rest);
    // Non diventa più recente: contro una riga più nuova deve perdere ancora.
    expect(after.updated_at).toBe(before!.updated_at);
    expect(await typesOfWeek()).toEqual([
      TRAINING,
      REST,
      REST,
      TRAINING,
      TRAINING,
      TRAINING,
      TRAINING,
    ]);
    // Mercoledì 2, nella versione di prima.
    expect(await dayTypeFor(db, USER, '2026-12-01')).toBe(REST);
    expect(await dayTypeFor(db, USER, '2026-12-02')).toBe(TRAINING);
    expect(server.live('user_setting')).toEqual([expect.objectContaining({ value: after.value })]);
  });

  it('keeps the ids remembered while the week is off', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    await offlineWeek();
    await setWeekEnabled(db, USER, false, NOW);

    await runSync(db, context(server));
    await setWeekEnabled(db, USER, true, LATER);

    expect((await typesOfWeek())[1]).toBe(REST);
  });

  it('a newer week of the server wins over an older one of the phone', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    const week = [REST, TRAINING, TRAINING, REST, TRAINING, TRAINING, REST];
    server.put('user_setting', serverWeek(week, LATER.toISOString()));
    await offlineWeek();

    expect(await runSync(db, context(server))).toMatchObject({
      kind: 'ok',
      pending: 0,
      rejected: 0,
    });

    expect(await typesOfWeek()).toEqual(week);
    expect(server.live('user_setting')).toEqual([serverWeek(week, LATER.toISOString())]);
  });

  it('an older week of the server gives way to the one set on the phone', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    server.put('user_setting', serverWeek([REST, REST, REST, REST, REST, REST, REST], EARLIER));
    await offlineWeek();

    await runSync(db, context(server));

    expect(await typesOfWeek()).toEqual([
      TRAINING,
      REST,
      TRAINING,
      TRAINING,
      TRAINING,
      TRAINING,
      TRAINING,
    ]);
  });

  it('two phones: the second, set up offline, and the first agree at the end', async () => {
    const server = fakeServer();
    const first = db;
    const second = openTestDatabase();
    await initDatabase(second);

    // Primo telefono: i tipi e la settimana arrivano sul server.
    await runSync(first, context(server));
    const [training, rest] = await trainingAndRest(first, USER, new Date(EARLIER));
    await setWeekEnabled(first, USER, true, new Date(EARLIER));
    await setWeekDay(first, USER, 6, rest!.id, new Date(EARLIER));
    await runSync(first, context(server));

    // Secondo: parte senza rete, con gli stessi nomi e id diversi, e una settimana più nuova.
    db = second;
    const local = await offlineWeek();
    expect(local.rest).not.toBe(rest!.id);
    expect(await runSync(second, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });
    expect(await runSync(first, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });

    const expected = [0, 1, 2, 3, 4, 5, 6].map((day) => (day === 1 ? rest!.id : training!.id));
    expect(await typesOfWeek(second)).toEqual(expected);
    expect(await typesOfWeek(first)).toEqual(expected);
    expect(await storedWeek(first)).toEqual(await storedWeek(second));
    expect(server.live('day_type')).toHaveLength(2);

    // Da qui in poi una modifica sul primo arriva al secondo, e l'eliminazione di un tipo pure.
    await setWeekDay(first, USER, 4, rest!.id, LATER);
    await runSync(first, context(server));
    await runSync(second, context(server));
    expect((await typesOfWeek(second))[4]).toBe(rest!.id);
    await deleteDayType(first, USER, rest!.id, LATER);
    await runSync(first, context(server));
    await runSync(second, context(server));
    expect(await typesOfWeek(second)).toEqual(WEEK.map(() => training!.id));
  });

  it('a new phone gets the week with the restore', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    const week = [REST, TRAINING, null, REST, TRAINING, TRAINING, REST];
    server.put('user_setting', serverWeek(week, T1));

    await runSync(db, context(server));

    expect(await typesOfWeek()).toEqual(week.map((id) => id ?? TRAINING));
    // Un secondo giro non rimanda niente.
    const sent = server.pushes().length;
    await runSync(db, context(server));
    expect(server.pushes()).toHaveLength(sent);
  });

  it('keeps a default the week uses, unless the week of the server wins', async () => {
    for (const [updatedAt, names] of [
      [EARLIER, ['Allenamento', 'Riposo', 'Ogni giorno', 'High']],
      [LATER.toISOString(), ['Allenamento', 'Riposo', 'High']],
    ] as const) {
      db = openTestDatabase();
      await initDatabase(db);
      const server = fakeServer();
      serverWithDefaults(server);
      server.put('user_setting', serverWeek([REST, REST, REST, REST, REST, REST, REST], updatedAt));
      const { types } = await offlineDefaults();
      const high = await addDayType(db, USER, 'High', NOW);
      await setWeekEnabled(db, USER, true, NOW);
      await setWeekDay(db, USER, 5, high.id, NOW);

      expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });

      expect((await ensureDayTypes(db, USER, NOW)).map((type) => type.name)).toEqual(names);
      expect((await typesOfWeek())[0]).toBe(names.length === 4 ? types[0]!.id : REST);
    }
  });

  it('leaves an unreadable week alone and the week of another user untouched', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    const local = await offlineWeek();
    const other = JSON.stringify({ versions: [{ from: '2026-12-01', days: [local.rest] }] });
    await db.runAsync(
      `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'week_plan', ?, ?)`,
      OTHER,
      other,
      T1,
    );
    await db.runAsync("UPDATE user_setting SET value = '{oops' WHERE user_id = ?", USER);

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok' });

    expect((await storedWeek())?.value).toBe('{oops');
    expect(
      await db.getFirstAsync('SELECT value FROM user_setting WHERE user_id = ?', OTHER),
    ).toEqual({ value: other });
  });
});

describe('supplements at the first pull (RF-81)', () => {
  const input = (extra: Partial<SupplementInput>): SupplementInput => ({
    id: null,
    name: 'Creatina',
    brand: null,
    kind: 'creatine',
    note: null,
    labelValues: null,
    dose: 5,
    unit: 'g',
    places: [{ moment: 'bedtime', meal: null }],
    days: { kind: 'all' },
    start: DAY,
    end: null,
    ...extra,
  });

  it('moves the meals and day types of a schedule to those of the server', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    const { slots } = await offlineDefaults();
    const [training] = await trainingAndRest(db, USER, NOW);
    await saveSupplement(
      db,
      USER,
      input({
        places: [{ moment: 'meal', meal: slots[0]!.id }],
        days: { kind: 'types', ids: [training!.id] },
      }),
      DAY,
      NOW,
    );
    const stamp = () =>
      db.getFirstAsync<{ updated_at: string }>('SELECT updated_at FROM supplement');
    const before = await stamp();

    expect(await runSync(db, context(server))).toMatchObject({
      kind: 'ok',
      pending: 0,
      rejected: 0,
    });

    const [saved] = await supplements(db, USER);
    expect(saved!.schedule.versions).toMatchObject([
      { times: [{ meal: slotId(0) }], days: { ids: [`srv-${USER}-type-0`] } },
    ]);
    expect(await stamp()).toEqual(before);
    // Sul server arriva con gli id nuovi, e in Oggi sta sotto il pasto giusto.
    expect(JSON.stringify(server.live('supplement'))).toContain(slotId(0));
    expect((await supplementDay(db, USER, DAY)).groups).toMatchObject([{ place: 'Colazione' }]);
  });

  it('leaves alone, and does not queue again, a schedule with nothing to move', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    await offlineDefaults();
    const id = await saveSupplement(db, USER, input({}), DAY, NOW);
    const before = await db.getFirstAsync('SELECT * FROM supplement WHERE id = ?', id);
    expect(await runSync(db, context(server))).toMatchObject({
      kind: 'ok',
      pending: 0,
    });
    expect(await db.getFirstAsync('SELECT * FROM supplement WHERE id = ?', id)).toEqual(before);
  });

  it('keeps a default day type that a supplement uses', async () => {
    const server = fakeServer();
    serverWithDefaults(server);
    const { types } = await offlineDefaults();
    await saveSupplement(
      db,
      USER,
      input({ days: { kind: 'types', ids: [types[0]!.id] } }),
      DAY,
      NOW,
    );
    expect(await runSync(db, context(server))).toMatchObject({
      kind: 'ok',
      rejected: 0,
    });
    expect((await ensureDayTypes(db, USER, NOW)).map((type) => type.id)).toContain(types[0]!.id);
  });
});

describe('restore after a wipe', () => {
  it('brings back the entries and five meals, not ten', async () => {
    const server = fakeServer();
    await grantConsent(db, USER, NOW, '1.0.0');
    expect(await restoreThenDefaults(db, USER, () => runSync(db, context(server)))).toBe(
      'restored',
    );
    const slots = await ensureMealSlots(db, USER, NOW);
    await ensureDayTypes(db, USER, NOW);
    const lunch = slots.find((slot) => slot.name === 'Pranzo')!;
    const entry = await addEntry(db, {
      userId: USER,
      date: DAY,
      mealSlotId: lunch.id,
      food: OATS,
      quantity: 70,
      now: NOW,
    });
    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', pending: 0 });

    // "Esci e cancella i dati dal dispositivo", poi di nuovo dentro: consenso, ripristino.
    await wipePersonalData(db, USER);
    expect(await ensureMealSlots(db, USER, NOW)).toEqual([]);
    await grantConsent(db, USER, NOW, '1.0.0');
    expect(await restoreThenDefaults(db, USER, () => runSync(db, context(server)))).toBe(
      'restored',
    );

    const restored = await ensureMealSlots(db, USER, NOW);
    expect(restored.map((slot) => slot.id)).toEqual(slots.map((slot) => slot.id));
    expect(await entrySlots()).toEqual({ [entry.id]: lunch.id });
    expect(server.live('meal_slot')).toHaveLength(5);
    expect(await rejectedCount(db, USER)).toBe(0);
  });
});

describe('offline first start (plan risk 3)', () => {
  it('creates defaults after the timeout and merges cleanly on the first good pull', async () => {
    vi.useFakeTimers();
    const waiting = restoreThenDefaults(db, USER, () => new Promise<SyncOutcome>(() => {}));
    await vi.advanceTimersByTimeAsync(90_000);
    expect(await waiting).toBe('offline');
    vi.useRealTimers();

    const slots = await ensureMealSlots(db, USER, NOW);
    await ensureDayTypes(db, USER, NOW);
    const local: Record<string, string> = {};
    for (const position of [0, 2]) {
      const entry = await addEntry(db, {
        userId: USER,
        date: DAY,
        mealSlotId: slots[position]!.id,
        food: OATS,
        quantity: 50 + position,
        now: NOW,
      });
      local[entry.id] = slotId(position);
    }
    await grantConsent(db, USER, NOW, '1.0.0');
    // Intanto l'altro telefono ha i suoi pasti, con una voce a cena.
    const server = fakeServer();
    serverWithDefaults(server);
    server.put('diary_entry', serverEntry('e-dinner', slotId(4)));

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 0 });

    expect((await activeSlots()).map((slot) => slot.id)).toEqual(
      SLOT_NAMES.map((_, position) => slotId(position)),
    );
    expect(await entrySlots()).toEqual({ ...local, 'e-dinner': slotId(4) });
    expect(server.live('meal_slot')).toHaveLength(5);
    expect(server.live('day_type')).toHaveLength(2);
    expect(server.live('diary_entry')).toHaveLength(3);
    expect(await pendingCount(db, USER)).toBe(0);
  });
});
