import { beforeEach, describe, expect, it } from 'vitest';

import { createFood, deleteFood } from './foodsStore';
import { foodGroup, pantryFoods, setFoodGroup } from './pantryStore';
import { setFavorite } from './quickStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-23T08:00:00.000Z');
const UOVO = { id: 'uovo', name: 'Uovo di gallina', state: 'raw' as const };

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
  await db.runAsync(
    `INSERT INTO food (id, name, state, base_unit, search_text) VALUES ('uovo', 'Uovo di gallina', 'raw', 'g', 'uovo')`,
  );
  await db.runAsync(
    `INSERT INTO nutrient_value (food_id, nutrient_code, amount_per_100, provenance, confidence)
     VALUES ('uovo', 'energy_kcal', 128, 'reference', 1)`,
  );
});

const create = (name: string, user = USER) =>
  createFood(
    db,
    user,
    { name, brand: null, state: 'not_applicable', baseUnit: 'g', values: { energy_kcal: 60 } },
    NOW,
  );
const names = async () => (await pantryFoods(db, USER)).map(({ name }) => name);

describe('pantryFoods', () => {
  it('mette insieme i propri alimenti e quelli aggiunti dal catalogo', async () => {
    expect(await names()).toEqual([]);
    await create('Skyr bianco');
    await setFavorite(db, USER, UOVO, true, NOW);
    expect(await pantryFoods(db, USER)).toMatchObject([
      { name: 'Skyr bianco', kcal: 60, group: 'dairy' },
      { id: 'uovo', name: 'Uovo di gallina', state: 'raw', kcal: 128, group: 'eggs' },
    ]);
  });

  it('toglie ciò che non è più tra i preferiti e gli alimenti eliminati', async () => {
    const skyr = await create('Skyr bianco');
    await setFavorite(db, USER, UOVO, true, NOW);
    await setFavorite(db, USER, UOVO, false, NOW);
    await deleteFood(db, USER, skyr, NOW);
    expect(await names()).toEqual([]);
  });

  it('un proprio alimento preferito compare una volta, una ricetta mai', async () => {
    const id = await create('Skyr bianco');
    await setFavorite(db, USER, { id, name: 'Skyr bianco', state: 'not_applicable' }, true, NOW);
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at, updated_at)
       VALUES ('torta', ?, 'Torta', 'not_applicable', 'g', 'torta', 'recipe', ?, ?)`,
      USER,
      NOW.toISOString(),
      NOW.toISOString(),
    );
    await setFavorite(db, USER, { id: 'torta', name: 'Torta', state: 'not_applicable' }, true, NOW);
    expect(await names()).toEqual(['Skyr bianco']);
  });

  it('mostra un alimento aggiunto anche prima che arrivi il catalogo', async () => {
    await setFavorite(db, USER, { id: 'riso', name: 'Riso', state: 'raw' }, true, NOW);
    expect(await pantryFoods(db, USER)).toMatchObject([
      { id: 'riso', name: 'Riso', baseUnit: 'g', kcal: null, group: 'grains' },
    ]);
  });

  it('sono in ordine alfabetico, anche un alimento senza fonte', async () => {
    await create('Skyr bianco');
    await create('Bresaola');
    // `source <> 'recipe'` con source NULL non sarebbe vero: l'alimento sparirebbe.
    await db.runAsync(
      `INSERT INTO food (id, user_id, name, state, base_unit, search_text, source, created_at, updated_at)
       VALUES ('senza-fonte', ?, 'Grana', 'not_applicable', 'g', 'grana', NULL, ?, ?)`,
      USER,
      NOW.toISOString(),
      NOW.toISOString(),
    );
    expect(await names()).toEqual(['Bresaola', 'Grana', 'Skyr bianco']);
  });

  it('distingue due varianti cotte con lo stesso nome', async () => {
    for (const cooking of ['al vapore', 'al forno']) {
      await db.runAsync(
        `INSERT INTO food (id, name, state, cooking, base_unit, search_text)
         VALUES (?, 'Carota', 'cooked', ?, 'g', 'carota')`,
        cooking,
        cooking,
      );
      await setFavorite(db, USER, { id: cooking, name: 'Carota', state: 'cooked' }, true, NOW);
    }
    expect((await pantryFoods(db, USER)).map((food) => food.cooking)).toEqual([
      'al forno',
      'al vapore',
    ]);
  });

  it('non mostra gli alimenti di un altro utente', async () => {
    await create('Skyr bianco', OTHER);
    await setFavorite(db, OTHER, UOVO, true, NOW);
    expect(await names()).toEqual([]);
  });
});

describe('categoria scelta a mano', () => {
  it('vince su quella del nome, solo per chi l’ha scelta', async () => {
    await setFavorite(db, USER, UOVO, true, NOW);
    await setFoodGroup(db, USER, 'uovo', 'ready', NOW);
    expect((await pantryFoods(db, USER))[0]?.group).toBe('ready');
    expect(await foodGroup(db, USER, UOVO)).toBe('ready');
    expect(await foodGroup(db, OTHER, UOVO)).toBe('eggs');
  });

  it('riscrivere la stessa non cambia niente, un valore illeggibile non conta', async () => {
    await setFoodGroup(db, USER, 'uovo', 'ready', NOW);
    await setFoodGroup(db, USER, 'uovo', 'ready', new Date(NOW.getTime() + 60_000));
    const row = await db.getFirstAsync<{ updated_at: string }>('SELECT updated_at FROM user_setting');
    expect(row?.updated_at).toBe(NOW.toISOString());
    for (const bad of ['non json', '"boh"', '3']) {
      await db.runAsync('UPDATE user_setting SET value = ?', bad);
      expect(await foodGroup(db, USER, UOVO)).toBe('eggs');
    }
  });
});
