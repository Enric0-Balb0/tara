import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';

import { grantConsent, latestConsent, revokeConsent } from '../account/consentStore';
import { createFood, deleteFood } from '../foodsStore';
import {
  createRecipe,
  markRecipesStale,
  recipeDetail,
  refreshStaleRecipes,
  setCookedWeight,
  updateRecipe,
} from '../recipesStore';
import { initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import {
  purgeLocalTombstones,
  runSync,
  type SyncContext,
  syncStatus,
  syncWithConsent,
} from './syncEngine';
import {
  deviceId,
  discardRejected,
  markRejected,
  outboxMark,
  pendingCount,
  rejectedCount,
  rejectedEntries,
  resyncKey,
} from './syncOutbox';
import { EPOCH, fakeServer, type FakeServer as Server, json } from '../testing/fakeSyncServer';
import { openTestDatabase } from '../testing/nodeDatabase';
import { markRestored } from '../testing/restored';
import { setWeight } from '../weightStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NIL_DEVICE = '00000000-0000-0000-0000-000000000000';
const RESTORED = '0195f1a2-0000-7000-8000-00000000e002';
const NOW = new Date('2026-12-05T10:00:00.000Z');
const T1 = '2026-12-05T09:00:00.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  // I giri qui sono quelli normali: il primo pull (syncRestore.test.ts) è già fatto.
  await markRestored(db, USER, OTHER);
});

afterEach(() => {
  vi.useRealTimers();
});

function context(server: Server, overrides: Partial<SyncContext> = {}): SyncContext {
  return {
    userId: USER,
    getToken: async () => 'tok',
    apiUrl: 'http://api.test',
    now: () => NOW,
    fetch: server.fetch,
    ...overrides,
  };
}

function weight(id: string, date: string, kg: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    user_id: USER,
    date,
    kg,
    source: 'manual',
    created_at: T1,
    updated_at: T1,
    deleted_at: null,
    ...extra,
  };
}

function personalFood(id: string, kcal: number) {
  return {
    id,
    user_id: USER,
    name: 'Yogurt greco',
    state: 'not_applicable',
    base_unit: 'g',
    source: 'label',
    cooking: null,
    brand: null,
    created_at: T1,
    updated_at: T1,
    deleted_at: null,
    serving_g: null,
    serving_name: null,
    nutrients: [{ code: 'energy_kcal', amount_per_100: kcal, provenance: 'label', confidence: 1 }],
  };
}

async function state(key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_state WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

async function weights(user = USER) {
  const rows = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM weight_entry WHERE user_id = ? ORDER BY id',
    user,
  );
  return rows.map((row) => row.id);
}

