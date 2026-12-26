/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it } from 'vitest';

import { initDatabase, MIGRATIONS, PERSONAL_TABLES } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import { CONTRACT_VERSION, localOnlyColumns, SYNC_TABLES, syncKey } from './syncContract';
import { openTestDatabase } from '../testing/nodeDatabase';

interface ContractTable {
  key: string[];
  columns: Record<string, string>;
  local_only: string[];
  /** Colonne che un'app vecchia non manda: sul server valgono NULL. */
  optional?: string[];
}

const contract = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../../../services/api/tests/fixtures/sync/contract.json', import.meta.url),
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

  it('lets only the pieces be missing from a row, never a column of schema 17', async () => {
    // Schema 17 è il minimo del server: tutto ciò che c'era allora è obbligatorio.
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, 17)) await old.execAsync(migration);
    for (const table of contract.order) {
      const info = await old.getAllAsync<{ name: string }>(
        'SELECT name FROM pragma_table_info(?)',
        table,
      );
      if (info.length === 0) {
        // Tabella nata dopo: un'app che non la conosce non ne manda righe, nessuna colonna manca.
        expect(contract.tables[table]!.optional ?? [], table).toEqual([]);
        continue;
      }
      const known = new Set(info.map((column) => column.name));
      const added = Object.keys(contract.tables[table]!.columns).filter((c) => !known.has(c));
      expect(contract.tables[table]!.optional ?? [], table).toEqual(added);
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
