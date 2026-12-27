/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { keyPragma } from './dbKey';
import {
  initDatabase,
  MIGRATIONS,
  PERSONAL_TABLES,
  SCHEMA_VERSION,
  SYNC_BOOKKEEPING_TABLES,
} from './schema';
import type { SqlDatabase, SqlValue } from './sql';
import { openTestDatabase } from '../testing/nodeDatabase';

const contract = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../../../services/api/tests/fixtures/sync/contract.json', import.meta.url),
    ),
    'utf8',
  ),
) as {
  order: string[];
  tables: Record<string, { columns: Record<string, string>; example: Record<string, unknown> }>;
};

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

async function insertEggWhite(state = 'raw') {
  await db.runAsync(
    'INSERT INTO food (id, user_id, name, state, base_unit, search_text) VALUES (?, NULL, ?, ?, ?, ?)',
    'f1',
    "Albume d'uovo",
    state,
    'g',
    "albume d'uovo",
  );
}

describe('initDatabase', () => {
  it('crea le tabelle e porta user_version a SCHEMA_VERSION', async () => {
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    expect(tables.map((t) => t.name)).toEqual([
      'consent_record',
      'day_plan',
      'day_type',
      'day_type_target',
      'day_type_water',
      'diary_entry',
      'favorite_food',
      'food',
      'meal_slot',
      'nutrient',
      'nutrient_value',
      'plan_item',
      'recipe',
      'recipe_item',
      'saved_meal',
      'saved_meal_item',
      'supplement',
      'supplement_intake',
      'sync_outbox',
      'sync_row_origin',
      'sync_state',
      'user_setting',
      'water_entry',
      'weight_entry',
    ]);
    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(22);
  });

  it('chi trova il database occupato aspetta invece di fallire subito', async () => {
    // Il download del catalogo tiene il database in una transazione esclusiva per qualche
    // secondo: senza attesa la prima lettura del diario fallisce con SQLITE_BUSY.
    const row = await db.getFirstAsync<{ timeout: number }>('PRAGMA busy_timeout');
    expect(row?.timeout).toBeGreaterThanOrEqual(5000);
  });

  it('rieseguita non tocca i dati', async () => {
    await db.runAsync(
      'INSERT INTO nutrient (code, name, unit, display_order) VALUES (?, ?, ?, ?)',
      'caffeine_mg',
      'Caffeina',
      'mg',
      24,
    );
    await initDatabase(db);
    const rows = await db.getAllAsync<{ code: string }>('SELECT code FROM nutrient ORDER BY code');
    expect(rows).toHaveLength(11);
    expect(rows).toContainEqual({ code: 'caffeine_mg' });
  });

  it("ha da subito i nutrienti dell'etichetta, per gli alimenti personali", async () => {
    const rows = await db.getAllAsync<{ code: string }>(
      'SELECT code FROM nutrient ORDER BY display_order',
    );
    expect(rows.map((row) => row.code)).toEqual([
      'energy_kcal',
      'energy_kj',
      'protein_g',
      'carbs_g',
      'sugars_g',
      'fat_g',
      'sat_fat_g',
      'fiber_g',
      'salt_g',
      'sodium_mg',
    ]);
  });

  it('rifiuta uno stato non previsto', async () => {
    await expect(insertEggWhite('boiled')).rejects.toThrow(/food_state_valid/);
  });

  it('rifiuta un valore che non è un numero', async () => {
    await insertEggWhite();
    await db.runAsync(
      'INSERT OR IGNORE INTO nutrient (code, name, unit, display_order) VALUES (?, ?, ?, ?)',
      'protein_g',
      'Proteine',
      'g',
      0,
    );
    await expect(
      db.runAsync(
        'INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence) VALUES (?, ?, ?, ?, ?)',
        'f1',
        'protein_g',
        'abc',
        'reference',
        0.9,
      ),
    ).rejects.toThrow(/REAL/);
  });

  it('rifiuta una confidenza fuori da 0..1', async () => {
    await insertEggWhite();
    await db.runAsync(
      'INSERT OR IGNORE INTO nutrient (code, name, unit, display_order) VALUES (?, ?, ?, ?)',
      'protein_g',
      'Proteine',
      'g',
      0,
    );
    await expect(
      db.runAsync(
        'INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence) VALUES (?, ?, ?, ?, ?)',
        'f1',
        'protein_g',
        10.9,
        'reference',
        1.5,
      ),
    ).rejects.toThrow(/nutrient_value_confidence_range/);
  });
});