async function insertWeight(row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await db.runAsync(
    `INSERT INTO weight_entry (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ...columns.map((column) => row[column] as string | number | null),
  );
}

/** Le righe scritte a mano qui non devono risultare in coda. */
async function clearQueue() {
  await db.runAsync('DELETE FROM sync_outbox');
}

describe('runSync', () => {
  it('pushes then pulls all pages and applies them in one transaction', async () => {
    const server = fakeServer({ pageSize: 2 });
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    server.put('weight_entry', weight('w-2', '2026-12-02', 82));
    server.put('weight_entry', weight('w-3', '2026-12-03', 83));

    expect(await runSync(db, context(server))).toEqual({
      kind: 'ok',
      at: NOW.toISOString(),
      pending: 0,
      rejected: 0,
    });

    expect(server.state.requests.map((request) => request.path)).toEqual([
      '/v1/sync/push',
      '/v1/sync/pull',
      '/v1/sync/pull',
    ]);
    const pulls = server.pulls();
    expect(pulls.map((pull) => pull.query.get('since'))).toEqual(['0', '2']);
    expect(pulls[0]!.query.get('device_id')).toBe(await deviceId(db));
    expect(pulls[0]!.query.get('limit')).toBe('500');
    expect(pulls.map((pull) => pull.query.get('epoch'))).toEqual(['', EPOCH]);
    expect(await weights()).toHaveLength(4);
    expect(await state(`cursor:${USER}`)).toBe('4');
    expect(await state(`epoch:${USER}`)).toBe(EPOCH);
    expect(await state(`last_success_at:${USER}`)).toBe(NOW.toISOString());
    expect(await state('applying')).toBeNull();
    expect(await pendingCount(db, USER)).toBe(0);
  });

  it('leaves cursor and data as before when the pull fails halfway', async () => {
    const server = fakeServer({ pageSize: 1 });
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    await runSync(db, context(server));
    server.put('weight_entry', weight('w-2', '2026-12-02', 82));
    server.put('weight_entry', weight('w-3', '2026-12-03', 83));
    const before = server.pulls().length;
    server.state.intercept = (request) =>
      request.path === '/v1/sync/pull' && server.pulls().length === before + 2
        ? new Response('boom', { status: 500 })
        : undefined;

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'server' });
    expect(await weights()).toEqual(['w-1']);
    expect(await state(`cursor:${USER}`)).toBe('1');
  });

  it('applies nothing when a pulled row cannot be stored', async () => {
    const server = fakeServer({ pageSize: 1 });
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    server.put('weight_entry', weight('w-2', '2026-12-02', 1000)); // fuori dal CHECK del telefono

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'invalid' });
    expect(await weights()).toEqual([]);
    expect(await state(`cursor:${USER}`)).toBeNull();
    expect(await state('applying')).toBeNull();
  });

  it('stops when the server never moves its cursor forward', async () => {
    const server = fakeServer();
    server.state.intercept = (request) =>
      request.path === '/v1/sync/pull'
        ? json({ epoch: EPOCH, changes: [], next: 0, has_more: true, reset: false })
        : undefined;
    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'invalid' });
    expect(server.pulls()).toHaveLength(1);
  });

  it('ignores the outbox of other users', async () => {
    const server = fakeServer();
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await setWeight(db, OTHER, '2026-12-05', 70, NOW);

    await runSync(db, context(server));

    const sent = server.pushes().flatMap((push) => push.body!.changes);
    expect(sent.map((change) => change.row.user_id)).toEqual([USER]);
    expect(await pendingCount(db, OTHER)).toBe(1);
  });

  it('drops a pull whose user signed out meanwhile', async () => {
    const server = fakeServer();
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    // Il primo token serve al pull; prima di applicare la sessione non c'è più.
    const tokens = ['tok-1'];
    const outcome = await runSync(
      db,
      context(server, { getToken: async () => tokens.shift() ?? null }),
    );

    expect(outcome).toEqual({ kind: 'failed', reason: 'unauthorized' });
    expect(server.pulls().map((pull) => pull.token)).toEqual(['tok-1']);
    expect(await weights()).toEqual([]);
    expect(await state(`cursor:${USER}`)).toBeNull();
    expect(await state(`epoch:${USER}`)).toBeNull();
  });

  it('stops between pull pages when the session ends', async () => {
    const server = fakeServer({ pageSize: 1 });
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    server.put('weight_entry', weight('w-2', '2026-12-02', 82));
    const tokens = ['tok-1'];
    const outcome = await runSync(
      db,
      context(server, { getToken: async () => tokens.shift() ?? null }),
    );

    expect(outcome).toEqual({ kind: 'failed', reason: 'unauthorized' });
    expect(server.pulls()).toHaveLength(1);
    expect(await weights()).toEqual([]);
  });

  it('sends nothing without a session and asks a fresh token for every request', async () => {
    const server = fakeServer({ pageSize: 1 });
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    expect(await runSync(db, context(server, { getToken: async () => null }))).toEqual({
      kind: 'failed',
      reason: 'unauthorized',
    });
    expect(server.state.requests).toEqual([]);
    expect(await pendingCount(db, USER)).toBe(1);

    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    let issued = 0;
    await runSync(db, context(server, { getToken: async () => `tok-${++issued}` }));
    expect(server.state.requests.map((request) => request.token)).toEqual([
      'tok-1',
      'tok-2',
      'tok-3',
    ]);
  });

  it('full resync on reset removes rows the server no longer has unless queued', async () => {
    const server = fakeServer({ reject: new Set(['w-rejected']) });
    server.put('weight_entry', weight('w-kept', '2026-12-01', 81));
    server.put('weight_entry', weight('w-gone', '2026-12-02', 82));
    await setWeight(db, USER, '2026-12-03', 83, NOW); // la invia questo telefono
    await runSync(db, context(server));
    expect(await weights()).toHaveLength(3);

    // Un generico del catalogo, un altro utente e una riga rifiutata: nessuno va toccato.
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text)
       VALUES ('generico', NULL, 'Mela', 'raw', 'g', 'mela')`,
    );
    await insertWeight(weight('w-other', '2026-12-01', 70, { user_id: OTHER }));
    await insertWeight(weight('w-rejected', '2026-12-04', 84));

    // Il server ha purgato w-gone (un tombstone eliminato altrove) oltre il cursore.
    server.state.rows.delete('weight_entry|w-gone');
    server.state.purgedSeq = 100;
    const cursor = await state(`cursor:${USER}`);

    expect(await runSync(db, context(server))).toEqual({
      kind: 'ok',
      at: NOW.toISOString(),
      pending: 0,
      rejected: 1,
    });

    const pulls = server.pulls().slice(-2);
    expect(pulls.map((pull) => [pull.query.get('since'), pull.query.get('device_id')])).toEqual([
      [cursor, await deviceId(db)],
      ['0', NIL_DEVICE],
    ]);
    expect(await weights()).toHaveLength(3);
    expect(await weights()).toEqual(expect.arrayContaining(['w-kept', 'w-rejected']));
    expect(await weights()).not.toContain('w-gone');
    expect(await weights(OTHER)).toEqual(['w-other']);
    expect(await db.getFirstAsync('SELECT id FROM food WHERE id = ?', 'generico')).not.toBeNull();
    expect(await state(`cursor:${USER}`)).toBe(String(server.state.seq));
  });

  it('keeps a parent the server did not send while a local child still points to it', async () => {
    const server = fakeServer();
    await runSync(db, context(server));
    await db.runAsync(
      `INSERT INTO meal_slot (id, user_id, name, position, expected_time, updated_at)
       VALUES ('slot', ?, 'Colazione', 0, NULL, ?)`,
      USER,
      T1,
    );
    await db.runAsync(
      `INSERT INTO diary_entry (id, user_id, date, meal_slot_id, food_id, food_name, food_state,
         quantity, unit, nutrients_snapshot, created_at, updated_at)
       VALUES ('entry', ?, '2026-12-01', 'slot', 'f', 'Mela', 'raw', 100, 'g', '{}', ?, ?)`,
      USER,
      T1,
      T1,
    );
    await clearQueue();
    await db.runAsync(
      `INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at, last_error)
       VALUES (?, 'diary_entry', '["entry"]', ?, 'check:test')`,
      USER,
      T1,
    );
    server.state.purgedSeq = 100;
    await db.runAsync(`UPDATE sync_state SET value = '5' WHERE key = ?`, `cursor:${USER}`);

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 1 });
    expect(await db.getFirstAsync('SELECT id FROM meal_slot WHERE id = ?', 'slot')).not.toBeNull();
    expect(
      await db.getFirstAsync('SELECT id FROM diary_entry WHERE id = ?', 'entry'),
    ).not.toBeNull();
  });

  it('requeues everything on a new epoch before pulling', async () => {
    const server = fakeServer();
    server.put('weight_entry', weight('w-server', '2026-12-01', 81));
    await setWeight(db, USER, '2026-12-03', 83, NOW);
    await setWeight(db, USER, '2026-12-04', 84, NOW);
    await runSync(db, context(server));
    const local = await weights();
    expect(local).toHaveLength(3);

    // Ripristino da un backup più vecchio: il server non ha più le righe di questo telefono.
    server.state.epoch = RESTORED;
    server.state.rows = new Map(
      [...server.state.rows].filter(([key]) => key === 'weight_entry|w-server'),
    );
    const pushesBefore = server.pushes().length;

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', pending: 0 });

    expect(await weights()).toEqual(local);
    const resent = server
      .pushes()
      .slice(pushesBefore)
      .flatMap((push) => push.body!.changes.map((change) => String(change.row.id)));
    expect(resent.sort()).toEqual([...local].sort());
    expect(server.state.rows.size).toBe(3);
    const last = server.pulls().at(-1)!;
    expect([last.query.get('since'), last.query.get('epoch')]).toEqual(['0', RESTORED]);
    expect(await state(`epoch:${USER}`)).toBe(RESTORED);
  });

  it('stops when the server answers reset again after a full pull', async () => {
    const server = fakeServer();
    server.state.intercept = (request) =>
      request.path === '/v1/sync/pull'
        ? json({ epoch: EPOCH, changes: [], next: 0, has_more: false, reset: true })
        : undefined;
    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'invalid' });
    expect(server.pulls()).toHaveLength(2);
  });

  it('gone wipes nothing by itself', async () => {
    const server = fakeServer();
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    server.state.intercept = () => new Response('', { status: 410 });

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'gone' });
    expect(await weights()).toHaveLength(1);
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('gives the first request of a round 90 s and the next ones 30 s', async () => {
    vi.useFakeTimers();
    const server = fakeServer({ pageSize: 1 });
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    server.put('weight_entry', weight('w-2', '2026-12-02', 82));
    const wait = (ms: number, signal: AbortSignal | null | undefined) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        });
      });
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      // Il primo pull risponde dopo 60 s (il risveglio di Render), il secondo mai.
      await wait(server.state.requests.length === 0 ? 60_000 : 1_000_000, init?.signal);
      return server.fetch(input, init);
    }) as typeof globalThis.fetch;

    let outcome: unknown = null;
    void runSync(db, context(server, { fetch })).then((value) => (outcome = value));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.pulls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(outcome).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(outcome).toEqual({ kind: 'failed', reason: 'offline' });
  });

  it('flags recipes when pulled rows touch them and recomputes after the round', async () => {
    const server = fakeServer();
    server.put('food', personalFood('yogurt', 100));
    let failRecompute = true;
    const flaky: SqlDatabase = {
      ...db,
      withTransactionAsync: (task) =>
        failRecompute ? Promise.reject(new Error('boom')) : db.withTransactionAsync(task),
    };

    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await runSync(flaky, context(server))).toMatchObject({ kind: 'ok' });
    expect(await state('recipes_stale')).toBe('1');
    error.mockRestore();

    failRecompute = false;
    expect(await runSync(flaky, context(server))).toMatchObject({ kind: 'ok' });
    expect(await state('recipes_stale')).toBe('0');
  });
  it('flags recipes when a pushed food comes back stale', async () => {
    const server = fakeServer();
    const food = personalFood('yogurt', 100);
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at,
         updated_at)
       VALUES ('yogurt', ?, 'Yogurt', 'not_applicable', 'g', 'yogurt', 'label', ?, ?)`,
      USER,
      T1,
      T1,
    );
    server.state.intercept = (request) =>
      request.path === '/v1/sync/push'
        ? json({
            results: [
              {
                table: 'food',
                key: { id: 'yogurt' },
                status: 'stale',
                reason: null,
                row: { ...food, updated_at: NOW.toISOString() },
              },
            ],
          })
        : undefined;
    const flaky: SqlDatabase = {
      ...db,
      withTransactionAsync: () => Promise.reject(new Error('boom')),
    };

    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await runSync(flaky, context(server))).toMatchObject({ kind: 'ok', pending: 0 });
    expect(await state('recipes_stale')).toBe('1');
    error.mockRestore();
  });
  it('takes the new-epoch path when the epoch changes in the middle of a pull', async () => {
    const server = fakeServer({ pageSize: 1 });
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    server.put('weight_entry', weight('w-2', '2026-12-02', 82));
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await clearQueue(); // una riga locale già confermata, che il server non ha
    // Il backup viene ripristinato dopo la prima pagina del primo pull di sempre.
    server.state.intercept = (request) => {
      if (request.path === '/v1/sync/pull' && server.pulls().length === 2) {
        server.state.epoch = RESTORED;
      }
      return undefined;
    };

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', pending: 0 });

    expect(await weights()).toHaveLength(3);
    // Le righe della prima pagina non erano ancora applicate: si reinvia solo quella locale.
    const resent = server.pushes().flatMap((push) => push.body!.changes);
    expect(resent.map((change) => change.row.date)).toEqual(['2026-12-05']);
    const asked = server.pulls().map((pull) => [pull.query.get('since'), pull.query.get('epoch')]);
    expect(asked.slice(0, 3)).toEqual([
      ['0', ''],
      ['1', EPOCH],
      ['0', RESTORED],
    ]);
    expect(await state(`epoch:${USER}`)).toBe(RESTORED);
  });

  it('retries the recipes even when the round throws', async () => {
    const server = fakeServer();
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await markRecipesStale(db);
    // La prima transazione sulla connessione principale (l'ack del push) fallisce.
    let calls = 0;
    const broken: SqlDatabase = {
      ...db,
      withTransactionAsync: (task) =>
        ++calls === 1 ? Promise.reject(new Error('disk I/O error')) : db.withTransactionAsync(task),
    };

    await expect(runSync(broken, context(server))).rejects.toThrow('disk I/O error');
    expect(await state('recipes_stale')).toBe('0');
  });

  it('keeps a successful round when the tombstone purge fails', async () => {
    const server = fakeServer();
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    let exclusive = 0;
    const busy: SqlDatabase = {
      ...db,
      // La prima transazione esclusiva applica il pull; la seconda (la pulizia) è occupata.
      withExclusiveTransactionAsync: (task) =>
        ++exclusive === 2
          ? Promise.reject(new Error('database is locked'))
          : db.withExclusiveTransactionAsync(task),
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await runSync(busy, context(server))).toEqual({
      kind: 'ok',
      at: NOW.toISOString(),
      pending: 0,
      rejected: 0,
    });
    expect(await weights()).toEqual(['w-1']);
    expect(await state(`last_success_at:${USER}`)).toBe(NOW.toISOString());
    expect(error).toHaveBeenCalledWith('Pulizia dei tombstone non riuscita', expect.any(Error));
    error.mockRestore();
  });
});

describe('cursor of the first round', () => {
  const sinceOfFirstPull = (server: Server) => server.pulls()[0]?.query.get('since');

  it('starts from zero while the first pull is not done, even with a saved cursor', async () => {
    const server = fakeServer();
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    await db.runAsync('DELETE FROM sync_state WHERE key = ?', `initial_pull_done:${USER}`);
    await db.runAsync("INSERT INTO sync_state (key, value) VALUES (?, '5')", `cursor:${USER}`);

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok' });
    expect(sinceOfFirstPull(server)).toBe('0');
    expect(await weights()).toEqual(['w-1']);
    expect(await state(`initial_pull_done:${USER}`)).toBe('1');
  });

  it('uses the saved cursor once the first pull is done', async () => {
    const server = fakeServer();
    await db.runAsync("INSERT INTO sync_state (key, value) VALUES (?, '5')", `cursor:${USER}`);

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok' });
    expect(sinceOfFirstPull(server)).toBe('5');
  });
});

describe('after the update that adds the supplements', () => {
  const supplement = {
    id: '0195f1a2-0000-7000-8000-00000000a001',
    user_id: USER,
    name: 'Magnesio',
    brand: null,
    kind: 'magnesium',
    note: null,
    schedule: { versions: [] },
    label_values: null,
    created_at: T1,
    updated_at: T1,
    deleted_at: null,
  };

  it('receives what the old version had skipped, and only once asks for everything', async () => {
    const server = fakeServer();
    server.put('supplement', supplement);
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    // L'app vecchia è già oltre l'integratore; la migrazione 22 ha chiesto il pull completo.
    await db.runAsync("INSERT INTO sync_state (key, value) VALUES (?, '2')", `cursor:${USER}`);
    await db.runAsync(
      "INSERT INTO sync_state (key, value) VALUES (?, 'supplements')",
      resyncKey(USER),
    );

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok' });
    expect(server.pulls()[0]?.query.get('since')).toBe('0');
    expect(await db.getAllAsync('SELECT name, schedule, label_values FROM supplement')).toEqual([
      { name: 'Magnesio', schedule: '{"versions":[]}', label_values: null },
    ]);
    expect(await state(resyncKey(USER))).toBeNull();

    await runSync(db, context(server));
    expect(server.pulls().at(-1)?.query.get('since')).not.toBe('0');
  });
});

describe('syncWithConsent', () => {
  const tables = (server: Server) =>
    server.pushes().map((push) => push.body!.changes.map((change) => change.table));

  it('makes no pull and pushes no health data while consent is needed', async () => {
    const server = fakeServer();
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    await setWeight(db, USER, '2026-12-05', 80, NOW);

    expect(await syncWithConsent(db, context(server))).toEqual({
      kind: 'failed',
      reason: 'consent',
    });
    expect(server.state.requests).toEqual([]);
    expect(await weights()).toHaveLength(1);
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('still sends a local revocation, and nothing else', async () => {
    const server = fakeServer();
    await grantConsent(db, USER, NOW, '1.0.0');
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await revokeConsent(db, USER, NOW);

    expect(await syncWithConsent(db, context(server))).toEqual({
      kind: 'failed',
      reason: 'consent',
    });
    expect(server.pulls()).toEqual([]);
    expect(tables(server)).toEqual([['consent_record']]);
    expect(server.pushes()[0]!.body!.changes[0]!.row.revoked_at).toBe(NOW.toISOString());
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('stops for consent after a policy change, even if the server still has the old one', async () => {
    const server = fakeServer();
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    await grantConsent(db, USER, NOW, '1.0.0');

    expect(await syncWithConsent(db, context(server), 'informativa-nuova')).toEqual({
      kind: 'failed',
      reason: 'consent',
    });
    expect(server.pulls()).toEqual([]);
    expect(await weights()).toEqual([]);
  });

  it.each([
    ['an older policy', { policy_version: '2026-11-28', revoked_at: null }],
    ['a revoked consent', { revoked_at: '2026-12-01T10:00:00.000Z' }],
  ])('keeps syncing on a new phone when the restore brings %s', async (_, old) => {
    const server = fakeServer();
    server.put('consent_record', {
      id: 'c-old',
      user_id: USER,
      purpose: 'health_data',
      policy_version: CURRENT_POLICY_VERSION,
      app_version: '1.0.0',
      age_confirmed: true,
      granted_at: '2026-12-01T09:00:00.000Z',
      created_at: '2026-12-01T09:00:00.000Z',
      updated_at: '2026-12-01T10:00:00.000Z',
      deleted_at: null,
      ...old,
    });
    await grantConsent(db, USER, NOW, '1.0.0');
    expect(await syncWithConsent(db, context(server))).toMatchObject({ kind: 'ok' });
    expect(await db.getAllAsync('SELECT id FROM consent_record')).toHaveLength(2);

    await setWeight(db, USER, '2026-12-05', 80, NOW);
    expect(await syncWithConsent(db, context(server))).toMatchObject({ kind: 'ok', pending: 0 });
    expect(server.live('weight_entry')).toHaveLength(1);
  });

  it('stops every phone after a revocation that did not know their consent', async () => {
    const server = fakeServer();
    const other = openTestDatabase();
    await initDatabase(other);
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    const sync = (phone: SqlDatabase, minutes: number) =>
      syncWithConsent(phone, context(server, { now: () => at(minutes) }));
    await grantConsent(db, USER, at(0), '1.0.0');
    expect(await sync(db, 1)).toMatchObject({ kind: 'ok' });
    await grantConsent(other, USER, at(2), '1.0.0');
    expect(await sync(other, 3)).toMatchObject({ kind: 'ok' });

    // Il primo telefono non ha ancora ricevuto il consenso dato sul secondo.
    await revokeConsent(db, USER, at(4));
    expect(await sync(db, 5)).toMatchObject({ reason: 'consent' });
    await sync(other, 6);
    await setWeight(other, USER, '2026-12-05', 80, at(7));
    expect(await sync(other, 8)).toMatchObject({ reason: 'consent' });
    expect(server.live('weight_entry')).toEqual([]);

    await grantConsent(other, USER, at(9), '1.0.0');
    expect(await sync(other, 10)).toMatchObject({ kind: 'ok', pending: 0 });
    expect(server.live('weight_entry')).toHaveLength(1);
    // Dove si è revocato si resta fermi finché non lo si ridà lì.
    expect(await sync(db, 11)).toMatchObject({ reason: 'consent' });
  });

  describe('with more than one phone', () => {
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    let server: Server;
    let other: SqlDatabase;
    const sync = (phone: SqlDatabase, minutes: number) =>
      syncWithConsent(phone, context(server, { now: () => at(minutes) }));
    const asksConsent = (phone: SqlDatabase) =>
      needsConsent(latestConsent(phone, USER), CURRENT_POLICY_VERSION);
    const stateOf = async (phone: SqlDatabase, key: string) =>
      (
        await phone.getFirstAsync<{ value: string }>(
          'SELECT value FROM sync_state WHERE key = ?',
          key,
        )
      )?.value ?? null;
    const weightsOn = (phone: SqlDatabase) =>
      phone.getAllAsync('SELECT id FROM weight_entry WHERE user_id = ?', USER);

    beforeEach(async () => {
      server = fakeServer({ consent: true });
      other = openTestDatabase();
      await initDatabase(other);
    });

    /** Due telefoni allineati, ognuno con il suo consenso e con quello dell'altro. */
    const bothConsented = async () => {
      await grantConsent(db, USER, at(0), '1.0.0');
      expect(await sync(db, 1)).toMatchObject({ kind: 'ok' });
      await grantConsent(other, USER, at(2), '1.0.0');
      expect(await sync(other, 3)).toMatchObject({ kind: 'ok' });
      expect(await sync(db, 4)).toMatchObject({ kind: 'ok' });
    };

    it('a revocation of rows already revoked elsewhere stops the phone that consented again', async () => {
      await bothConsented();
      await revokeConsent(db, USER, at(5));
      await sync(db, 6);
      await grantConsent(db, USER, at(7), '1.0.0');
      expect(await sync(db, 8)).toMatchObject({ kind: 'ok' });

      // Il secondo telefono non sa né della revoca né del consenso nuovo.
      await revokeConsent(other, USER, at(9));
      expect(await sync(other, 10)).toMatchObject({ reason: 'consent' });
      expect(await rejectedCount(other, USER)).toBe(0);

      await sync(db, 11);
      expect(asksConsent(db)).toBe(true);
    });

    it('sends no data in the first round when its pull brings a revocation', async () => {
      await grantConsent(db, USER, at(0), '1.0.0');
      expect(await sync(db, 1)).toMatchObject({ kind: 'ok' });
      await grantConsent(other, USER, at(2), '1.0.0');
      await setWeight(other, USER, '2026-12-05', 80, at(2));
      await revokeConsent(db, USER, at(3));
      expect(await sync(db, 4)).toMatchObject({ reason: 'consent' });

      expect(await sync(other, 5)).toEqual({ kind: 'failed', reason: 'consent' });
      expect(asksConsent(other)).toBe(true);
      expect(server.pushes().flatMap((push) => push.body!.changes.map((c) => c.table))).toEqual(
        server.pushes().map(() => 'consent_record'),
      );
      expect(await pendingCount(other, USER)).toBeGreaterThan(0);

      // Con un consenso nuovo quello che era rimasto in coda parte.
      await grantConsent(other, USER, at(6), '1.0.0');
      expect(await sync(other, 7)).toMatchObject({ kind: 'ok', pending: 0 });
      expect(server.live('weight_entry')).toHaveLength(1);
    });

    it.each([
      ['with nothing to send', false],
      ['with changes to send, refused before the pull', true],
    ])('learns that every consent was revoked, %s', async (_, pending) => {
      await bothConsented();
      await setWeight(other, USER, '2026-12-04', 81, at(4));
      expect(await sync(other, 5)).toMatchObject({ kind: 'ok', pending: 0 });
      const cursor = await stateOf(other, `cursor:${USER}`);
      await revokeConsent(db, USER, at(6));
      await sync(db, 7);
      if (pending) await setWeight(other, USER, '2026-12-05', 80, at(8));
      const before = await weightsOn(other);

      expect(await sync(other, 9)).toEqual({ kind: 'failed', reason: 'consent' });
      expect(asksConsent(other)).toBe(true);
      expect(await stateOf(other, `cursor:${USER}`)).toBe(cursor);
      expect(await weightsOn(other)).toEqual(before);
      expect(await pendingCount(other, USER)).toBe(pending ? 1 : 0);
      expect(server.live('weight_entry')).toHaveLength(1);

      await grantConsent(other, USER, at(10), '1.0.0');
      expect(await sync(other, 11)).toMatchObject({ kind: 'ok', pending: 0 });
      expect(server.live('weight_entry')).toHaveLength(pending ? 2 : 1);
    });

    it('a refused full pull removes nothing from the phone and is asked again', async () => {
      await bothConsented();
      await setWeight(other, USER, '2026-12-04', 81, at(4));
      expect(await sync(other, 5)).toMatchObject({ kind: 'ok' });
      await other.runAsync("INSERT INTO sync_state (key, value) VALUES (?, 'x')", resyncKey(USER));
      await revokeConsent(db, USER, at(6));
      await sync(db, 7);

      expect(await sync(other, 8)).toMatchObject({ reason: 'consent' });
      expect(asksConsent(other)).toBe(true);
      expect(await weightsOn(other)).toHaveLength(1);
      expect(await stateOf(other, resyncKey(USER))).toBe('x');
    });

    it('a revocation between consent and first pull leaves the restore to do', async () => {
      await grantConsent(db, USER, at(0), '1.0.0');
      await setWeight(db, USER, '2026-12-04', 81, at(0));
      expect(await sync(db, 1)).toMatchObject({ kind: 'ok' });
      await grantConsent(other, USER, at(2), '1.0.0');
      server.state.intercept = (request) => {
        if (request.path !== '/v1/sync/pull') return undefined;
        server.state.intercept = undefined;
        // Il primo telefono, che ha ricevuto anche questo consenso, revoca tutto adesso.
        for (const row of server.live('consent_record')) {
          const stamp = at(3).toISOString();
          server.put('consent_record', { ...row, revoked_at: stamp, updated_at: stamp });
        }
        return undefined;
      };

      expect(await sync(other, 4)).toMatchObject({ reason: 'consent' });
      expect(asksConsent(other)).toBe(true);
      expect(await stateOf(other, `initial_pull_done:${USER}`)).toBeNull();

      await grantConsent(other, USER, at(5), '1.0.0');
      expect(await sync(other, 6)).toMatchObject({ kind: 'ok' });
      expect(await weightsOn(other)).toHaveLength(1);
    });

    it('writes nothing when the user signs out during the refused pull', async () => {
      await bothConsented();
      await revokeConsent(db, USER, at(5));
      await sync(db, 6);
      let signedIn = true;
      server.state.intercept = () => {
        signedIn = false;
        return undefined;
      };
      const getToken = async () => (signedIn ? 'tok' : null);
      expect(await syncWithConsent(other, context(server, { getToken }))).toEqual({
        kind: 'failed',
        reason: 'consent',
      });
      expect(asksConsent(other)).toBe(false);
    });
  });

  it('returns the failure of the consent push', async () => {
    const server = fakeServer();
    await grantConsent(db, USER, NOW, '1.0.0');
    await revokeConsent(db, USER, NOW);
    server.state.intercept = () => new Response('boom', { status: 500 });
    expect(await syncWithConsent(db, context(server))).toEqual({
      kind: 'failed',
      reason: 'server',
    });
  });

  it('runs a full round once consent is active', async () => {
    const server = fakeServer();
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    await grantConsent(db, USER, NOW, '1.0.0');
    expect(await syncWithConsent(db, context(server))).toMatchObject({ kind: 'ok' });
    expect(await weights()).toEqual(['w-1']);
  });
});

describe('discarded changes', () => {
  it('a discarded rejection brings back the server row on the next round', async () => {
    const server = fakeServer({ reject: new Set(['w-1', 'w-new']) });
    server.put('weight_entry', weight('w-1', '2026-12-01', 81));
    await runSync(db, context(server));
    await db.runAsync(
      "UPDATE weight_entry SET kg = 90, updated_at = ? WHERE id = 'w-1'",
      NOW.toISOString(),
    );
    await insertWeight(weight('w-new', '2026-12-02', 82));
    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok', rejected: 2 });

    for (const entry of await rejectedEntries(db, USER)) {
      expect(await discardRejected(db, USER, entry.table, entry.rowKey)).toBe(true);
    }
    const before = server.pulls().length;
    expect(await runSync(db, context(server))).toMatchObject({
      kind: 'ok',
      pending: 0,
      rejected: 0,
    });

    const pulls = server.pulls().slice(before);
    expect(pulls.map((pull) => [pull.query.get('since'), pull.query.get('device_id')])).toEqual([
      ['0', NIL_DEVICE],
    ]);
    expect(await weights()).toEqual(['w-1']);
    const kept = await db.getFirstAsync<{ kg: number }>(
      "SELECT kg FROM weight_entry WHERE id = 'w-1'",
    );
    expect(kept?.kg).toBe(81);
    expect(await state(resyncKey(USER))).toBeNull();

    // Il giro dopo torna al pull normale.
    await runSync(db, context(server));
    expect(server.pulls().at(-1)!.query.get('device_id')).toBe(await deviceId(db));
  });

  it('keeps the full-pull request when the round fails', async () => {
    const server = fakeServer({ reject: new Set(['w-new']) });
    await insertWeight(weight('w-new', '2026-12-02', 82));
    await runSync(db, context(server));
    await discardRejected(db, USER, 'weight_entry', JSON.stringify(['w-new']));
    server.state.intercept = (request) =>
      request.path === '/v1/sync/pull' ? new Response('boom', { status: 500 }) : undefined;

    expect(await runSync(db, context(server))).toEqual({ kind: 'failed', reason: 'server' });
    expect(await state(resyncKey(USER))).not.toBeNull();
    expect(await weights()).toEqual(['w-new']);
  });
});

describe('syncStatus', () => {
  it('reads pending, rejected, the last success and the outbox mark of the user', async () => {
    expect(await syncStatus(db, USER)).toEqual({
      pending: 0,
      rejected: 0,
      lastSuccessAt: null,
      mark: await outboxMark(db, USER),
    });
    const server = fakeServer({ reject: new Set(['w-new']) });
    await insertWeight(weight('w-new', '2026-12-02', 82));
    await runSync(db, context(server));
    await setWeight(db, USER, '2026-12-05', 80, NOW);

    expect(await syncStatus(db, USER)).toEqual({
      pending: 1,
      rejected: 1,
      lastSuccessAt: NOW.toISOString(),
      mark: await outboxMark(db, USER),
    });
    expect((await syncStatus(db, OTHER)).lastSuccessAt).toBeNull();
  });
});

describe('refreshStaleRecipes', () => {
  it('recipes_stale survives a failed recompute and clears after a good one', async () => {
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at,
         updated_at)
       VALUES ('pollo', ?, 'Pollo', 'raw', 'g', 'pollo', 'label', ?, ?)`,
      USER,
      T1,
      T1,
    );
    await db.runAsync(
      `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
       VALUES ('pollo', 'energy_kcal', 100, 'label', 1)`,
    );
    const recipe = await createRecipe(
      db,
      USER,
      { name: 'Pollo al forno', yield: { mode: 'portions', portions: 1 }, items: [] },
      NOW,
    );
    await db.runAsync(
      `INSERT INTO recipe_item (id, user_id, recipe_id, ingredient_food_id, grams_raw, position,
         created_at, updated_at)
       VALUES ('item', ?, ?, 'pollo', 200, 0, ?, ?)`,
      USER,
      recipe,
      T1,
      T1,
    );
    const kcal = async () =>
      (
        await db.getFirstAsync<{ amount_per_100: number }>(
          `SELECT amount_per_100 FROM nutrient_value
           WHERE food_id = ? AND nutrient_code = 'energy_kcal'`,
          recipe,
        )
      )?.amount_per_100 ?? null;

    await refreshStaleRecipes(db); // nessun flag: non ricalcola
    expect(await kcal()).toBeNull();

    await markRecipesStale(db);
    const broken: SqlDatabase = {
      ...db,
      withTransactionAsync: () => Promise.reject(new Error('boom')),
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await refreshStaleRecipes(broken);
    expect(error).toHaveBeenCalledWith('Ricalcolo delle ricette non riuscito', expect.any(Error));
    error.mockRestore();
    expect(await state('recipes_stale')).toBe('1');
    expect(await kcal()).toBeNull();

    await refreshStaleRecipes(db);
    expect(await state('recipes_stale')).toBe('0');
    expect(await kcal()).not.toBeNull();
  });
});

