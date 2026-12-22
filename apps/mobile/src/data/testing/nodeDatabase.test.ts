import { describe, expect, it } from 'vitest';

import { openTestDatabase } from './nodeDatabase';

describe('openTestDatabase', () => {
  it('rifiuta subito una transazione dentro un’altra, che sul telefono aspetterebbe per sempre', async () => {
    const db = openTestDatabase();
    await expect(
      db.withTransactionAsync(async () => {
        await db.getFirstAsync('SELECT 1');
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
    ).rejects.toThrow(/esclusiva/);
    // Il database resta usabile.
    await db.withTransactionAsync(() => db.execAsync('CREATE TABLE t (n INTEGER)'));
    expect(await db.getAllAsync('SELECT n FROM t')).toEqual([]);
  });

  it('due transazioni chieste insieme non sono annidate: una aspetta l’altra', async () => {
    const db = openTestDatabase();
    const log: string[] = [];
    const task = (name: string) => async () => {
      log.push(`${name} inizio`);
      await db.getFirstAsync('SELECT 1');
      log.push(`${name} fine`);
    };
    await Promise.all([db.withTransactionAsync(task('a')), db.withTransactionAsync(task('b'))]);
    expect(log).toEqual(['a inizio', 'a fine', 'b inizio', 'b fine']);
  });
});
