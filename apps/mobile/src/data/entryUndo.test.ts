import { beforeEach, describe, expect, it } from 'vitest';

import {
  addEntry,
  deleteEntry,
  ensureMealSlots,
  entriesForDay,
  updateEntryQuantity,
} from './diaryStore';
import { undoEntries } from './entryUndo';
import { addPlanItem, confirmPlanItem, confirmPlanItems, pendingPlan } from './planStore';
import { copyEntries } from './quickStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import { runSync } from './syncEngine';
import { queuedKeys } from './syncOutbox';
import { trainingAndRest } from './testing/dayTypes';
import { fakeServer, type FakeServer } from './testing/fakeSyncServer';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-23T12:30:00.000Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const YESTERDAY = '2026-12-22';
const TODAY = '2026-12-23';

const food = (id: string, name: string) => ({
  id,
  name,
  state: 'raw' as const,
  baseUnit: 'g' as const,
  nutrients: [{ code: 'protein_g', amountPer100: 10, provenance: 'reference', confidence: 1 }],
});
const RISO = food('riso', 'Riso');
const POLLO = food('pollo', 'Petto di pollo');

let db: SqlDatabase;
let pranzo: string;
let cena: string;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
  const slots = await ensureMealSlots(db, USER, NOW);
  pranzo = slots.find((slot) => slot.name === 'Pranzo')!.id;
  cena = slots.find((slot) => slot.name === 'Cena')!.id;
});

const log = (date: string, item: typeof RISO, now = NOW, userId = USER) =>
  addEntry(db, { userId, date, mealSlotId: pranzo, food: item, quantity: 80, now });

const undo = (kind: 'restore' | 'remove', ids: readonly string[], now = later(10), userId = USER) =>
  undoEntries(db, { userId, undo: { kind, ids }, now });

const names = async (date = TODAY) =>
  (await entriesForDay(db, USER, date)).map((entry) => entry.foodName);

const rows = () =>
  db.getAllAsync<{ id: string; updated_at: string; deleted_at: string | null }>(
    'SELECT id, updated_at, deleted_at FROM diary_entry ORDER BY id',
  );

const queued = async () =>
  (await queuedKeys(db, USER, 'diary_entry')).map(({ rowKey }) => JSON.parse(rowKey)[0] as string);

/** Tutto inviato: da qui in coda c'è solo ciò che cambia. */
const clearQueue = () => db.runAsync('DELETE FROM sync_outbox');

/** Due voci previste a Cena, come "Conferma tutto" le trova. */
async function planned() {
  const [type] = await trainingAndRest(db, USER, NOW);
  const dayTypeId = type!.id;
  for (const [index, item] of [RISO, POLLO].entries()) {
    await addPlanItem(db, {
      userId: USER,
      dayTypeId,
      mealSlotId: cena,
      food: item,
      quantity: 100,
      now: new Date(NOW.getTime() + index),
    });
  }
  const pending = () => pendingPlan(db, USER, TODAY, dayTypeId);
  return { items: await pending(), pending };
}

