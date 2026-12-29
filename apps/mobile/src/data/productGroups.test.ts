import { beforeEach, describe, expect, it } from 'vitest';

import type { FoodGroup } from '@/domain/foodGroup';

import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import { createFood, updateFood } from './foodsStore';
import { foodGroup, pantryFoods, setFoodGroup } from './pantryStore';
import { saveProductGroup } from './productGroups';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { applyRows, withApplying } from './sync/syncApply';
import { readWireRow } from './sync/syncRows';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-29T14:00:00.000Z');
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
// Il nome direbbe Frutta secca; la bevanda la riconosce solo Open Food Facts.
const MANDORLA = '5411188110835';
const AVENA = '5411188112709';

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

const input = (name: string, barcode: string | null, productGroup?: FoodGroup | null) => ({
  name,
  brand: 'Alpro',
  state: 'not_applicable' as const,
  baseUnit: 'ml' as const,
  values: { energy_kcal: 13 },
  barcode,
  ...(productGroup === undefined ? {} : { productGroup }),
});
const create = (name: string, barcode: string | null, group?: FoodGroup | null, user = USER) =>
  createFood(db, user, input(name, barcode, group), NOW);
const groups = async (user = USER) =>
  Object.fromEntries((await pantryFoods(db, user)).map(({ name, group }) => [name, group]));

describe('categoria di un prodotto letto con lo scanner', () => {
  it('vince sul nome, e la scelta a mano vince su tutte e due', async () => {
    const id = await create('Mandorla', MANDORLA, 'drinks');
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
    expect(await foodGroup(db, USER, { id, name: 'Mandorla' })).toBe('drinks');
    await setFoodGroup(db, USER, id, 'dairy', NOW);
    expect(await groups()).toEqual({ Mandorla: 'dairy' });
    expect(await foodGroup(db, USER, { id, name: 'Mandorla' })).toBe('dairy');
  });

  it('se Open Food Facts non la sa, o il server non la dice, resta quella del nome', async () => {
    await create('Mandorla', MANDORLA, null);
    await create('Avena', AVENA);
    expect(await groups()).toEqual({ Avena: 'grains', Mandorla: 'nuts' });
    expect(await db.getAllAsync('SELECT key FROM user_setting')).toEqual([]);
  });

  it('una risposta senza categoria non cancella quella già nota', async () => {
    const id = await create('Mandorla', MANDORLA, 'drinks');
    await saveProductGroup(db, USER, id, null, later(1));
    await updateFood(db, USER, id, input('Mandorla', MANDORLA, null), later(1));
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
  });

  it('non passa a un altro alimento né a un altro utente', async () => {
    await create('Mandorla', MANDORLA, 'drinks');
    await create('Mandorla', MANDORLA, undefined, OTHER);
    expect(await groups(OTHER)).toEqual({ Mandorla: 'nuts' });
  });

  it('un valore illeggibile vale come assente', async () => {
    await create('Mandorla', MANDORLA, 'drinks');
    for (const bad of ['non json', '"boh"', '3', 'false', 'null']) {
      await db.runAsync('UPDATE user_setting SET value = ?', bad);
      expect(await groups()).toEqual({ Mandorla: 'nuts' });
    }
  });

  it('resta se si cambia altro, non il codice a barre', async () => {
    const id = await create('Mandorla', MANDORLA, 'drinks');
    await updateFood(db, USER, id, input('Mandorla bio', MANDORLA), later(1));
    expect(await groups()).toEqual({ 'Mandorla bio': 'drinks' });
    const { barcode: _barcode, ...withoutCode } = input('Mandorla', null);
    await updateFood(db, USER, id, withoutCode, later(1));
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
  });

  it.each([
    ['sostituito', AVENA],
    ['tolto', null],
  ])('con il codice a barre %s la categoria del vecchio non vale più', async (_what, next) => {
    const id = await create('Mandorla', MANDORLA, 'drinks');
    await updateFood(db, USER, id, input('Mandorla', next), later(1));
    expect(await groups()).toEqual({ Mandorla: 'nuts' });
    expect(await db.getAllAsync('SELECT value FROM user_setting')).toEqual([{ value: 'null' }]);
  });

  it('arriva sull’altro telefono, dove il codice a barre non c’è, e non tocca la scelta a mano', async () => {
    const id = await create('Mandorla', MANDORLA, 'drinks');
    const rows = await Promise.all([
      readWireRow(db, USER, 'food', JSON.stringify([id])),
      readWireRow(db, USER, 'user_setting', JSON.stringify([`product_group:${id}`])),
    ]);
    db = openTestDatabase();
    await initDatabase(db);
    await markRestored(db, USER);
    await setFoodGroup(db, USER, 'altro', 'ready', NOW);
    await withApplying(db, async (txn) => {
      await applyRows(
        txn,
        USER,
        [
          { table: 'food', row: rows[0]! },
          { table: 'user_setting', row: rows[1]! },
        ],
        { now: NOW },
      );
    });
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
    // Una modifica fatta qui, dove il codice manca, non toglie la categoria.
    await updateFood(db, USER, id, input('Mandorla', null), later(1));
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
    // Nemmeno il codice aggiunto qui per la prima volta.
    await updateFood(db, USER, id, input('Mandorla', MANDORLA), later(2));
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
  });

  it('si esporta e si cancella con gli altri dati, senza il codice a barre', async () => {
    const id = await create('Mandorla', MANDORLA, 'drinks');
    const { tables } = await exportPersonalData(db, USER, NOW);
    expect(tables.user_setting).toMatchObject([{ key: `product_group:${id}`, value: '"drinks"' }]);
    expect(JSON.stringify(tables.user_setting)).not.toContain(MANDORLA);
    await wipePersonalData(db, USER);
    expect(await db.getAllAsync('SELECT key FROM user_setting')).toEqual([]);
  });
});
