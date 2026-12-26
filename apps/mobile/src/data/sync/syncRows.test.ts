/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it } from 'vitest';

import { initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import { withApplying } from './syncApply';
import { SYNC_TABLES, syncKey } from './syncContract';
import { readWireRow, versionWins, writeWireRow } from './syncRows';
import { openTestDatabase } from '../testing/nodeDatabase';

const contract = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../../../services/api/tests/fixtures/sync/contract.json', import.meta.url),
    ),
    'utf8',
  ),
) as { tables: Record<string, { example: Record<string, unknown> }> };

const USER = '0190a3c4-0000-7000-8000-000000000001';

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

const rowKeyOf = (table: string, row: Record<string, unknown>) =>
  JSON.stringify(syncKey(table).map((column) => row[column]));

describe('wire rows', () => {
  it('round-trips every contract example through write and read', async () => {
    for (const table of SYNC_TABLES) {
      const example = contract.tables[table]!.example;
      await withApplying(db, async (txn) => {
        await writeWireRow(txn, table, structuredClone(example));
      });
      expect(await readWireRow(db, USER, table, rowKeyOf(table, example)), table).toEqual(example);
    }
  });

  it('derives the search text of a food and replaces its values', async () => {
    const food = structuredClone(contract.tables.food!.example);
    await withApplying(db, async (txn) => {
      await writeWireRow(txn, 'food', food);
      await writeWireRow(txn, 'food', {
        ...food,
        nutrients: [
          {
            code: 'fat_g',
            amount_per_100: 5,
            provenance: 'label',
            confidence: 1,
          },
        ],
      });
    });
    expect(
      await db.getFirstAsync<{ search_text: string }>(
        'SELECT search_text FROM food WHERE id = ?',
        food.id as string,
      ),
    ).toEqual({ search_text: 'yogurt greco\nfage' });
    const read = await readWireRow(db, USER, 'food', rowKeyOf('food', food));
    expect(read?.nutrients).toEqual([
      { code: 'fat_g', amount_per_100: 5, provenance: 'label', confidence: 1 },
    ]);
  });

  it('keeps the barcode of a food on the phone: never sent, never cleared by a pull', async () => {
    const food = structuredClone(contract.tables.food!.example);
    await withApplying(db, async (txn) => {
      await writeWireRow(txn, 'food', food);
      await txn.runAsync("UPDATE food SET barcode = '3017620422003' WHERE id = ?", food.id as string);
      await writeWireRow(txn, 'food', { ...food, name: 'Yogurt', barcode: '96385074' });
    });
    expect(
      await db.getFirstAsync('SELECT name, barcode FROM food WHERE id = ?', food.id as string),
    ).toEqual({ name: 'Yogurt', barcode: '3017620422003' });
    expect(await readWireRow(db, USER, 'food', rowKeyOf('food', food))).not.toHaveProperty(
      'barcode',
    );
  });

  it('omits the values of a recipe and keeps its local ones', async () => {
    const food: Record<string, unknown> = {
      ...structuredClone(contract.tables.food!.example),
      source: 'recipe',
    };
    delete food.nutrients;
    await withApplying(db, async (txn) => {
      await writeWireRow(txn, 'food', food);
      await txn.runAsync(
        `INSERT INTO nutrient_value VALUES (?, 'protein_g', 3, 'estimated', 1)`,
        food.id as string,
      );
      await writeWireRow(txn, 'food', { ...food, name: 'Torta' });
    });
    const read = await readWireRow(db, USER, 'food', rowKeyOf('food', food));
    expect(read).not.toHaveProperty('nutrients');
    expect(read?.name).toBe('Torta');
    expect(
      await db.getAllAsync(
        'SELECT nutrient_code FROM nutrient_value WHERE food_id = ?',
        food.id as string,
      ),
    ).toHaveLength(1);
  });

  it('ignores columns the table does not have', async () => {
    const slot = {
      ...contract.tables.meal_slot!.example,
      origin_device: 'x',
      search_text: 'y',
    };
    await withApplying(db, async (txn) => {
      await writeWireRow(txn, 'meal_slot', slot);
    });
    expect(await readWireRow(db, USER, 'meal_slot', rowKeyOf('meal_slot', slot))).toEqual(
      contract.tables.meal_slot!.example,
    );
  });

  it('reads nothing for a missing row or another user', async () => {
    const setting = contract.tables.user_setting!.example;
    await withApplying(db, async (txn) => {
      await writeWireRow(txn, 'user_setting', setting);
    });
    const key = rowKeyOf('user_setting', setting);
    expect(await readWireRow(db, USER, 'user_setting', key)).toEqual(setting);
    expect(await readWireRow(db, 'someone-else', 'user_setting', key)).toBeNull();
    expect(await readWireRow(db, USER, 'meal_slot', JSON.stringify(['missing']))).toBeNull();
  });
});

describe('versionWins', () => {
  const at = (updated_at: string, origin_device: string) => ({
    updated_at,
    origin_device,
  });

  it('compares the instant first, then the device as lowercase text', () => {
    expect(
      versionWins(at('2026-12-05T10:00:00.001Z', 'a'), at('2026-12-05T10:00:00.000Z', 'b')),
    ).toBe(true);
    expect(
      versionWins(at('2026-12-05T10:00:00.000Z', 'b'), at('2026-12-05T10:00:00.001Z', 'a')),
    ).toBe(false);
    expect(
      versionWins(at('2026-12-05T10:00:00.000Z', 'B'), at('2026-12-05T10:00:00.000Z', 'a')),
    ).toBe(true);
    expect(
      versionWins(at('2026-12-05T10:00:00.000Z', 'a'), at('2026-12-05T10:00:00.000Z', '')),
    ).toBe(true);
    expect(
      versionWins(at('2026-12-05T10:00:00.000Z', 'a'), at('2026-12-05T10:00:00.000Z', 'A')),
    ).toBe(false);
  });
});
