import { beforeEach, describe, expect, it } from 'vitest';

import { replaceCatalog } from './catalogStore';
import {
  addEntry,
  deleteEntry,
  ensureMealSlots,
  entriesForDay,
  lastAmounts,
  moveEntry,
  updateEntryQuantity,
} from './diaryStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { queuedKeys } from './sync/syncOutbox';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { snapshotText } from './testing/snapshot';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-11-21T12:30:00.000Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const ALBUME = {
  id: 'albume',
  name: "Albume d'uovo",
  state: 'raw' as const,
  baseUnit: 'g' as const,
  nutrients: [
    { code: 'energy_kcal', amountPer100: 48, provenance: 'reference', confidence: 1 },
    { code: 'protein_g', amountPer100: 10.9, provenance: 'reference', confidence: 1 },
  ],
};

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

async function slotNamed(name: string, user = USER) {
  const slots = await ensureMealSlots(db, user, NOW);
  const slot = slots.find((s) => s.name === name);
  if (!slot) throw new Error(`manca ${name}`);
  return slot;
}

describe('ensureMealSlots', () => {
  it('la prima volta crea i cinque pasti predefiniti, in ordine', async () => {
    const slots = await ensureMealSlots(db, USER, NOW);
    expect(slots.map((s) => [s.name, s.position, s.expectedTime])).toEqual([
      ['Colazione', 0, '07:30'],
      ['Spuntino', 1, '10:30'],
      ['Pranzo', 2, '13:00'],
      ['Merenda', 3, '16:30'],
      ['Cena', 4, '20:00'],
    ]);
  });

  it('le volte successive restituisce gli stessi pasti senza duplicarli', async () => {
    const first = await ensureMealSlots(db, USER, NOW);
    const second = await ensureMealSlots(db, USER, later(5));
    expect(second.map((s) => s.id)).toEqual(first.map((s) => s.id));
  });

  it('ogni utente ha i suoi pasti', async () => {
    const mine = await ensureMealSlots(db, USER, NOW);
    const theirs = await ensureMealSlots(db, OTHER, NOW);
    expect(theirs.map((s) => s.id)).not.toEqual(mine.map((s) => s.id));
  });
});