// Chiave finta a bassa entropia: valida per la forma, e gitleaks non la scambia per un segreto.
const KEY = 'ab12'.repeat(16);
const BUSY = 'PRAGMA busy_timeout = 5000';

/**
 * Il database dei test con il registro di ogni istruzione eseguita, transazioni comprese.
 * `cipherVersion` simula la risposta di `PRAGMA cipher_version`: null come SQLite senza
 * SQLCipher (node:sqlite), una stringa come il binario di expo-sqlite con SQLCipher.
 */
function recordingDatabase(cipherVersion: string | null = null) {
  const statements: string[] = [];
  function record(target: SqlDatabase): SqlDatabase {
    return {
      execAsync(source) {
        statements.push(source);
        return target.execAsync(source);
      },
      runAsync(source, ...params) {
        statements.push(source);
        return target.runAsync(source, ...params);
      },
      getAllAsync<T>(source: string, ...params: SqlValue[]) {
        statements.push(source);
        return target.getAllAsync<T>(source, ...params);
      },
      async getFirstAsync<T>(source: string, ...params: SqlValue[]) {
        statements.push(source);
        if (/^PRAGMA cipher_version$/i.test(source.trim())) {
          return (cipherVersion === null ? null : { cipher_version: cipherVersion }) as T | null;
        }
        return target.getFirstAsync<T>(source, ...params);
      },
      getFirstSync<T>(source: string, ...params: SqlValue[]) {
        statements.push(source);
        return target.getFirstSync<T>(source, ...params);
      },
      withExclusiveTransactionAsync: (task) =>
        target.withExclusiveTransactionAsync((txn) => task(record(txn))),
      withTransactionAsync: (task) => target.withTransactionAsync((txn) => task(record(txn))),
    };
  }
  const inner = openTestDatabase();
  return { db: record(inner), inner, statements };
}

describe('initDatabase con la chiave del database cifrato (RNF-15)', () => {
  it('con la chiave la prima istruzione è esattamente PRAGMA key', async () => {
    const { db: keyed, statements } = recordingDatabase();
    await initDatabase(keyed, { key: KEY, requireCipher: false });
    expect(statements[0]).toBe(keyPragma(KEY));
    expect(statements.filter((s) => s.includes('PRAGMA key'))).toHaveLength(1);
  });

  it('con la chiave legge subito il database, così una chiave sbagliata emerge qui', async () => {
    const { db: keyed, statements } = recordingDatabase();
    await initDatabase(keyed, { key: KEY, requireCipher: false });
    expect(statements.slice(1, 3)).toEqual([BUSY, 'SELECT count(*) FROM sqlite_master']);
  });

  it('senza chiave la prima istruzione è l’attesa: anche journal_mode legge il file', async () => {
    const { db: plain, statements } = recordingDatabase();
    await initDatabase(plain);
    expect(statements[0]).toBe(BUSY);
  });

  it('senza chiave nessuna istruzione contiene PRAGMA key', async () => {
    for (const options of [undefined, {}, { key: null }, { key: null, requireCipher: true }]) {
      const { db: plain, statements } = recordingDatabase();
      await initDatabase(plain, options);
      expect(statements.some((s) => s.includes('PRAGMA key'))).toBe(false);
      expect(statements.some((s) => s.includes('cipher_version'))).toBe(false);
    }
  });

  it('se SQLCipher manca e serve, fallisce con un errore chiaro e non migra nulla', async () => {
    // Un binario senza SQLCipher ignora PRAGMA key: si scriverebbe in chiaro credendo di cifrare.
    const { db: keyed, inner, statements } = recordingDatabase(null);
    await expect(initDatabase(keyed, { key: KEY, requireCipher: true })).rejects.toThrow(
      /SQLCipher/,
    );
    expect(statements).toEqual([keyPragma(KEY), BUSY, 'PRAGMA cipher_version']);
    const version = await inner.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(0);
    const tables = await inner.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table'");
    expect(tables).toEqual([]);
  });

  it('con SQLCipher presente controlla la versione e poi migra', async () => {
    const { db: keyed, statements } = recordingDatabase('4.10.0 community');
    await initDatabase(keyed, { key: KEY, requireCipher: true });
    expect(statements.slice(0, 4)).toEqual([
      keyPragma(KEY),
      BUSY,
      'PRAGMA cipher_version',
      'SELECT count(*) FROM sqlite_master',
    ]);
    const version = await keyed.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
  });

  it('senza requireCipher, su node:sqlite, lo schema migra normalmente', async () => {
    // Le pragma sconosciute sono no-op in SQLite: PRAGMA key qui non fa nulla.
    const { db: keyed } = recordingDatabase();
    await initDatabase(keyed, { key: KEY, requireCipher: false });
    const version = await keyed.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    const busy = await keyed.getFirstAsync<{ timeout: number }>('PRAGMA busy_timeout');
    expect(busy?.timeout).toBeGreaterThanOrEqual(5000);
  });
});

