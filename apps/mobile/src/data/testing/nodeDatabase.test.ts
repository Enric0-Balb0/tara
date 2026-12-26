import { describe, expect, it } from 'vitest';

import type { SqlDatabase } from '../database/sql';
import { openTestDatabase } from './nodeDatabase';

describe('openTestDatabase', () => {
  it('rifiuta subito una transazione dentro un’altra, che sul telefono aspetterebbe per sempre', async () => {
    const db = openTestDatabase();
    await expect(
      db.withTransactionAsync(async (txn) => {
        await txn.getFirstAsync('SELECT 1');
        await db.withTransactionAsync(async () => {});
      }),
    ).rejects.toThrow(/dentro una transazione/);
    await expect(
      db.withTransactionAsync(() => db.withExclusiveTransactionAsync(async () => {})),
    ).rejects.toThrow(/dentro una transazione/);
    await expect(
      db.withExclusiveTransactionAsync(() => db.withTransactionAsync(async () => {})),
    ).rejects.toThrow(/dentro una transazione/);
    // Anche con il metodo di `txn`, che sul telefono è rifiutato già da `keyedDatabase`.
    await expect(
      db.withExclusiveTransactionAsync((txn) => txn.withTransactionAsync(async () => {})),
    ).rejects.toThrow(/dentro una transazione/);
    // Il database resta usabile.
    await db.withTransactionAsync((txn) => txn.execAsync('CREATE TABLE t (n INTEGER)'));
    expect(await db.getAllAsync('SELECT n FROM t')).toEqual([]);
  });

  it.each<[string, (db: SqlDatabase) => unknown]>([
    ['runAsync', (db) => db.runAsync('INSERT INTO t VALUES (1)')],
    ['execAsync', (db) => db.execAsync('INSERT INTO t VALUES (1)')],
    ['getAllAsync', (db) => db.getAllAsync('SELECT n FROM t')],
    ['getFirstAsync', (db) => db.getFirstAsync('SELECT n FROM t')],
    ['getFirstSync', (db) => db.getFirstSync('SELECT n FROM t')],
  ])(
    'nel compito di una transazione %s sul database principale è rifiutato subito, anche dopo un await',
    async (_, query) => {
      const db = openTestDatabase();
      await db.execAsync('CREATE TABLE t (n INTEGER)');
      for (const open of [db.withTransactionAsync, db.withExclusiveTransactionAsync]) {
        await expect(
          open(async (txn) => {
            await txn.runAsync('INSERT INTO t VALUES (0)');
            await query(db);
          }),
        ).rejects.toThrow(/va fatta su txn/);
      }
      // Annullate tutte e due, e il database resta usabile.
      await db.runAsync('INSERT INTO t VALUES (2)');
      expect(await db.getAllAsync('SELECT n FROM t')).toEqual([{ n: 2 }]);
    },
  );

  it('due transazioni chieste insieme non sono annidate: una aspetta l’altra', async () => {
    const db = openTestDatabase();
    const log: string[] = [];
    const task = (name: string) => async (txn: SqlDatabase) => {
      log.push(`${name} inizio`);
      await txn.getFirstAsync('SELECT 1');
      log.push(`${name} fine`);
    };
    await Promise.all([db.withTransactionAsync(task('a')), db.withTransactionAsync(task('b'))]);
    expect(log).toEqual(['a inizio', 'a fine', 'b inizio', 'b fine']);
  });
});
