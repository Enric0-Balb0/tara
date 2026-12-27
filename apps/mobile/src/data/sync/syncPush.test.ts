import { beforeEach, describe, expect, it } from 'vitest';

import { grantConsent } from '../account/consentStore';
import { createFood } from '../foodsStore';
import { createRecipe } from '../recipesStore';
import { addToSavedMeal } from '../savedMealsStore';
import { SCHEMA_VERSION, initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import type { PushBody, PushResult } from './syncApi';
import { deviceId, pendingCount, queuedKeys } from './syncOutbox';
import { applyRows, withApplying } from './syncApply';
import { syncKey } from './syncContract';
import { pushConsent, pushOutbox } from './syncPush';
import { openTestDatabase } from '../testing/nodeDatabase';
import { setWaterIncrements } from '../waterStore';
import { setWeight } from '../weightStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const NOW = new Date('2026-12-05T10:00:00.000Z');
const LATER = '2026-12-05T11:00:00.000Z';

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

type Handler = (body: PushBody) => Promise<Response> | Response;

const respond = (results: PushResult[]) =>
  new Response(JSON.stringify({ results }), { status: 200 });

/** Il server finto: registra i corpi e risponde con `handler`, di default tutto `applied`. */
function server(handler: Handler = (body) => respond(body.changes.map(result('applied')))) {
  const bodies: PushBody[] = [];
  const fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as PushBody;
    bodies.push(body);
    return handler(body);
  }) as typeof globalThis.fetch;
  return {
    bodies,
    opts: { apiUrl: 'http://api.test', fetch, timeoutMs: 1000 },
  };
}

function result(status: string, reason: string | null = null, row: PushResult['row'] = null) {
  return (change: PushBody['changes'][number]): PushResult => ({
    table: change.table,
    key: Object.fromEntries(
      syncKey(change.table).map((column) => [column, String(change.row[column])]),
    ),
    status,
    reason,
    row,
  });
}

async function weightRow() {
  return db.getFirstAsync<{ id: string; kg: number; updated_at: string }>(
    'SELECT id, kg, updated_at FROM weight_entry',
  );
}