describe('migrazione alla versione 2', () => {
  it('migra un database della versione 1 senza perdere il catalogo', async () => {
    const old = openTestDatabase();
    await old.execAsync(MIGRATIONS[0] ?? '');
    await old.execAsync('PRAGMA user_version = 1');
    await old.runAsync(
      "INSERT INTO food (id, name, state, base_unit, search_text) VALUES ('f1', 'Albume d''uovo', 'raw', 'g', 'albume d''uovo')",
    );
    await initDatabase(old);
    const version = await old.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(await old.getFirstAsync("SELECT name, source FROM food WHERE id = 'f1'")).toEqual({
      name: "Albume d'uovo",
      source: null,
    });
  });

  it('rifiuta una fonte sconosciuta', async () => {
    await expect(
      db.runAsync(
        "INSERT INTO food (id, name, state, base_unit, search_text, source) VALUES ('f2', 'Pane', 'not_applicable', 'g', 'pane', 'wiki')",
      ),
    ).rejects.toThrow(/food_source_valid/);
  });
});

describe('migrazione alla versione 3', () => {
  it('migra un database della versione 2 senza perdere il catalogo', async () => {
    const old = openTestDatabase();
    await old.execAsync(MIGRATIONS[0] ?? '');
    await old.execAsync(MIGRATIONS[1] ?? '');
    await old.execAsync('PRAGMA user_version = 2');
    await old.runAsync(
      "INSERT INTO food (id, name, state, base_unit, search_text, source) VALUES ('f1', 'Broccoli', 'cooked', 'g', 'broccoli', 'ciqual')",
    );
    await initDatabase(old);
    const version = await old.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(await old.getFirstAsync("SELECT name, cooking FROM food WHERE id = 'f1'")).toEqual({
      name: 'Broccoli',
      cooking: null,
    });
  });

  it('la cottura vale solo per i cotti', async () => {
    await expect(
      db.runAsync(
        "INSERT INTO food (id, name, state, base_unit, search_text, cooking) VALUES ('f2', 'Broccoli', 'raw', 'g', 'broccoli', 'al vapore')",
      ),
    ).rejects.toThrow(/food_cooking_valid/);
  });

  it('rifiuta una cottura vuota', async () => {
    await expect(
      db.runAsync(
        "INSERT INTO food (id, name, state, base_unit, search_text, cooking) VALUES ('f3', 'Broccoli', 'cooked', 'g', 'broccoli', ' ')",
      ),
    ).rejects.toThrow(/food_cooking_valid/);
  });
});

describe('migrazione alla versione 14', () => {
  it('la porzione dichiarata è positiva e il nome non sta senza grammi', async () => {
    const insert = (id: string, serving: string) =>
      db.runAsync(
        `INSERT INTO food (id, name, state, base_unit, search_text, serving_g, serving_name)
         VALUES ('${id}', 'Skyr', 'not_applicable', 'g', 'skyr', ${serving})`,
      );
    await expect(insert('p1', "0, 'vasetto'")).rejects.toThrow(/food_serving_positive/);
    await expect(insert('p2', '-5, NULL')).rejects.toThrow(/food_serving_positive/);
    await expect(insert('p3', "NULL, 'vasetto'")).rejects.toThrow(/food_serving_name_needs_grams/);
    await insert('p4', 'NULL, NULL');
    await insert('p5', '170, NULL');
    await insert('p6', "170, 'vasetto'");
  });
});

