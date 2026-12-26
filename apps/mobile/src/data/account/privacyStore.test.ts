import { beforeEach, describe, expect, it } from 'vitest';

import { exportPersonalData, wipePersonalData } from './privacyStore';
import { initDatabase, PERSONAL_TABLES } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import { openTestDatabase } from '../testing/nodeDatabase';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-11-28T09:30:00.000Z');
const STAMP = '2026-11-20T08:00:00.000Z';

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

/** Una riga in ogni tabella personale di `user`, con una catena di chiavi esterne valida. */
async function seed(user: string, tag: string) {
  const slot = `slot-${tag}`;
  const dayType = `dt-${tag}`;
  const food = `food-${tag}`;
  const meal = `meal-${tag}`;
  await db.runAsync(
    'INSERT INTO meal_slot (id, user_id, name, position, updated_at) VALUES (?, ?, ?, 0, ?)',
    slot,
    user,
    `Pranzo ${tag}`,
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO day_type (id, user_id, name, position, updated_at) VALUES (?, ?, ?, 0, ?)',
    dayType,
    user,
    `Allenamento ${tag}`,
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO day_type_target (id, user_id, day_type_id, valid_from, kcal, updated_at) VALUES (?, ?, ?, ?, 2500, ?)',
    `tg-${tag}`,
    user,
    dayType,
    '2026-11-01',
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO day_plan (id, user_id, date, day_type_id, updated_at) VALUES (?, ?, ?, ?, ?)',
    `dp-${tag}`,
    user,
    '2026-11-28',
    dayType,
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO day_type_water (id, user_id, day_type_id, ml, updated_at) VALUES (?, ?, ?, 3000, ?)',
    `dw-${tag}`,
    user,
    dayType,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at, updated_at)
     VALUES (?, ?, ?, 'raw', 'g', ?, 'recipe', ?, ?)`,
    food,
    user,
    `Ricetta ${tag}`,
    `ricetta ${tag}`,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
     VALUES (?, 'protein_g', 20, 'manual', 1)`,
    food,
  );
  await db.runAsync(
    `INSERT INTO recipe (food_id, user_id, yield_mode, portions, created_at, updated_at)
     VALUES (?, ?, 'portions', 2, ?, ?)`,
    food,
    user,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO recipe_item (id, user_id, recipe_id, ingredient_food_id, grams_raw, position, created_at, updated_at)
     VALUES (?, ?, ?, 'catalog-1', 100, 0, ?, ?)`,
    `ri-${tag}`,
    user,
    food,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO plan_item (id, user_id, day_type_id, meal_slot_id, food_id, food_name, food_state,
       quantity, unit, nutrients_snapshot, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'catalog-1', 'Riso', 'raw', 80, 'g', '{}', ?, ?)`,
    `pi-${tag}`,
    user,
    dayType,
    slot,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO diary_entry (id, user_id, date, meal_slot_id, food_id, food_name, food_state,
       quantity, unit, nutrients_snapshot, created_at, updated_at)
     VALUES (?, ?, '2026-11-28', ?, 'catalog-1', 'Riso', 'raw', 80, 'g', '{}', ?, ?)`,
    `de-${tag}`,
    user,
    slot,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO favorite_food (id, user_id, food_id, food_name, food_state, created_at, updated_at)
     VALUES (?, ?, 'catalog-1', 'Riso', 'raw', ?, ?)`,
    `ff-${tag}`,
    user,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO saved_meal (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    meal,
    user,
    `Colazione ${tag}`,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO saved_meal_item (id, user_id, saved_meal_id, food_id, food_name, food_state,
       quantity, unit, position, created_at, updated_at)
     VALUES (?, ?, ?, 'catalog-1', 'Riso', 'raw', 80, 'g', 0, ?, ?)`,
    `si-${tag}`,
    user,
    meal,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO water_entry (id, user_id, date, ml, created_at, updated_at) VALUES (?, ?, ?, 500, ?, ?)',
    `we-${tag}`,
    user,
    '2026-11-28',
    STAMP,
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO weight_entry (id, user_id, date, kg, created_at, updated_at) VALUES (?, ?, ?, 82, ?, ?)',
    `wt-${tag}`,
    user,
    '2026-11-28',
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO supplement (id, user_id, name, schedule, created_at, updated_at)
     VALUES (?, ?, 'Magnesio', '{"versions":[]}', ?, ?)`,
    `su-${tag}`,
    user,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO supplement_intake (id, user_id, date, supplement_id, dose_id, status,
       supplement_name, place, dose, unit, created_at, updated_at)
     VALUES (?, ?, '2026-11-28', ?, 'd1', 'taken', 'Magnesio', 'Cena', 1, 'tablet', ?, ?)`,
    `si-${tag}`,
    user,
    `su-${tag}`,
    STAMP,
    STAMP,
  );
  await db.runAsync(
    'INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
    user,
    'water_steps',
    '[250]',
    STAMP,
  );
  await db.runAsync(
    `INSERT INTO consent_record (id, user_id, purpose, policy_version, app_version, age_confirmed,
       granted_at, created_at, updated_at)
     VALUES (?, ?, 'health_data', '2026-11-28', '1.0.0', 1, ?, ?, ?)`,
    `cr-${tag}`,
    user,
    STAMP,
    STAMP,
    STAMP,
  );
}

async function seedCatalog() {
  await db.runAsync(
    `INSERT INTO food (id, user_id, name, state, base_unit, search_text)
     VALUES ('catalog-1', NULL, 'Riso', 'raw', 'g', 'riso')`,
  );
  await db.runAsync(
    `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
     VALUES ('catalog-1', 'protein_g', 7, 'reference', 1)`,
  );
}

async function count(table: string, user?: string): Promise<number> {
  const row =
    user === undefined
      ? await db.getFirstAsync<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)
      : await db.getFirstAsync<{ n: number }>(
          `SELECT count(*) AS n FROM ${table} WHERE user_id = ?`,
          user,
        );
  return row?.n ?? 0;
}

describe('exportPersonalData', () => {
  it("include la versione dell'app registrata con il consenso", async () => {
    await seed(USER, 'a');
    const exported = await exportPersonalData(db, USER, NOW);
    expect(exported.tables.consent_record?.[0]).toMatchObject({ app_version: '1.0.0' });
  });

  it('contiene ogni tabella personale e nessuna riga di altri utenti', async () => {
    await seedCatalog();
    await seed(USER, 'a');
    await seed(OTHER, 'b');
    const data = await exportPersonalData(db, USER, NOW);

    for (const table of PERSONAL_TABLES) {
      expect(data.tables[table], table).toBeDefined();
      expect(data.tables[table]?.length, table).toBeGreaterThan(0);
      for (const row of data.tables[table] ?? []) expect(row.user_id, table).toBe(USER);
    }
    // Il catalogo non è dell'utente; i nutrienti dei suoi alimenti personali sì.
    expect(data.tables.food?.map((r) => r.id)).toEqual(['food-a']);
    expect(data.tables.nutrient_value?.map((r) => r.food_id)).toEqual(['food-a']);
    expect(JSON.stringify(data)).not.toContain(OTHER);
  });

  it('esporta il barcode degli alimenti personali (RF-10)', async () => {
    await seed(USER, 'a');
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, barcode, created_at, updated_at)
       VALUES ('own-a', ?, 'Nutella', 'not_applicable', 'g', 'nutella', 'open_food_facts', '3017620422003', ?, ?)`,
      USER,
      STAMP,
      STAMP,
    );
    const data = await exportPersonalData(db, USER, NOW);
    expect(data.tables.food?.find((r) => r.id === 'own-a')?.barcode).toBe('3017620422003');
  });

  it('esclude le righe con deleted_at', async () => {
    await seed(USER, 'a');
    await db.runAsync('UPDATE weight_entry SET deleted_at = ? WHERE user_id = ?', STAMP, USER);
    await db.runAsync("UPDATE diary_entry SET deleted_at = ? WHERE id = 'de-a'", STAMP);
    const data = await exportPersonalData(db, USER, NOW);
    expect(data.tables.weight_entry).toEqual([]);
    expect(data.tables.diary_entry).toEqual([]);
    expect(data.tables.water_entry).toHaveLength(1);
  });

  // Le funzioni di eliminazione segnano deleted_at solo sul genitore: i figli di un genitore
  // eliminato sono eliminati anche loro, e l'export non li deve contenere.
  describe('esclude i figli di un genitore eliminato', () => {
    beforeEach(async () => {
      await seedCatalog();
      await seed(USER, 'a');
    });
    const deleteRow = (table: string, id: string) =>
      db.runAsync(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`, STAMP, id);

    it('una ricetta eliminata non esce: né recipe, né recipe_item, né nutrient_value', async () => {
      await deleteRow('food', 'food-a');
      const data = await exportPersonalData(db, USER, NOW);
      expect(data.tables.food).toEqual([]);
      expect(data.tables.recipe).toEqual([]);
      expect(data.tables.recipe_item).toEqual([]);
      expect(data.tables.nutrient_value).toEqual([]);
    });

    it('i valori di un alimento personale eliminato non escono', async () => {
      await db.runAsync(
        `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at, updated_at)
         VALUES ('own-a', ?, 'Skyr', 'not_applicable', 'g', 'skyr', 'manual', ?, ?)`,
        USER,
        STAMP,
        STAMP,
      );
      await db.runAsync(
        `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
         VALUES ('own-a', 'protein_g', 11, 'label', 1)`,
      );
      await deleteRow('food', 'own-a');
      const data = await exportPersonalData(db, USER, NOW);
      expect(data.tables.food?.map((r) => r.id)).toEqual(['food-a']);
      expect(data.tables.nutrient_value?.map((r) => r.food_id)).toEqual(['food-a']);
    });

    it('un tipo di giornata eliminato porta via target, acqua, piano e giorni assegnati', async () => {
      // Deve restare almeno un tipo di giornata (trigger day_type_keep_last).
      await db.runAsync(
        `INSERT INTO day_type (id, user_id, name, position, updated_at)
         VALUES ('dt-a2', ?, 'Riposo a', 1, ?)`,
        USER,
        STAMP,
      );
      await deleteRow('day_type', 'dt-a');
      const data = await exportPersonalData(db, USER, NOW);
      expect(data.tables.day_type?.map((r) => r.id)).toEqual(['dt-a2']);
      expect(data.tables.day_type_target).toEqual([]);
      expect(data.tables.day_type_water).toEqual([]);
      expect(data.tables.plan_item).toEqual([]);
      expect(data.tables.day_plan).toEqual([]);
    });

    it('un pasto salvato eliminato non porta le sue voci', async () => {
      await deleteRow('saved_meal', 'meal-a');
      const data = await exportPersonalData(db, USER, NOW);
      expect(data.tables.saved_meal).toEqual([]);
      expect(data.tables.saved_meal_item).toEqual([]);
    });

    it('un pasto della giornata eliminato non porta voci del diario né del piano', async () => {
      await deleteRow('meal_slot', 'slot-a');
      const data = await exportPersonalData(db, USER, NOW);
      expect(data.tables.meal_slot).toEqual([]);
      expect(data.tables.diary_entry).toEqual([]);
      expect(data.tables.plan_item).toEqual([]);
    });

    it('con i genitori vivi esce tutto', async () => {
      const data = await exportPersonalData(db, USER, NOW);
      for (const table of PERSONAL_TABLES) expect(data.tables[table], table).toHaveLength(1);
      expect(data.tables.nutrient_value).toHaveLength(1);
    });
  });

  it('ha format tara-export versione 1', async () => {
    await seed(USER, 'a');
    const data = await exportPersonalData(db, USER, NOW);
    expect(Object.keys(data)).toEqual(['format', 'version', 'exported_at', 'user_id', 'tables']);
    expect(data.format).toBe('tara-export');
    expect(data.version).toBe(1);
    expect(data.exported_at).toBe('2026-11-28T09:30:00.000Z');
    expect(data.user_id).toBe(USER);
    const foodAt = PERSONAL_TABLES.indexOf('food') + 1;
    expect(Object.keys(data.tables)).toEqual([
      ...PERSONAL_TABLES.slice(0, foodAt),
      'nutrient_value',
      ...PERSONAL_TABLES.slice(foodAt),
    ]);
  });

  it('per un utente senza dati dà tabelle vuote', async () => {
    const data = await exportPersonalData(db, USER, NOW);
    expect(Object.values(data.tables).every((rows) => rows.length === 0)).toBe(true);
  });
});

describe('wipePersonalData', () => {
  it("svuota le tabelle personali dell'utente e lascia catalogo e altri utenti", async () => {
    await seedCatalog();
    await seed(USER, 'a');
    await seed(OTHER, 'b');
    await wipePersonalData(db, USER);

    for (const table of PERSONAL_TABLES) expect(await count(table, USER), table).toBe(0);
    expect(
      await db.getFirstAsync("SELECT 1 FROM nutrient_value WHERE food_id = 'food-a'"),
    ).toBeNull();
    for (const table of PERSONAL_TABLES) expect(await count(table, OTHER), table).toBe(1);
    expect(await count('food')).toBe(2);
    expect(await count('nutrient_value')).toBe(2);
    expect(await count('nutrient')).toBeGreaterThan(0);
  });

  it('cancella anche le righe già eliminate in modo logico', async () => {
    await seed(USER, 'a');
    await db.runAsync('UPDATE weight_entry SET deleted_at = ? WHERE user_id = ?', STAMP, USER);
    await wipePersonalData(db, USER);
    expect(await count('weight_entry')).toBe(0);
  });

  it('rispetta le chiavi esterne: figli prima dei genitori, in una transazione', async () => {
    await seed(USER, 'a');
    await seed(OTHER, 'b');
    const fk = await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
    expect(fk?.foreign_keys).toBe(1);
    await expect(wipePersonalData(db, USER)).resolves.toBeUndefined();
    expect(await db.getAllAsync('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('wipe empties the outbox of the user', async () => {
    await seed(USER, 'a');
    await seed(OTHER, 'b');
    await db.runAsync(
      `INSERT INTO sync_row_origin (user_id, table_name, row_key, origin_device)
       VALUES (?, 'weight_entry', '["w-a"]', 'device'), (?, 'weight_entry', '["w-b"]', 'device')`,
      USER,
      OTHER,
    );
    for (const key of ['cursor', 'epoch', 'last_success_at', 'initial_pull_done']) {
      await db.runAsync(
        "INSERT INTO sync_state (key, value) VALUES (? || ':' || ?, '1'), (? || ':' || ?, '1')",
        key,
        USER,
        key,
        OTHER,
      );
    }
    await db.runAsync("INSERT INTO sync_state (key, value) VALUES ('device_id', 'device')");
    const queued = (user: string) =>
      db.getFirstAsync<{ n: number }>(
        'SELECT count(*) AS n FROM sync_outbox WHERE user_id = ?',
        user,
      );
    expect((await queued(USER))?.n).toBeGreaterThan(0);
    const otherQueued = (await queued(OTHER))?.n;

    await wipePersonalData(db, USER);

    // Anche il food rimesso in coda dal trigger di nutrient_value durante la pulizia.
    expect((await queued(USER))?.n).toBe(0);
    expect((await queued(OTHER))?.n).toBe(otherQueued);
    const origins = await db.getAllAsync<{ user_id: string }>(
      'SELECT user_id FROM sync_row_origin',
    );
    expect(origins).toEqual([{ user_id: OTHER }]);
    // Cursore ed epoch se ne vanno: al prossimo accesso il pull riparte da zero.
    const state = await db.getAllAsync<{ key: string }>('SELECT key FROM sync_state ORDER BY key');
    expect(state.map((row) => row.key)).toEqual([
      `cursor:${OTHER}`,
      'device_id',
      `epoch:${OTHER}`,
      `initial_pull_done:${OTHER}`,
      `last_success_at:${OTHER}`,
    ]);
  });

  it("se una cancellazione fallisce non lascia l'utente a metà", async () => {
    await seed(USER, 'a');
    await db.execAsync(
      `CREATE TRIGGER block_water BEFORE DELETE ON water_entry
       BEGIN SELECT RAISE(ABORT, 'blocked'); END;`,
    );
    await expect(wipePersonalData(db, USER)).rejects.toThrow('blocked');
    expect(await count('diary_entry', USER)).toBe(1);
    expect(await count('meal_slot', USER)).toBe(1);
  });
});