describe('purgeLocalTombstones', () => {
  const old = new Date(NOW.getTime() - 31 * DAY_MS).toISOString();
  const recent = new Date(NOW.getTime() - 29 * DAY_MS).toISOString();

  it('purges local tombstones older than 30 days that are not queued', async () => {
    await insertWeight(weight('old', '2026-11-01', 80, { deleted_at: old, updated_at: old }));
    await insertWeight(weight('queued', '2026-11-02', 80, { deleted_at: old, updated_at: old }));
    await insertWeight(weight('recent', '2026-11-03', 80, { deleted_at: recent }));
    await insertWeight(weight('live', '2026-11-04', 80));
    await insertWeight(
      weight('other', '2026-11-05', 80, { user_id: OTHER, deleted_at: old, updated_at: old }),
    );
    // Un pasto vecchio con una voce vecchia vanno via insieme, figli prima; un pasto a cui
    // punta ancora una voce resta.
    await db.runAsync(
      `INSERT INTO meal_slot (id, user_id, name, position, expected_time, updated_at, deleted_at)
       VALUES ('slot-old', ?, 'Merenda', 0, NULL, ?, ?), ('slot-used', ?, 'Cena', 1, NULL, ?, ?)`,
      USER,
      old,
      old,
      USER,
      old,
      old,
    );
    await db.runAsync(
      `INSERT INTO diary_entry (id, user_id, date, meal_slot_id, food_id, food_name, food_state,
         quantity, unit, nutrients_snapshot, created_at, updated_at, deleted_at)
       VALUES
         ('entry-old', ?, '2026-11-01', 'slot-old', 'f', 'Mela', 'raw', 100, 'g', '{}', ?, ?, ?),
         ('entry-live', ?, '2026-11-01', 'slot-used', 'f', 'Mela', 'raw', 100, 'g', '{}', ?, ?,
          NULL)`,
      USER,
      old,
      old,
      old,
      USER,
      old,
      old,
    );
    // Un alimento personale eliminato, con i suoi valori, e una ricetta eliminata.
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at,
         updated_at, deleted_at)
       VALUES ('food-old', ?, 'Barretta', 'not_applicable', 'g', 'barretta', 'label', ?, ?, ?),
              ('recipe-old', ?, 'Torta', 'not_applicable', 'g', 'torta', 'recipe', ?, ?, ?)`,
      USER,
      old,
      old,
      old,
      USER,
      old,
      old,
      old,
    );
    await db.runAsync(
      `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
       VALUES ('food-old', 'energy_kcal', 400, 'label', 1)`,
    );
    await db.runAsync(
      `INSERT INTO recipe (food_id, user_id, yield_mode, portions, created_at, updated_at)
       VALUES ('recipe-old', ?, 'portions', 1, ?, ?)`,
      USER,
      old,
      old,
    );
    await clearQueue();
    await db.runAsync(
      `INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at)
       VALUES (?, 'weight_entry', '["queued"]', ?)`,
      USER,
      T1,
    );

    await purgeLocalTombstones(db, USER, NOW);

    expect(await weights()).toEqual(['live', 'queued', 'recent']);
    expect(await weights(OTHER)).toEqual(['other']);
    const ids = async (table: string, key = 'id') =>
      (await db.getAllAsync<{ id: string }>(`SELECT ${key} AS id FROM ${table} ORDER BY 1`)).map(
        (row) => row.id,
      );
    expect(await ids('meal_slot')).toEqual(['slot-used']);
    expect(await ids('diary_entry')).toEqual(['entry-live']);
    expect(await ids('food')).toEqual([]);
    expect(await ids('recipe', 'food_id')).toEqual([]);
    expect(await ids('nutrient_value', 'food_id')).toEqual([]);
    // Togliere i valori non rimette in coda l'alimento.
    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toHaveLength(1);
    expect(await state('applying')).toBeNull();
  });

  it('keeps a deleted recipe while it still has ingredients', async () => {
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at,
         updated_at, deleted_at)
       VALUES ('recipe-old', ?, 'Torta', 'not_applicable', 'g', 'torta', 'recipe', ?, ?, ?)`,
      USER,
      old,
      old,
      old,
    );
    await db.runAsync(
      `INSERT INTO recipe (food_id, user_id, yield_mode, portions, created_at, updated_at)
       VALUES ('recipe-old', ?, 'portions', 1, ?, ?)`,
      USER,
      old,
      old,
    );
    await db.runAsync(
      `INSERT INTO recipe_item (id, user_id, recipe_id, ingredient_food_id, grams_raw, position,
         created_at, updated_at)
       VALUES ('item', ?, 'recipe-old', 'farina', 100, 0, ?, ?)`,
      USER,
      old,
      old,
    );
    await clearQueue();

    await purgeLocalTombstones(db, USER, NOW);

    expect(await db.getAllAsync('SELECT food_id FROM recipe')).toHaveLength(1);
    expect(await db.getAllAsync("SELECT id FROM food WHERE id = 'recipe-old'")).toHaveLength(1);
  });

  const WHEY = {
    name: 'Whey',
    brand: null,
    state: 'not_applicable' as const,
    baseUnit: 'g' as const,
    values: { energy_kcal: 400 },
  };

  it('keeps a deleted food that a live recipe still uses', async () => {
    const whey = await createFood(db, USER, WHEY, new Date(old));
    const recipe = await createRecipe(
      db,
      USER,
      {
        name: 'Pancake proteici',
        yield: { mode: 'weight', cookedWeightG: 150 },
        items: [{ foodId: whey, gramsRaw: 30 }],
      },
      new Date(old),
    );
    await deleteFood(db, USER, whey, new Date(old));
    await clearQueue();

    await purgeLocalTombstones(db, USER, NOW);

    expect(await db.getAllAsync('SELECT id FROM food WHERE id = ?', whey)).toHaveLength(1);
    expect(
      await db.getAllAsync('SELECT nutrient_code FROM nutrient_value WHERE food_id = ?', whey),
    ).toHaveLength(1);
    expect((await recipeDetail(db, USER, recipe))?.missingIngredients).toEqual([]);
    expect(await setCookedWeight(db, USER, recipe, 160, NOW)).toBe('updated');
    expect(
      await updateRecipe(
        db,
        USER,
        recipe,
        {
          name: 'Pancake',
          yield: { mode: 'weight', cookedWeightG: 160 },
          items: [{ foodId: whey, gramsRaw: 40 }],
        },
        NOW,
      ),
    ).toBe(true);
  });

  it('keeps a deleted food that a live favorite or saved meal item points to', async () => {
    for (const id of ['fav-food', 'meal-food', 'dead-ref-food']) {
      await db.runAsync(
        `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at,
           updated_at, deleted_at)
         VALUES (?, ?, 'Barretta', 'not_applicable', 'g', 'barretta', 'label', ?, ?, ?)`,
        id,
        USER,
        old,
        old,
        old,
      );
    }
    await db.runAsync(
      `INSERT INTO favorite_food (id, user_id, food_id, food_name, food_state, created_at,
         updated_at, deleted_at)
       VALUES ('fav', ?, 'fav-food', 'Barretta', 'not_applicable', ?, ?, NULL),
              ('fav-dead', ?, 'dead-ref-food', 'Barretta', 'not_applicable', ?, ?, ?)`,
      USER,
      old,
      old,
      USER,
      recent,
      recent,
      recent,
    );
    await db.runAsync(
      `INSERT INTO saved_meal (id, user_id, name, created_at, updated_at)
       VALUES ('meal', ?, 'Spuntino', ?, ?)`,
      USER,
      old,
      old,
    );
    await db.runAsync(
      `INSERT INTO saved_meal_item (id, user_id, saved_meal_id, food_id, food_name, food_state,
         quantity, unit, position, created_at, updated_at)
       VALUES ('item', ?, 'meal', 'meal-food', 'Barretta', 'not_applicable', 50, 'g', 0, ?, ?)`,
      USER,
      old,
      old,
    );
    await clearQueue();

    await purgeLocalTombstones(db, USER, NOW);

    // Un riferimento già eliminato (un tombstone recente) non trattiene l'alimento.
    const foods = await db.getAllAsync<{ id: string }>('SELECT id FROM food ORDER BY id');
    expect(foods.map((food) => food.id)).toEqual(['fav-food', 'meal-food']);
  });

  it('keeps a deleted recipe and its food while another live recipe uses it', async () => {
    const base = await createRecipe(
      db,
      USER,
      { name: 'Impasto', yield: { mode: 'portions', portions: 1 }, items: [] },
      new Date(old),
    );
    await db.runAsync('UPDATE food SET deleted_at = ?, updated_at = ? WHERE id = ?', old, old, base);
    await createRecipe(
      db,
      USER,
      {
        name: 'Pizza',
        yield: { mode: 'portions', portions: 2 },
        items: [{ foodId: base, gramsRaw: 200 }],
      },
      new Date(old),
    );
    await clearQueue();

    await purgeLocalTombstones(db, USER, NOW);

    expect(await db.getAllAsync('SELECT food_id FROM recipe WHERE food_id = ?', base)).toHaveLength(
      1,
    );
    expect(await db.getAllAsync('SELECT id FROM food WHERE id = ?', base)).toHaveLength(1);
  });

  it('removes nothing a live recipe still uses after a reset', async () => {
    const server = fakeServer();
    const whey = await createFood(db, USER, WHEY, NOW);
    await createRecipe(
      db,
      USER,
      {
        name: 'Pancake proteici',
        yield: { mode: 'portions', portions: 1 },
        items: [{ foodId: whey, gramsRaw: 30 }],
      },
      NOW,
    );
    await runSync(db, context(server));
    // Il server ha ancora la ricetta ma non più l'alimento, purgato oltre il cursore.
    server.state.rows.delete(`food|${whey}`);
    server.state.purgedSeq = 100;

    expect(await runSync(db, context(server))).toMatchObject({ kind: 'ok' });
    expect(await db.getAllAsync('SELECT id FROM food WHERE id = ?', whey)).toHaveLength(1);
  });

  it('runs after a successful round', async () => {
    const server = fakeServer();
    await insertWeight(weight('old', '2026-11-01', 80, { deleted_at: old, updated_at: old }));
    await clearQueue();
    await runSync(db, context(server));
    expect(await weights()).toEqual([]);
  });
});

describe('rejectedCount', () => {
  it('counts only the rejected entries of the user', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await setWeight(db, USER, '2026-12-06', 81, NOW);
    await setWeight(db, OTHER, '2026-12-05', 70, NOW);
    const entry = await db.getFirstAsync<{ row_key: string; queued_at: string }>(
      "SELECT row_key, queued_at FROM sync_outbox WHERE user_id = ? AND table_name = 'weight_entry'",
      USER,
    );
    await markRejected(
      db,
      USER,
      { table: 'weight_entry', rowKey: entry!.row_key, queuedAt: entry!.queued_at },
      'check:test',
    );

    expect(await rejectedCount(db, USER)).toBe(1);
    expect(await rejectedCount(db, OTHER)).toBe(0);
    expect(await pendingCount(db, USER)).toBe(1);
  });
});