describe('migrazione alla versione 15', () => {
  it('migra un database della versione 14 senza perdere i dati', async () => {
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, 14)) await old.execAsync(migration);
    await old.execAsync('PRAGMA user_version = 14');
    await old.runAsync(
      `INSERT INTO weight_entry (id, user_id, date, kg, created_at, updated_at)
       VALUES ('w1', 'u1', '2026-11-28', 82.4, '2026-11-28T08:00:00.000Z', '2026-11-28T08:00:00.000Z')`,
    );
    await old.runAsync(
      "INSERT INTO food (id, name, state, base_unit, search_text, serving_g) VALUES ('f1', 'Skyr', 'not_applicable', 'g', 'skyr', 170)",
    );
    await initDatabase(old);
    const version = await old.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(await old.getFirstAsync("SELECT kg FROM weight_entry WHERE id = 'w1'")).toEqual({
      kg: 82.4,
    });
    expect(await old.getFirstAsync("SELECT serving_g FROM food WHERE id = 'f1'")).toEqual({
      serving_g: 170,
    });
    expect(await old.getAllAsync('SELECT id FROM consent_record')).toEqual([]);
  });
});

describe('migrazione alla versione 16', () => {
  it('aggiunge app_version ai consensi già dati, che restano validi con la versione NULL', async () => {
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, 15)) await old.execAsync(migration);
    await old.execAsync('PRAGMA user_version = 15');
    await old.runAsync(
      `INSERT INTO consent_record (id, user_id, purpose, policy_version, age_confirmed, granted_at,
         created_at, updated_at)
       VALUES ('c1', 'u1', 'health_data', '2026-11-28', 1, '2026-11-28T08:00:00.000Z',
         '2026-11-28T08:00:00.000Z', '2026-11-28T08:00:00.000Z')`,
    );
    await initDatabase(old);
    const version = await old.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(await old.getFirstAsync("SELECT app_version FROM consent_record WHERE id = 'c1'")).toEqual(
      { app_version: null },
    );
  });
});