describe('voci del diario', () => {
  it('addEntry salva la voce con la copia dei valori e la restituisce', async () => {
    const pranzo = await slotNamed('Pranzo');
    const entry = await addEntry(db, {
      userId: USER,
      date: '2026-11-21',
      mealSlotId: pranzo.id,
      food: ALBUME,
      quantity: 300,
      now: NOW,
    });
    expect(entry).toMatchObject({
      date: '2026-11-21',
      mealSlotId: pranzo.id,
      foodId: 'albume',
      foodName: "Albume d'uovo",
      foodState: 'raw',
      quantity: 300,
      unit: 'g',
    });
    expect(entry.snapshot.protein_g).toEqual({
      amount: 10.9,
      provenance: 'reference',
      confidence: 1,
    });
    expect(await entriesForDay(db, USER, '2026-11-21')).toEqual([entry]);
  });

  it('la copia non cambia quando il catalogo viene sostituito (RF-43)', async () => {
    await replaceCatalog(db, snapshotText(), { etag: '"v1"', syncedAt: NOW.toISOString() });
    const pranzo = await slotNamed('Pranzo');
    await addEntry(db, {
      userId: USER,
      date: '2026-11-21',
      mealSlotId: pranzo.id,
      food: ALBUME,
      quantity: 300,
      now: NOW,
    });
    await replaceCatalog(db, snapshotText(undefined, 'v2'), {
      etag: '"v2"',
      syncedAt: later(1).toISOString(),
    });
    const [entry] = await entriesForDay(db, USER, '2026-11-21');
    expect(entry?.snapshot.energy_kcal?.amount).toBe(48);
  });

  it('entriesForDay ordina per pasto e poi per ora di inserimento, solo del giorno e utente', async () => {
    const cena = await slotNamed('Cena');
    const colazione = await slotNamed('Colazione');
    const add = (mealSlotId: string, minutes: number, date = '2026-11-21', userId = USER) =>
      addEntry(db, { userId, date, mealSlotId, food: ALBUME, quantity: 100, now: later(minutes) });
    const c1 = await add(cena.id, 1);
    const b1 = await add(colazione.id, 2);
    const b2 = await add(colazione.id, 3);
    await add(colazione.id, 4, '2026-11-20');
    await add((await slotNamed('Colazione', OTHER)).id, 5, '2026-11-21', OTHER);
    const ids = (await entriesForDay(db, USER, '2026-11-21')).map((e) => e.id);
    expect(ids).toEqual([b1.id, b2.id, c1.id]);
  });

  it('le voci di un pasto eliminato non contano più: non si vedrebbero in nessun pasto', async () => {
    const merenda = await slotNamed('Merenda');
    await addEntry(db, {
      userId: USER,
      date: '2026-11-21',
      mealSlotId: merenda.id,
      food: ALBUME,
      quantity: 100,
      now: NOW,
    });
    await db.runAsync(
      'UPDATE meal_slot SET deleted_at = ? WHERE id = ?',
      later(1).toISOString(),
      merenda.id,
    );
    expect(await entriesForDay(db, USER, '2026-11-21')).toEqual([]);
  });

  it('updateEntryQuantity cambia il peso e aggiorna updated_at', async () => {
    const pranzo = await slotNamed('Pranzo');
    const entry = await addEntry(db, {
      userId: USER,
      date: '2026-11-21',
      mealSlotId: pranzo.id,
      food: ALBUME,
      quantity: 300,
      now: NOW,
    });
    await updateEntryQuantity(db, USER, entry.id, { quantity: 250 }, later(2));
    const [updated] = await entriesForDay(db, USER, '2026-11-21');
    expect(updated?.quantity).toBe(250);
    expect(updated?.updatedAt).toBe(later(2).toISOString());
  });

  it('deleteEntry nasconde la voce ma la tiene per la sincronizzazione; un altro utente non può', async () => {
    const pranzo = await slotNamed('Pranzo');
    const entry = await addEntry(db, {
      userId: USER,
      date: '2026-11-21',
      mealSlotId: pranzo.id,
      food: ALBUME,
      quantity: 300,
      now: NOW,
    });
    expect(await deleteEntry(db, OTHER, entry.id, later(1))).toBe(false);
    expect(await entriesForDay(db, USER, '2026-11-21')).toHaveLength(1);
    expect(await deleteEntry(db, USER, entry.id, later(2))).toBe(true);
    expect(await deleteEntry(db, USER, entry.id, later(3))).toBe(false);
    expect(await entriesForDay(db, USER, '2026-11-21')).toEqual([]);
    const row = await db.getFirstAsync<{ deleted_at: string }>(
      'SELECT deleted_at FROM diary_entry WHERE id = ?',
      entry.id,
    );
    expect(row?.deleted_at).toBe(later(2).toISOString());
  });

  it("lastAmounts sono le quantità diverse dell'alimento in ogni pasto, dalla più recente (RF-42)", async () => {
    const pranzo = await slotNamed('Pranzo');
    const cena = await slotNamed('Cena');
    const add = (mealSlotId: string, quantity: number, minutes: number, userId = USER) =>
      addEntry(db, {
        userId,
        date: '2026-11-21',
        mealSlotId,
        food: ALBUME,
        quantity,
        now: later(minutes),
      });
    expect(await lastAmounts(db, USER, 'albume')).toEqual([]);
    await add(pranzo.id, 100, 0);
    await add(pranzo.id, 200, 1);
    await add(pranzo.id, 100, -1);
    const removed = await add(pranzo.id, 300, 2);
    await add(cena.id, 500, 3);
    await deleteEntry(db, USER, removed.id, later(4));
    await add((await slotNamed('Pranzo', OTHER)).id, 900, 5, OTHER);
    expect(await lastAmounts(db, USER, 'albume')).toEqual([
      { mealSlotId: cena.id, amount: { quantity: 500, pieces: null } },
      { mealSlotId: pranzo.id, amount: { quantity: 200, pieces: null } },
      { mealSlotId: pranzo.id, amount: { quantity: 100, pieces: null } },
    ]);
  });
});

