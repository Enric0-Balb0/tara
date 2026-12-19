/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it } from 'vitest';

import { initDatabase, PERSONAL_TABLES } from './schema';
import type { SqlDatabase } from './sql';
import { CONTRACT_VERSION, localOnlyColumns, SYNC_TABLES, syncKey } from './syncContract';
import { openTestDatabase } from './testing/nodeDatabase';

interface ContractTable {
  key: string[];
  columns: Record<string, string>;
  local_only: string[];
}

const contract = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../../services/api/tests/fixtures/sync/contract.json', import.meta.url),
    ),
    'utf8',
  ),
) as { version: number; order: string[]; tables: Record<string, ContractTable> };

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

describe('sync contract', () => {
  it('matches the schema', async () => {
    expect(new Set(SYNC_TABLES)).toEqual(new Set(PERSONAL_TABLES));
    expect(new Set(contract.order)).toEqual(new Set(PERSONAL_TABLES));

    for (const table of SYNC_TABLES) {
      const declared = contract.tables[table];
      expect(declared, table).toBeDefined();
      const info = await db.getAllAsync<{ name: string; notnull: number; pk: number }>(
        'SELECT name, "notnull", pk FROM pragma_table_info(?)',
        table,
      );
      const synced = info.filter((c) => !declared!.local_only.includes(c.name));
      expect(new Set(synced.map((c) => c.name)), table).toEqual(
        new Set(Object.keys(declared!.columns)),
      );
      for (const column of synced) {
        const type = declared!.columns[column.name]!;
        expect(type.endsWith('?'), `${table}.${column.name}`).toBe(column.notnull === 0);
      }
      for (const key of declared!.key) {
        expect(declared!.columns[key], `${table}.${key}`).toBeDefined();
      }
    }
  });

  it('orders parents first', async () => {
    const position = new Map(contract.order.map((table, index) => [table, index]));
    for (const table of contract.order) {
      const parents = await db.getAllAsync<{ table: string }>(
        'SELECT "table" FROM pragma_foreign_key_list(?)',
        table,
      );
      for (const parent of parents) {
        if (!position.has(parent.table)) continue; // nutrient: catalogo, non sincronizzato
        expect(position.get(parent.table)!, `${parent.table} before ${table}`).toBeLessThan(
          position.get(table)!,
        );
      }
    }
  });

  it('is mirrored by the TypeScript constants', () => {
    expect(CONTRACT_VERSION).toBe(contract.version);
    expect([...SYNC_TABLES]).toEqual(contract.order);
    for (const table of contract.order) {
      expect([...syncKey(table)], table).toEqual(contract.tables[table]!.key);
      expect([...localOnlyColumns(table)], table).toEqual(contract.tables[table]!.local_only);
    }
  });

  it('refuses a table that does not sync', () => {
    expect(() => syncKey('nutrient')).toThrow('nutrient');
  });
});