describe('annullare una rimozione', () => {
  it('la voce torna com’era, con updated_at nuovo e in coda di sincronizzazione', async () => {
    const entry = await log(TODAY, RISO);
    await deleteEntry(db, USER, entry.id, later(1));
    await clearQueue();

    expect(await undo('restore', [entry.id], later(2))).toBe('done');

    expect(await entriesForDay(db, USER, TODAY)).toEqual([
      { ...entry, updatedAt: later(2).toISOString() },
    ]);
    expect(await queued()).toEqual([entry.id]);
  });

  it('con l’orologio indietro la voce tornata è comunque più nuova della rimozione', async () => {
    const entry = await log(TODAY, RISO);
    await deleteEntry(db, USER, entry.id, later(5));
    expect(await undo('restore', [entry.id], later(1))).toBe('done');
    expect((await rows())[0]).toMatchObject({
      deleted_at: null,
      updated_at: new Date(later(5).getTime() + 1).toISOString(),
    });
  });

  it('è rifiutata se la voce del piano è già riconfermata, e non scrive niente', async () => {
    const { items, pending } = await planned();
    const confirm = (minutes: number) =>
      confirmPlanItem(db, { userId: USER, date: TODAY, item: items[0]!, now: later(minutes) });
    const first = await confirm(1);
    await deleteEntry(db, USER, first.id, later(2));
    const second = await confirm(3);
    await clearQueue();
    const before = await rows();

    expect(await undo('restore', [first.id])).toBe('reconfirmed');

    expect(await rows()).toEqual(before);
    expect(await queued()).toEqual([]);
    expect((await entriesForDay(db, USER, TODAY)).map((entry) => entry.id)).toEqual([second.id]);
    expect(await pending()).toHaveLength(1);
  });

  it('una voce del piano non riconfermata torna confermata', async () => {
    const { items, pending } = await planned();
    const entry = await confirmPlanItem(db, {
      userId: USER,
      date: TODAY,
      item: items[0]!,
      now: later(1),
    });
    await deleteEntry(db, USER, entry.id, later(2));
    expect(await pending()).toHaveLength(2);
    expect(await undo('restore', [entry.id])).toBe('done');
    expect((await pending()).map((item) => item.foodName)).toEqual(['Petto di pollo']);
  });

  it('se la voce è già tornata non la tocca', async () => {
    const entry = await log(TODAY, RISO);
    await clearQueue();
    expect(await undo('restore', [entry.id])).toBe('done');
    expect((await rows())[0]?.updated_at).toBe(NOW.toISOString());
    expect(await queued()).toEqual([]);
  });

  it('è rifiutata se il pasto o la voce non ci sono più, o sono di un altro utente', async () => {
    const entry = await log(TODAY, RISO);
    await deleteEntry(db, USER, entry.id, later(1));
    expect(await undo('restore', [entry.id], later(2), OTHER)).toBe('entryGone');
    expect(await undo('restore', ['mai-esistita'])).toBe('entryGone');
    await db.runAsync('UPDATE meal_slot SET deleted_at = ? WHERE id = ?', NOW.toISOString(), pranzo);
    expect(await undo('restore', [entry.id])).toBe('mealGone');
    expect((await rows())[0]?.deleted_at).toBe(later(1).toISOString());
  });
});

describe('annullare una copia', () => {
  it('toglie tutte le voci copiate, e solo quelle', async () => {
    await log(YESTERDAY, RISO);
    await log(YESTERDAY, POLLO, later(1));
    const own = await log(TODAY, RISO, later(2));
    const copied = await copyEntries(db, {
      userId: USER,
      fromDate: YESTERDAY,
      toDate: TODAY,
      now: later(3),
    });
    expect(copied).toHaveLength(2);
    await clearQueue();

    expect(await undo('remove', copied)).toBe('done');

    expect((await entriesForDay(db, USER, TODAY)).map((entry) => entry.id)).toEqual([own.id]);
    expect(await names(YESTERDAY)).toEqual(['Riso', 'Petto di pollo']);
    expect((await queued()).sort()).toEqual([...copied].sort());
  });

  async function copyDay() {
    await log(YESTERDAY, RISO);
    await log(YESTERDAY, POLLO, later(1));
    return copyEntries(db, { userId: USER, fromDate: YESTERDAY, toDate: TODAY, now: later(3) });
  }

  it('con una voce modificata nel frattempo non toglie niente', async () => {
    const copied = await copyDay();
    await updateEntryQuantity(db, USER, copied[1]!, { quantity: 250 }, later(4));
    expect(await undo('remove', copied)).toBe('edited');
    expect(await names()).toEqual(['Riso', 'Petto di pollo']);
  });

  it('una voce già tolta resta tolta, le altre se ne vanno', async () => {
    const copied = await copyDay();
    await deleteEntry(db, USER, copied[0]!, later(4));
    expect(await undo('remove', copied)).toBe('done');
    expect(await names()).toEqual([]);
    const first = (await rows()).find((row) => row.id === copied[0]);
    expect(first?.updated_at).toBe(later(4).toISOString());
  });

  it('se una scrittura fallisce restano tutte', async () => {
    const copied = await copyDay();
    await db.execAsync(`CREATE TRIGGER blocca BEFORE UPDATE ON diary_entry
      WHEN NEW.id = '${copied[1]}' BEGIN SELECT RAISE(ABORT, 'bloccata'); END`);
    await expect(undo('remove', copied)).rejects.toThrow('bloccata');
    expect(await names()).toEqual(['Riso', 'Petto di pollo']);
  });

  it('un altro utente non toglie niente', async () => {
    const copied = await copyDay();
    await undo('remove', copied, later(5), OTHER);
    expect(await names()).toEqual(['Riso', 'Petto di pollo']);
  });
});