describe('migrazione alla versione 17', () => {
  const insert = (id: string, user: string | null, barcode: string | null, extra = '') =>
    db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at,
         updated_at, barcode, deleted_at)
       VALUES (?, ?, 'Skyr', 'not_applicable', 'g', 'skyr', 'manual', 'x', 'x', ?, ${extra || 'NULL'})`,
      id,
      user,
      barcode,
    );

  it('migra un database della versione 16: gli alimenti restano, senza barcode', async () => {
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, 16)) await old.execAsync(migration);
    await old.execAsync('PRAGMA user_version = 16');
    await old.runAsync(
      "INSERT INTO food (id, name, state, base_unit, search_text) VALUES ('f1', 'Skyr', 'not_applicable', 'g', 'skyr')",
    );
    await initDatabase(old);
    expect(await old.getFirstAsync("SELECT barcode FROM food WHERE id = 'f1'")).toEqual({
      barcode: null,
    });
  });

  it('un barcode è unico per utente tra gli alimenti non eliminati (food_barcode_once)', async () => {
    await insert('a', 'u1', '3017620422003');
    await expect(insert('b', 'u1', '3017620422003')).rejects.toThrow(/food_barcode_once|food.user_id, food.barcode/);
    await insert('c', 'u2', '3017620422003');
  });

  it('un alimento eliminato libera il barcode, senza barcode nessun limite', async () => {
    await insert('a', 'u1', '3017620422003', "'2026-11-28T08:00:00.000Z'");
    await insert('b', 'u1', '3017620422003');
    await insert('c', 'u1', null);
    await insert('d', 'u1', null);
  });

  it('il barcode è fatto di sole cifre, da 8 a 14 (food_barcode_valid)', async () => {
    await expect(insert('a', 'u1', '123')).rejects.toThrow(/food_barcode_valid/);
    await expect(insert('b', 'u1', '30176204220ab')).rejects.toThrow(/food_barcode_valid/);
    await expect(insert('c', 'u1', '123456789012345')).rejects.toThrow(/food_barcode_valid/);
    await insert('d', 'u1', '96385074');
  });
});

describe('migrazione alla versione 19', () => {
  const PIECE_TABLES = ['plan_item', 'diary_entry', 'recipe_item', 'saved_meal_item'];
  // Gli integratori nascono con la versione 22.
  const TABLES_18 = contract.order.filter((table) => !table.startsWith('supplement'));

  /** Un database pieno della versione 18: una riga per tabella del contratto, coda svuotata. */
  async function fullVersion18(): Promise<SqlDatabase> {
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, 18)) await old.execAsync(migration);
    await old.execAsync('PRAGMA user_version = 18; PRAGMA foreign_keys = OFF;');
    for (const table of TABLES_18) {
      const { columns, example } = contract.tables[table]!;
      const names = Object.keys(columns).filter((c) => c !== 'pieces' && c !== 'piece_name');
      const values = names.map((name): SqlValue => {
        const value = example[name];
        if (typeof value === 'boolean') return value ? 1 : 0;
        return typeof value === 'object' && value !== null
          ? JSON.stringify(value)
          : (value as SqlValue);
      });
      const extra = table === 'food' ? ', search_text' : '';
      await old.runAsync(
        `INSERT INTO ${table} (${names.join(', ')}${extra})
         VALUES (${names.map(() => '?').join(', ')}${extra && ", 'yogurt'"})`,
        ...values,
      );
    }
    await old.execAsync('DELETE FROM sync_outbox');
    return old;
  }

  it('aggiunge i pezzi vuoti senza toccare i dati né rimandare niente al server', async () => {
    const old = await fullVersion18();
    const rows = async () => {
      const found: Record<string, unknown[]> = {};
      for (const table of TABLES_18) {
        found[table] = await old.getAllAsync(`SELECT * FROM ${table}`);
      }
      return found;
    };
    const before = await rows();
    expect(Object.values(before).every((list) => list.length === 1)).toBe(true);

    await initDatabase(old);

    const version = await old.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    const after = await rows();
    for (const table of TABLES_18) {
      const added = PIECE_TABLES.includes(table) ? { pieces: null, piece_name: null }
        : // Aggiunta dalla migrazione 21.
          table === 'food'
          ? { search_visibility: 'normal' }
          : {};
      expect(after[table], table).toEqual(before[table]!.map((row) => ({ ...(row as object), ...added })));
    }
    expect(await old.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
    // I trigger di prima vedono anche le colonne nuove: scriverle accoda la riga.
    await old.runAsync("UPDATE diary_entry SET pieces = 2, piece_name = 'uovo'");
    expect(await old.getAllAsync('SELECT table_name FROM sync_outbox')).toEqual([
      { table_name: 'diary_entry' },
    ]);
  });

  it.each(PIECE_TABLES)('%s: pezzi maggiori di zero, e il nome solo con i pezzi', async (table) => {
    const old = await fullVersion18();
    await initDatabase(old);
    await expect(old.runAsync(`UPDATE ${table} SET pieces = 0`)).rejects.toThrow(
      `${table}_pieces_positive`,
    );
    await expect(old.runAsync(`UPDATE ${table} SET piece_name = 'uovo'`)).rejects.toThrow(
      `${table}_piece_name_needs_pieces`,
    );
    await old.runAsync(`UPDATE ${table} SET pieces = 1.5, piece_name = 'uovo'`);
    await old.runAsync(`UPDATE ${table} SET pieces = 1.5, piece_name = NULL`);
  });

  it("l'app vecchia ignora i pezzi che arrivano dal server", async () => {
    // Le colonne si leggono una volta per tabella: un modulo nuovo, come un'app appena aperta.
    vi.resetModules();
    const { writeWireRow, readWireRow } = await import('../sync/syncRows');
    const old = await fullVersion18();
    const example = contract.tables.diary_entry!.example;
    await writeWireRow(old, 'diary_entry', { ...example, quantity: 120, pieces: 2, piece_name: 'uovo' });
    const read = await readWireRow(
      old,
      example.user_id as string,
      'diary_entry',
      JSON.stringify([example.id]),
    );
    expect(read).toMatchObject({ quantity: 120 });
    // Quello che rimanda non ha i campi: sul server i pezzi si azzerano (contratto, optional).
    expect(read).not.toHaveProperty('pieces');
    expect(read).not.toHaveProperty('piece_name');
    vi.resetModules();
  });
});

describe('migrazione alla versione 22', () => {
  async function version21(): Promise<SqlDatabase> {
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, 21)) await old.execAsync(migration);
    await old.execAsync('PRAGMA user_version = 21');
    return old;
  }

  it('chiede un pull completo a chi ha già fatto il primo, senza toccare cursore e dati', async () => {
    const old = await version21();
    await old.execAsync(`
      INSERT INTO water_entry (id, user_id, date, ml, created_at, updated_at)
        VALUES ('w1', 'u1', '2026-12-25', 500, '2026-12-25T08:00:00.000Z', '2026-12-25T08:00:00.000Z');
      DELETE FROM sync_outbox;
      INSERT INTO sync_state (key, value) VALUES
        ('initial_pull_done:u1', '1'), ('cursor:u1', '42'), ('cursor:u2', '7');
    `);

    await initDatabase(old);

    expect(
      await old.getAllAsync("SELECT key, value FROM sync_state WHERE key LIKE '%:u%' ORDER BY key"),
    ).toEqual([
      { key: 'cursor:u1', value: '42' },
      { key: 'cursor:u2', value: '7' },
      { key: 'initial_pull_done:u1', value: '1' },
      { key: 'resync:u1', value: 'supplements' },
    ]);
    expect(await old.getAllAsync('SELECT id, ml FROM water_entry')).toEqual([
      { id: 'w1', ml: 500 },
    ]);
    expect(await old.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
  });

  it('tiene una richiesta di pull completo che c’era già', async () => {
    const old = await version21();
    await old.execAsync(`INSERT INTO sync_state (key, value) VALUES
      ('initial_pull_done:u1', '1'), ('resync:u1', 'scarto')`);
    await initDatabase(old);
    expect(await old.getAllAsync("SELECT value FROM sync_state WHERE key = 'resync:u1'")).toEqual([
      { value: 'scarto' },
    ]);
  });

  const intake = (id: string, extra: Record<string, SqlValue> = {}) => {
    const row: Record<string, SqlValue> = {
      ...(contract.tables.supplement_intake!.example as Record<string, SqlValue>),
      id,
      ...extra,
    };
    return db.runAsync(
      `INSERT INTO supplement_intake (${Object.keys(row).join(', ')})
       VALUES (${Object.keys(row)
         .map(() => '?')
         .join(', ')})`,
      ...Object.values(row),
    );
  };

  it('una dose si segna una volta al giorno, e ogni scrittura va in coda', async () => {
    await intake('i1');
    await expect(intake('i2')).rejects.toThrow('UNIQUE');
    await db.runAsync("UPDATE supplement_intake SET deleted_at = 'x' WHERE id = 'i1'");
    await intake('i2');
    expect(
      await db.getAllAsync('SELECT table_name, row_key FROM sync_outbox ORDER BY row_key'),
    ).toEqual([
      { table_name: 'supplement_intake', row_key: '["i1"]' },
      { table_name: 'supplement_intake', row_key: '["i2"]' },
    ]);
  });

  it('rifiuta stati, dosi e programmi non validi', async () => {
    await expect(intake('i1', { status: 'forse' })).rejects.toThrow(
      'supplement_intake_status_valid',
    );
    await expect(intake('i1', { dose: 0 })).rejects.toThrow('supplement_intake_dose_positive');
    const supplement = (name: string, schedule: string) =>
      db.runAsync(
        `INSERT INTO supplement (id, user_id, name, schedule, created_at, updated_at)
         VALUES ('s1', 'u1', ?, ?, 'x', 'x')`,
        name,
        schedule,
      );
    await expect(supplement(' ', '{}')).rejects.toThrow('supplement_name_not_blank');
    await expect(supplement('Zinco', '{')).rejects.toThrow('supplement_schedule_json');
  });
});

describe('PERSONAL_TABLES', () => {
  it("comprende i consensi, che sono dati dell'utente", () => {
    expect(PERSONAL_TABLES).toContain('consent_record');
  });

  it('coincide con le tabelle che hanno user_id', async () => {
    const withUserId = await db.getAllAsync<{ name: string }>(
      `SELECT m.name FROM sqlite_master m
       WHERE m.type = 'table'
         AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) WHERE name = 'user_id')
       ORDER BY m.name`,
    );
    // Le tabelle di servizio della sincronizzazione hanno user_id ma non sono dati da esportare.
    const personal = withUserId
      .map((t) => t.name)
      .filter((t) => !SYNC_BOOKKEEPING_TABLES.includes(t));
    expect([...PERSONAL_TABLES].sort()).toEqual(personal);
    expect([...SYNC_BOOKKEEPING_TABLES].sort()).toEqual(['sync_outbox', 'sync_row_origin']);
  });

  it('mette ogni tabella prima di quelle a cui fa riferimento (ordine della pulizia)', async () => {
    for (const table of PERSONAL_TABLES) {
      const refs = await db.getAllAsync<{ table: string }>(
        'SELECT "table" FROM pragma_foreign_key_list(?)',
        table,
      );
      for (const ref of refs) {
        const parent = PERSONAL_TABLES.indexOf(ref.table);
        if (parent >= 0) expect(PERSONAL_TABLES.indexOf(table)).toBeLessThan(parent);
      }
    }
  });
});

describe('migrazione alla versione 20', () => {
  async function version19(): Promise<SqlDatabase> {
    const old = openTestDatabase();
    for (const migration of MIGRATIONS.slice(0, 19)) await old.execAsync(migration);
    await old.execAsync('PRAGMA user_version = 19');
    return old;
  }

  const triggers = (database: SqlDatabase) =>
    database.getAllAsync<{ name: string; sql: string }>(
      `SELECT name, sql FROM sqlite_master
       WHERE type = 'trigger' AND name NOT LIKE 'supplement%' ORDER BY name`,
    );

  it('conserva alimenti, valori e trigger, senza riaccodare niente', async () => {
    const old = await version19();
    await old.execAsync(`
      INSERT INTO food (id, name, state, base_unit, search_text, source)
        VALUES ('f1', 'Riso', 'raw', 'g', 'riso', 'ciqual'), ('f2', 'Pane', 'raw', 'g', 'pane', NULL);
      INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at, updated_at)
        VALUES ('p1', 'u1', 'Skyr mio', 'not_applicable', 'g', 'skyr mio', 'manual',
          '2026-12-01T08:00:00.000Z', '2026-12-01T08:00:00.000Z');
      INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
        VALUES ('p1', 'protein_g', 10, 'manual', 1);
      DELETE FROM sync_outbox;
    `);
    const before = await triggers(old);

    await initDatabase(old);

    expect(await triggers(old)).toEqual(before);
    expect(await old.getAllAsync('SELECT id, source FROM food ORDER BY id')).toEqual([
      { id: 'f1', source: 'ciqual' },
      { id: 'f2', source: null },
      { id: 'p1', source: 'manual' },
    ]);
    expect(await old.getAllAsync('SELECT food_id FROM nutrient_value')).toEqual([
      { food_id: 'p1' },
    ]);
    expect(await old.getAllAsync('SELECT row_key FROM sync_outbox')).toEqual([]);
    expect(await old.getAllAsync('PRAGMA foreign_key_check')).toEqual([]);

    // La coda funziona ancora: per l'alimento personale e per i suoi valori.
    await old.execAsync("UPDATE nutrient_value SET amount_per_100 = 11 WHERE food_id = 'p1'");
    expect(await old.getAllAsync('SELECT table_name, row_key FROM sync_outbox')).toEqual([
      { table_name: 'food', row_key: '["p1"]' },
    ]);
  });

  it('lascia in coda le modifiche non ancora inviate, con tentativi ed errori', async () => {
    const old = await version19();
    await old.execAsync(`
      INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at, updated_at)
        VALUES ('p1', 'u1', 'Skyr mio', 'not_applicable', 'g', 'skyr mio', 'manual',
          '2026-12-01T08:00:00.000Z', '2026-12-01T08:00:00.000Z');
      UPDATE sync_outbox SET attempts = 3, last_error = 'invalid',
        queued_at = '2026-12-01T08:00:00.000Z';
    `);
    const queue = 'SELECT * FROM sync_outbox ORDER BY table_name, row_key';
    const before = await old.getAllAsync(queue);
    expect(before).toMatchObject([{ row_key: '["p1"]', attempts: 3, last_error: 'invalid' }]);

    await initDatabase(old);

    expect(await old.getAllAsync(queue)).toEqual(before);
  });

  it('accetta un alimento del BLS e rifiuta ancora una fonte sconosciuta', async () => {
    const insert = (id: string, source: string) =>
      db.runAsync(
        `INSERT INTO food (id, name, state, base_unit, search_text, source)
         VALUES (?, 'Skyr', 'not_applicable', 'g', 'skyr', ?)`,
        id,
        source,
      );
    await insert('b1', 'bls');
    await expect(insert('b2', 'wiki')).rejects.toThrow(/food_source_valid/);
  });
});
