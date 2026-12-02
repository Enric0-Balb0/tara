import { beforeEach, describe, expect, it } from 'vitest';

import { initDatabase, MIGRATIONS, PERSONAL_TABLES, SCHEMA_VERSION } from './schema';
import type { SqlDatabase } from './sql';
import { openTestDatabase } from './testing/nodeDatabase';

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
      'sync_state',
      'user_setting',
      'water_entry',
      'weight_entry',
    ]);
    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(17);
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
  it("aggiunge app_version ai consensi già dati, che restano validi con la versione NULL", async () => {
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
    expect([...PERSONAL_TABLES].sort()).toEqual(withUserId.map((t) => t.name));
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