describe('annullare "Conferma tutto"', () => {
  it('toglie le voci confermate e le previste tornano; le altre voci restano', async () => {
    const { items, pending } = await planned();
    const own = await log(TODAY, RISO);
    const ids = await confirmPlanItems(db, { userId: USER, date: TODAY, items, now: later(1) });
    expect(await pending()).toEqual([]);

    expect(await undo('remove', ids)).toBe('done');

    expect(await pending()).toEqual(items);
    expect((await entriesForDay(db, USER, TODAY)).map((entry) => entry.id)).toEqual([own.id]);
    // E si possono confermare di nuovo.
    await confirmPlanItems(db, { userId: USER, date: TODAY, items, now: later(11) });
    expect(await pending()).toEqual([]);
  });
});

describe('con la sincronizzazione in mezzo', () => {
  const sync = (server: FakeServer, minutes: number, fetch = server.fetch) =>
    runSync(db, {
      userId: USER,
      getToken: async () => 'tok',
      apiUrl: 'http://api.test',
      now: () => later(minutes),
      fetch,
    });
  const live = (server: FakeServer) => server.live('diary_entry').map((row) => row.id);

  it('la rimozione è già partita: la voce torna anche sul server', async () => {
    const server = fakeServer();
    const entry = await log(TODAY, RISO);
    await deleteEntry(db, USER, entry.id, later(1));
    await sync(server, 2);
    expect(live(server)).toEqual([]);

    expect(await undo('restore', [entry.id], later(3))).toBe('done');
    await sync(server, 4);

    expect(live(server)).toEqual([entry.id]);
    expect(await names()).toEqual(['Riso']);
    expect(await queued()).toEqual([]);
  });

  it('la copia è già partita: annullata se ne va anche dal server', async () => {
    const server = fakeServer();
    const source = await log(YESTERDAY, RISO);
    const day = { userId: USER, fromDate: YESTERDAY, toDate: TODAY, now: later(1) };
    const copied = await copyEntries(db, day);
    await sync(server, 2);
    expect(live(server).sort()).toEqual([source.id, ...copied].sort());

    expect(await undo('remove', copied, later(3))).toBe('done');
    await sync(server, 4);

    expect(live(server)).toEqual([source.id]);
    expect(await names()).toEqual([]);
  });

  it('annullata mentre l’invio è in viaggio, parte con il giro dopo', async () => {
    const server = fakeServer();
    const entry = await log(TODAY, RISO);
    await deleteEntry(db, USER, entry.id, later(1));
    let undone = false;
    const slow = (async (...args: Parameters<typeof fetch>) => {
      const response = await server.fetch(...args);
      if (!undone) {
        undone = true;
        expect(await undo('restore', [entry.id], later(2))).toBe('done');
      }
      return response;
    }) as typeof fetch;

    await sync(server, 3, slow);
    expect(undone).toBe(true);
    expect(await names()).toEqual(['Riso']);
    expect(await queued()).toEqual([entry.id]);

    await sync(server, 4);
    expect(live(server)).toEqual([entry.id]);
  });

  it('una voce copiata e poi modificata su un altro telefono non si perde', async () => {
    const server = fakeServer();
    await log(YESTERDAY, RISO);
    const day = { userId: USER, fromDate: YESTERDAY, toDate: TODAY, now: later(1) };
    const [copied] = await copyEntries(db, day);
    await sync(server, 2);
    const stored = server.live('diary_entry').find((row) => row.id === copied)!;
    server.put('diary_entry', { ...stored, quantity: 250, updated_at: later(3).toISOString() });
    await sync(server, 4);

    expect(await undo('remove', [copied!], later(5))).toBe('edited');
    expect((await entriesForDay(db, USER, TODAY)).map((entry) => entry.quantity)).toEqual([250]);
  });

  it('la voce del piano riconfermata su un altro telefono fa rifiutare il ripristino', async () => {
    const server = fakeServer();
    const { items } = await planned();
    const first = await confirmPlanItem(db, {
      userId: USER,
      date: TODAY,
      item: items[0]!,
      now: later(1),
    });
    await deleteEntry(db, USER, first.id, later(2));
    await sync(server, 3);
    const tombstone = [...server.state.rows.values()].find(({ row }) => row.id === first.id)!.row;
    const theirs = '0195f1a2-0000-7000-8000-0000000000bb';
    const stamp = later(4).toISOString();
    server.put('diary_entry', { ...tombstone, id: theirs, deleted_at: null, updated_at: stamp });
    await sync(server, 5);

    expect(await undo('restore', [first.id], later(6))).toBe('reconfirmed');
    expect((await entriesForDay(db, USER, TODAY)).map((entry) => entry.id)).toEqual([theirs]);
  });
});
