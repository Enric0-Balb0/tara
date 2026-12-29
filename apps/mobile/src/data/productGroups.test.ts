import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FoodGroup } from '@/domain/foodGroup';
import type { OffProduct } from '@/domain/offProduct';

import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import { grantConsent, revokeConsent } from './account/consentStore';
import { createFood, deleteFood, updateFood } from './foodsStore';
import { foodGroup, pantryFoods, setFoodGroup } from './pantryStore';
import { refreshProductGroups, type RefreshDeps, REFRESH_LIMIT } from './productGroups';
import type { LookupResult } from './productLookup';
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
  await grantConsent(db, USER, NOW, null);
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

const found = (group?: FoodGroup | null): LookupResult => ({
  kind: 'found',
  product: {
    barcode: MANDORLA,
    name: 'Un altro nome',
    brand: 'Altra marca',
    baseUnit: 'g',
    servingG: 1,
    values: { energy_kcal: 999 },
    missingMacros: [],
    ...(group === undefined ? {} : { group }),
  } satisfies OffProduct,
});
const refresh = (find: RefreshDeps['find'], now = NOW, signal = new AbortController().signal) =>
  refreshProductGroups(db, USER, { find, now: () => now, signal, pauseMs: 0 });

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

  it('cambiare il codice a barre toglie la categoria del vecchio; cambiare altro no', async () => {
    const id = await create('Mandorla', MANDORLA, 'drinks');
    await updateFood(db, USER, id, input('Mandorla bio', MANDORLA), later(1));
    expect(await groups()).toEqual({ 'Mandorla bio': 'drinks' });
    const { barcode: _barcode, ...withoutCode } = input('Mandorla', null);
    await updateFood(db, USER, id, withoutCode, later(1));
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
    await updateFood(db, USER, id, input('Mandorla', AVENA), later(2));
    expect(await groups()).toEqual({ Mandorla: 'nuts' });
    // Il codice nuovo si chiede di nuovo.
    await refresh(() => Promise.resolve(found('sweets')), later(3));
    expect(await groups()).toEqual({ Mandorla: 'sweets' });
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
    await grantConsent(db, USER, NOW, null);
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
    const find = vi.fn(() => Promise.resolve(found('sweets')));
    await refresh(find);
    expect(find).not.toHaveBeenCalled();
    // Una modifica fatta qui, dove il codice manca, non toglie la categoria.
    await updateFood(db, USER, id, input('Mandorla', null), later(1));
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

describe('refreshProductGroups: gli alimenti già inseriti', () => {
  it('prende la categoria e non tocca nome, marca e valori', async () => {
    const id = await create('Mandorla', MANDORLA);
    const before = await db.getFirstAsync('SELECT * FROM food WHERE id = ?', id);
    const values = await db.getAllAsync('SELECT * FROM nutrient_value WHERE food_id = ?', id);
    const find = vi.fn(() => Promise.resolve(found('drinks')));
    await refresh(find);
    expect(find).toHaveBeenCalledWith(MANDORLA, expect.any(AbortSignal));
    expect(await groups()).toEqual({ Mandorla: 'drinks' });
    expect(await db.getFirstAsync('SELECT * FROM food WHERE id = ?', id)).toEqual(before);
    expect(await db.getAllAsync('SELECT * FROM nutrient_value WHERE food_id = ?', id)).toEqual(values);
  });

  it('chiede solo ciò che manca: niente senza codice, eliminati, già chiesti o scelti a mano', async () => {
    await create('Senza codice', null);
    await deleteFood(db, USER, await create('Eliminato', '8000000000010'), NOW);
    await create('Già noto', '8000000000027', 'sweets');
    await create('Già chiesto', '8000000000034', null);
    await setFoodGroup(db, USER, await create('Scelto', '8000000000041'), 'ready', NOW);
    await create('Di un altro', '8000000000058', undefined, OTHER);
    const find = vi.fn(() => Promise.resolve(found('drinks')));
    await refresh(find);
    expect(find).not.toHaveBeenCalled();
  });

  it('«non trovato» e «non si sa» sono risposte: non si chiede più', async () => {
    await create('Mandorla', MANDORLA);
    await create('Avena', AVENA);
    const find = vi
      .fn<RefreshDeps['find']>()
      .mockResolvedValueOnce({ kind: 'not_found' })
      .mockResolvedValueOnce(found(null));
    await refresh(find);
    await refresh(find, later(48));
    expect(find).toHaveBeenCalledTimes(2);
    expect(await groups()).toEqual({ Avena: 'grains', Mandorla: 'nuts' });
  });

  it.each<[string, LookupResult]>([
    ['la rete manca o il server dorme', { kind: 'unavailable' }],
    ['la sessione è scaduta', { kind: 'unauthorized' }],
    ['il server è vecchio e non dice la categoria', found()],
  ])('se %s si ferma alla prima e riprova un altro giorno', async (_why, result) => {
    await create('Mandorla', MANDORLA);
    await create('Avena', AVENA);
    const find = vi.fn(() => Promise.resolve(result));
    await refresh(find);
    await refresh(find, later(23));
    expect(find).toHaveBeenCalledTimes(1);
    expect(await groups()).toEqual({ Avena: 'grains', Mandorla: 'nuts' });
    await refresh(() => Promise.resolve(found('drinks')), later(25));
    expect(await groups()).toEqual({ Avena: 'drinks', Mandorla: 'drinks' });
  });

  it('una richiesta alla volta, e non più del limite per giro', async () => {
    for (let index = 0; index < REFRESH_LIMIT + 3; index += 1) {
      await create(`Prodotto ${index}`, String(8_000_000_000_000 + index));
    }
    let running = 0;
    const find = vi.fn(async () => {
      running += 1;
      expect(running).toBe(1);
      await Promise.resolve();
      running -= 1;
      return found('sweets');
    });
    await Promise.all([refresh(find), refresh(find)]);
    expect(find).toHaveBeenCalledTimes(REFRESH_LIMIT);
    await refresh(find, later(25));
    expect(find).toHaveBeenCalledTimes(REFRESH_LIMIT + 3);
  });

  it('senza un consenso valido non chiede niente', async () => {
    await create('Mandorla', MANDORLA);
    await revokeConsent(db, USER, later(1));
    const find = vi.fn(() => Promise.resolve(found('drinks')));
    await refresh(find, later(2));
    expect(find).not.toHaveBeenCalled();
  });

  it('una risposta arrivata dopo l’uscita, la pulizia o un cambio di codice non scrive niente', async () => {
    const id = await create('Mandorla', MANDORLA);
    const controller = new AbortController();
    await refresh(
      () => {
        controller.abort();
        return Promise.resolve(found('drinks'));
      },
      NOW,
      controller.signal,
    );
    expect(await groups()).toEqual({ Mandorla: 'nuts' });

    await refresh(async () => {
      await updateFood(db, USER, id, input('Mandorla', AVENA), later(25));
      return found('drinks');
    }, later(25));
    expect(await groups()).toEqual({ Mandorla: 'nuts' });

    await refresh(async () => {
      await wipePersonalData(db, USER);
      return found('drinks');
    }, later(50));
    expect(await db.getAllAsync('SELECT * FROM user_setting')).toEqual([]);
  });

  it('una scelta fatta a mano durante la richiesta resta', async () => {
    const id = await create('Mandorla', MANDORLA);
    await refresh(async () => {
      await setFoodGroup(db, USER, id, 'dairy', NOW);
      return found('drinks');
    });
    expect(await groups()).toEqual({ Mandorla: 'dairy' });
  });
});