describe('moveEntry', () => {
  const DAY = '2026-11-21';
  const add = async (slot: string, minutes = 0, userId = USER) =>
    addEntry(db, {
      userId,
      date: DAY,
      mealSlotId: (await slotNamed(slot, userId)).id,
      food: ALBUME,
      quantity: 200,
      now: later(minutes),
      planItemId: `piano-${minutes}`,
    });
  const move = (id: string, mealSlotId: string, minutes: number, userId = USER) =>
    moveEntry(db, { userId, id, mealSlotId, now: later(minutes) });
  const queued = async () =>
    (await queuedKeys(db, USER, 'diary_entry')).map(({ rowKey }) => JSON.parse(rowKey)[0]);

  it('cambia solo il pasto e updated_at, dice da dove viene e accoda la modifica', async () => {
    const pranzo = await slotNamed('Pranzo');
    const cena = await slotNamed('Cena');
    const entry = await add('Pranzo');
    await db.runAsync('DELETE FROM sync_outbox');
    expect(await move(entry.id, cena.id, 5)).toEqual({ kind: 'moved', from: pranzo.id });
    // Anche la voce del piano resta: senza tornerebbe prevista e si registrerebbe due volte.
    expect(await entriesForDay(db, USER, DAY)).toEqual([
      { ...entry, mealSlotId: cena.id, updatedAt: later(5).toISOString() },
    ]);
    expect(await queued()).toEqual([entry.id]);
  });

  it('nel pasto nuovo sta al posto della sua ora di inserimento', async () => {
    const cena = await slotNamed('Cena');
    const first = await add('Cena', 1);
    const moved = await add('Pranzo', 2);
    const last = await add('Cena', 3);
    await move(moved.id, cena.id, 9);
    const ids = (await entriesForDay(db, USER, DAY)).map(({ id }) => id);
    expect(ids).toEqual([first.id, moved.id, last.id]);
  });

  it('con l’orologio indietro è comunque più nuova della versione di prima', async () => {
    const cena = await slotNamed('Cena');
    const entry = await add('Pranzo', 10);
    await move(entry.id, cena.id, 1);
    const [moved] = await entriesForDay(db, USER, DAY);
    expect(moved?.updatedAt).toBe(new Date(later(10).getTime() + 1).toISOString());
  });

  it('una quantità cambiata dopo lo spostamento non torna sotto la versione del server', async () => {
    const cena = await slotNamed('Cena');
    // Arrivata da un telefono con l'orologio avanti.
    const entry = await add('Pranzo', 10);
    await move(entry.id, cena.id, 1);
    await updateEntryQuantity(db, USER, entry.id, { quantity: 210 }, later(2));
    const [changed] = await entriesForDay(db, USER, DAY);
    expect(changed).toMatchObject({
      mealSlotId: cena.id,
      quantity: 210,
      updatedAt: new Date(later(10).getTime() + 2).toISOString(),
    });
  });

  it('anche una rimozione resta sopra la versione del server', async () => {
    const entry = await add('Pranzo', 10);
    await deleteEntry(db, USER, entry.id, later(2));
    const row = await db.getFirstAsync<{ updated_at: string; deleted_at: string }>(
      'SELECT updated_at, deleted_at FROM diary_entry WHERE id = ?',
      entry.id,
    );
    const above = new Date(later(10).getTime() + 1).toISOString();
    expect(row).toEqual({ updated_at: above, deleted_at: above });
  });

  it('nello stesso pasto non scrive niente', async () => {
    const pranzo = await slotNamed('Pranzo');
    const entry = await add('Pranzo');
    expect(await move(entry.id, pranzo.id, 5)).toEqual({ kind: 'moved', from: pranzo.id });
    expect(await entriesForDay(db, USER, DAY)).toEqual([entry]);
  });

  it('una voce che non c’è più, o di un altro utente, non si sposta', async () => {
    const cena = await slotNamed('Cena');
    const entry = await add('Pranzo');
    const gone = { kind: 'refused', reason: 'entryGone' };
    expect(await move(entry.id, (await slotNamed('Cena', OTHER)).id, 1, OTHER)).toEqual(gone);
    await deleteEntry(db, USER, entry.id, later(2));
    expect(await move(entry.id, cena.id, 3)).toEqual(gone);
  });

  it('si sposta solo in un pasto attivo e proprio, ma si può togliere da uno archiviato', async () => {
    const pranzo = await slotNamed('Pranzo');
    const cena = await slotNamed('Cena');
    const entry = await add('Pranzo');
    const refused = { kind: 'refused', reason: 'mealGone' };
    const change = (column: string, id: string) =>
      db.runAsync(`UPDATE meal_slot SET ${column} = ? WHERE id = ?`, later(1).toISOString(), id);
    await change('archived_at', cena.id);
    expect(await move(entry.id, cena.id, 2)).toEqual(refused);
    expect(await move(entry.id, (await slotNamed('Pranzo', OTHER)).id, 2)).toEqual(refused);
    const merenda = await slotNamed('Merenda');
    await change('archived_at', pranzo.id);
    expect(await move(entry.id, merenda.id, 3)).toEqual({ kind: 'moved', from: pranzo.id });
    await change('deleted_at', cena.id);
    expect(await move(entry.id, cena.id, 4)).toEqual(refused);
    expect((await entriesForDay(db, USER, DAY))[0]?.mealSlotId).toBe(merenda.id);
  });
});

describe('vincoli del database', () => {
  async function insertEntry(overrides: Record<string, unknown>) {
    const pranzo = await slotNamed('Pranzo');
    const row = {
      id: 'e1',
      user_id: USER,
      date: '2026-11-21',
      meal_slot_id: pranzo.id,
      food_id: 'albume',
      food_name: 'Albume',
      food_state: 'raw',
      quantity: 100,
      unit: 'g',
      nutrients_snapshot: '{}',
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      ...overrides,
    };
    const columns = Object.keys(row);
    await db.runAsync(
      `INSERT INTO diary_entry (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      ...(Object.values(row) as (string | number)[]),
    );
  }

  it('rifiuta un peso zero o negativo', async () => {
    await expect(insertEntry({ quantity: 0 })).rejects.toThrow(/diary_entry_quantity_positive/);
  });

  it('rifiuta una data che non è AAAA-MM-GG', async () => {
    await expect(insertEntry({ date: '21/11/2026' })).rejects.toThrow(/diary_entry_date_valid/);
  });

  it('rifiuta una copia dei valori che non è JSON', async () => {
    await expect(insertEntry({ nutrients_snapshot: 'non json' })).rejects.toThrow(
      /diary_entry_snapshot_json/,
    );
  });

  it('rifiuta un pasto senza nome', async () => {
    await expect(
      db.runAsync(
        'INSERT INTO meal_slot (id, user_id, name, position, updated_at) VALUES (?, ?, ?, ?, ?)',
        's1',
        USER,
        '  ',
        0,
        NOW.toISOString(),
      ),
    ).rejects.toThrow(/meal_slot_name_not_blank/);
  });
});