describe('pushOutbox', () => {
  it('sends nothing when the queue is empty', async () => {
    const { bodies, opts } = server();
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 0,
      rejected: 0,
      recipesTouched: false,
    });
    expect(bodies).toEqual([]);
  });

  it('sends consent rows first in their own request', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await grantConsent(db, USER, NOW, '1.0.0');
    const { bodies, opts } = server();

    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 2,
      rejected: 0,
      recipesTouched: false,
    });

    expect(bodies.map((body) => body.changes.map((change) => change.table))).toEqual([
      ['consent_record'],
      ['weight_entry'],
    ]);
    expect(bodies[0]).toMatchObject({
      device_id: await deviceId(db),
      schema_version: SCHEMA_VERSION,
    });
    expect(bodies[0]!.changes[0]!.row).toMatchObject({
      user_id: USER,
      age_confirmed: true,
    });
    expect(await pendingCount(db, USER)).toBe(0);
  });

  // RF-33: un pasto creato da zero parte dal suo nome, poi le voci una alla volta.
  it('sends a meal built from scratch before its items, with their pieces', async () => {
    const eggs = await createFood(
      db,
      USER,
      { name: 'Uova', brand: null, state: 'raw', baseUnit: 'g', values: { protein_g: 12 } },
      NOW,
    );
    const pancake = await createRecipe(
      db,
      USER,
      {
        name: 'Pancake',
        yield: { mode: 'portions', portions: 1 },
        items: [{ foodId: eggs, gramsRaw: 60 }],
      },
      NOW,
    );
    const savedMealId = '0195f1a2-0000-7000-8000-0000000000aa';
    const meal = { userId: USER, savedMealId, newName: 'Colazione' };
    await addToSavedMeal(db, {
      ...meal,
      item: {
        foodId: eggs,
        foodName: 'Uova',
        foodState: 'raw',
        quantity: 120,
        pieces: { count: 2, name: 'uovo' },
        unit: 'g',
      },
      now: NOW,
    });
    const { bodies, opts } = server();
    await pushOutbox(db, USER, 'tok', opts);
    expect(bodies.flatMap((body) => body.changes.map((change) => change.table))).toEqual([
      'food',
      'food',
      'recipe',
      'recipe_item',
      'saved_meal',
      'saved_meal_item',
    ]);
    const [mealRow, itemRow] = bodies[0]!.changes.slice(-2).map((change) => change.row);
    expect(mealRow).toMatchObject({ id: savedMealId, user_id: USER, name: 'Colazione' });
    expect(itemRow).toMatchObject({
      saved_meal_id: savedMealId,
      food_id: eggs,
      quantity: 120,
      pieces: 2,
      piece_name: 'uovo',
      position: 0,
    });

    // Una voce aggiunta dopo viaggia da sola: il pasto non è cambiato.
    await addToSavedMeal(db, {
      ...meal,
      item: {
        foodId: pancake,
        foodName: 'Pancake',
        foodState: 'not_applicable',
        quantity: 60,
        pieces: { count: 1, name: 'porzione' },
        unit: 'g',
      },
      now: new Date(LATER),
    });
    await pushOutbox(db, USER, 'tok', opts);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.changes).toEqual([
      {
        table: 'saved_meal_item',
        row: expect.objectContaining({
          saved_meal_id: savedMealId,
          food_id: pancake,
          pieces: 1,
          piece_name: 'porzione',
          position: 1,
        }),
      },
    ]);
    expect(await pendingCount(db, USER)).toBe(0);
  });

  it('pushes only consent rows with pushConsent', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await grantConsent(db, USER, NOW, null);
    const { bodies, opts } = server();
    expect(await pushConsent(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 1,
      rejected: 0,
      recipesTouched: false,
    });
    expect(bodies).toHaveLength(1);
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('keeps a row queued when it changes during the push', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const { opts } = server(async (body) => {
      await setWeight(db, USER, '2026-12-05', 81, new Date(LATER));
      return respond(body.changes.map(result('applied')));
    });
    await pushOutbox(db, USER, 'tok', opts);
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('applies a stale result without requeueing', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const { opts } = server((body) =>
      respond(
        body.changes.map((change) =>
          result('stale', null, { ...change.row, kg: 90, updated_at: LATER })(change),
        ),
      ),
    );
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 1,
      rejected: 0,
      recipesTouched: false,
    });
    expect(await weightRow()).toMatchObject({ kg: 90, updated_at: LATER });
    expect(await pendingCount(db, USER)).toBe(0);
  });

  it('does not count a stale row skipped for a natural key clash', async () => {
    // Una riga cancellata qui (la sua versione è la più vecchia) e una viva con la stessa data.
    await db.runAsync(
      `INSERT INTO weight_entry (id, user_id, date, kg, created_at, updated_at, deleted_at)
       VALUES ('old', ?, '2026-12-05', 80, ?, '2026-12-05T09:00:00.000Z', '2026-12-05T09:00:00.000Z')`,
      USER,
      NOW.toISOString(),
    );
    await db.runAsync(
      `INSERT INTO weight_entry (id, user_id, date, kg, created_at, updated_at)
       VALUES ('rival', ?, '2026-12-05', 82, ?, ?)`,
      USER,
      NOW.toISOString(),
      LATER,
    );
    const { opts } = server((body) =>
      respond(
        body.changes.map((change) =>
          change.row.id === 'old'
            ? result('stale', null, {
                ...change.row,
                kg: 90,
                deleted_at: null,
                updated_at: NOW.toISOString(),
              })(change)
            : result('applied')(change),
        ),
      ),
    );
    // Solo `rival` è stata applicata dal server: `old` esce dalla coda ma non conta.
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 1,
      rejected: 0,
      recipesTouched: false,
    });
    expect(await pendingCount(db, USER)).toBe(0);
    expect(
      await db.getAllAsync(
        'SELECT id, kg, deleted_at IS NULL AS live FROM weight_entry ORDER BY id',
      ),
    ).toEqual([
      { id: 'old', kg: 80, live: 0 },
      { id: 'rival', kg: 82, live: 1 },
    ]);
  });

  it('keeps the local edit of a stale row that changed during the push', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const { opts } = server(async (body) => {
      await setWeight(db, USER, '2026-12-05', 81, new Date(LATER));
      return respond(
        body.changes.map((change) =>
          result('stale', null, { ...change.row, kg: 90, updated_at: LATER })(change),
        ),
      );
    });
    expect(await pushOutbox(db, USER, 'tok', opts)).toMatchObject({ pushed: 0 });
    expect(await weightRow()).toMatchObject({ kg: 81 });
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('reports recipes touched by stale rows', async () => {
    await createFood(
      db,
      USER,
      { name: 'Avena', brand: null, state: 'raw', baseUnit: 'g', values: { protein_g: 13 } },
      NOW,
    );
    const { opts } = server((body) =>
      respond(
        body.changes.map((change) =>
          result('stale', null, { ...change.row, name: 'Avena fine', updated_at: LATER })(change),
        ),
      ),
    );
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 1,
      rejected: 0,
      recipesTouched: true,
    });
  });

  it('does not rename a meal slot again when the phone clock is behind', async () => {
    await db.runAsync(
      `INSERT INTO meal_slot (id, user_id, name, position, updated_at)
       VALUES ('mine', ?, 'Spuntino', 0, ?)`,
      USER,
      NOW.toISOString(),
    );
    // La riga del server è di un'ora dopo l'orologio del telefono.
    const theirs = {
      id: 'theirs',
      user_id: USER,
      name: 'Spuntino',
      position: 1,
      expected_time: null,
      updated_at: LATER,
      deleted_at: null,
      archived_at: null,
    };
    await withApplying(db, async (txn) => {
      await applyRows(txn, USER, [{ table: 'meal_slot', row: theirs }], { now: NOW });
    });
    // Server finto con memoria: una riga più vecchia della sua torna `stale`.
    const stored = new Map<string, Record<string, unknown>>([['theirs', theirs]]);
    const { opts } = server((body) =>
      respond(
        body.changes.map((change) => {
          const own = stored.get(String(change.row.id));
          if (own && String(change.row.updated_at) < String(own.updated_at)) {
            return result('stale', null, own)(change);
          }
          stored.set(String(change.row.id), change.row);
          return result('applied')(change);
        }),
      ),
    );
    await pushOutbox(db, USER, 'tok', { ...opts, now: NOW });
    await pushOutbox(db, USER, 'tok', { ...opts, now: NOW });
    expect(await pendingCount(db, USER)).toBe(0);
    expect(stored.get('theirs')).toMatchObject({
      name: 'Spuntino (2)',
      updated_at: '2026-12-05T11:00:00.001Z',
    });
  });

  it('rejects locally a row too large for any request and sends the rest', async () => {
    await db.runAsync(
      'INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
      USER,
      'huge',
      'x'.repeat(950_000),
      NOW.toISOString(),
    );
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const { bodies, opts } = server();
    expect(await pushOutbox(db, USER, 'tok', opts)).toMatchObject({ pushed: 1, rejected: 1 });
    expect(bodies.flatMap((body) => body.changes.map((change) => change.table))).toEqual([
      'weight_entry',
    ]);
    expect(await db.getAllAsync('SELECT row_key, last_error FROM sync_outbox')).toEqual([
      { row_key: '["huge"]', last_error: 'too_large' },
    ]);
  });

  it('marks rejected rows and does not resend them until they change', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const { bodies, opts } = server((body) =>
      respond(body.changes.map(result('rejected', 'invalid'))),
    );

    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 0,
      rejected: 1,
      recipesTouched: false,
    });
    expect(await db.getAllAsync('SELECT last_error FROM sync_outbox')).toEqual([
      { last_error: 'invalid' },
    ]);

    await pushOutbox(db, USER, 'tok', opts);
    expect(bodies).toHaveLength(1);

    await setWeight(db, USER, '2026-12-05', 81, new Date(LATER));
    await pushOutbox(db, USER, 'tok', opts);
    expect(bodies).toHaveLength(2);
  });

  it('keeps every row of the request queued after a 403, consent included', async () => {
    await grantConsent(db, USER, NOW, null);
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const { opts } = server(() => new Response('{"detail":"Consenso mancante"}', { status: 403 }));
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'failed',
      reason: 'consent',
    });
    expect(await pendingCount(db, USER)).toBe(2);
  });

  it('stops at the first failed request', async () => {
    await grantConsent(db, USER, NOW, null);
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    let calls = 0;
    const { bodies, opts } = server((body) => {
      calls += 1;
      if (calls === 2) return new Response(null, { status: 500 });
      return respond(body.changes.map(result('applied')));
    });
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'failed',
      reason: 'server',
    });
    expect(bodies).toHaveLength(2);
    expect(await pendingCount(db, USER)).toBe(1);
  });

  it('sends at most 500 rows per request', async () => {
    for (let day = 0; day < 501; day++) {
      await db.runAsync(
        `INSERT INTO water_entry (id, user_id, date, ml, created_at, updated_at)
         VALUES (?, ?, '2026-12-05', 250, ?, ?)`,
        `w${String(day).padStart(4, '0')}`,
        USER,
        NOW.toISOString(),
        NOW.toISOString(),
      );
    }
    const { bodies, opts } = server();
    expect(await pushOutbox(db, USER, 'tok', opts)).toMatchObject({
      pushed: 501,
    });
    expect(bodies.map((body) => body.changes.length)).toEqual([500, 1]);
  });

  it('keeps a request under the size limit', async () => {
    const big = 'x'.repeat(400_000);
    for (const key of ['a', 'b', 'c']) {
      await db.runAsync(
        'INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
        USER,
        key,
        big,
        NOW.toISOString(),
      );
    }
    const { bodies, opts } = server();
    await pushOutbox(db, USER, 'tok', opts);
    expect(bodies.map((body) => body.changes.length)).toEqual([2, 1]);
  });

  it('counts the size in UTF-8 bytes, not characters', async () => {
    // 210 000 caratteri ma 420 000 byte: tre insieme starebbero sotto il limite in caratteri.
    const big = 'è😀'.repeat(70_000);
    for (const key of ['a', 'b', 'c']) {
      await db.runAsync(
        'INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
        USER,
        key,
        big,
        NOW.toISOString(),
      );
    }
    const { bodies, opts } = server();
    await pushOutbox(db, USER, 'tok', opts);
    expect(bodies.map((body) => body.changes.length)).toEqual([2, 1]);
  });

  it('acks a stale result that carries no row', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    const { opts } = server((body) => respond(body.changes.map(result('stale'))));
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 1,
      rejected: 0,
      recipesTouched: false,
    });
    expect(await weightRow()).toMatchObject({ kg: 80 });
    expect(await pendingCount(db, USER)).toBe(0);
  });

  it('drops a queued row that no longer exists', async () => {
    await db.runAsync(
      `INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at)
       VALUES (?, 'weight_entry', '["gone"]', ?)`,
      USER,
      NOW.toISOString(),
    );
    const { bodies, opts } = server();
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'ok',
      pushed: 0,
      rejected: 0,
      recipesTouched: false,
    });
    expect(bodies).toEqual([]);
    expect(await db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
  });

  it('treats results that do not match the request as invalid', async () => {
    await setWeight(db, USER, '2026-12-05', 80, NOW);
    await setWaterIncrements(db, USER, [250, 500], NOW);
    const { opts } = server((body) =>
      respond(
        body.changes.map((change) => ({
          ...result('applied')(change),
          key: { id: 'other' },
        })),
      ),
    );
    expect(await pushOutbox(db, USER, 'tok', opts)).toEqual({
      kind: 'failed',
      reason: 'invalid',
    });
    expect(await pendingCount(db, USER)).toBe(2);

    const short = server(() => respond([]));
    expect(await pushOutbox(db, USER, 'tok', short.opts)).toEqual({
      kind: 'failed',
      reason: 'invalid',
    });
    expect(await queuedKeys(db, USER, 'weight_entry')).toHaveLength(1);
  });
});
